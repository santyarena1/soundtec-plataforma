/**
 * Precios del Cotizador: la MISMA cadena de precios del sistema
 * (calculatePricesForProducts) pedida con el cliente elegido, más lo que ese
 * cliente ve en el portal (reglas de visibilidad, «Qué puede ver y usar»,
 * marcas y rubros ocultos a clientes). Todo se calcula acá, en el servidor.
 */
import { prisma } from "@/lib/prisma";
import { PRICING_PRODUCT_SELECT, calculatePricesForProducts, getClientVisibility, toPricingInput } from "@/lib/pricing";
import { customerHiddenCategoryIds } from "@/lib/customer-hidden-categories";
import { portalPriceHiddenPredicate, portalProductPredicate } from "@/server/portal-access";
import { cardConditionLabel, conditionWords, lineConditionLabel, round2, type ClientRuleSummary } from "@/lib/cotizador/core";
import { tangoPathLabel } from "@/lib/tango-tree";

export interface QuoterPrice {
  productId: string;
  /** Precio de lista (sin condiciones del cliente). */
  listPriceUsd: number;
  /** Precio para el cliente elegido (igual a la lista si no hay cliente). */
  finalPriceUsd: number;
  discountPercent: number;
  label: string;
  /** Línea sobria para la tarjeta y la ficha: «Precio de QA Hotel · 10 % en Crestron». */
  cardLabel: string;
  /** El cliente no ve este producto en el portal: no se puede cotizar. */
  hiddenForClient: boolean;
  /** El cliente lo ve «Sin precios» (se avisa; se puede cotizar igual). */
  priceHiddenForClient: boolean;
  /** Sin precio cargado o marcado «Consultá precio». */
  noPrice: boolean;
}

type ProductRef = { id: string; brandId: string | null; categoryId: string | null; distributorId: string | null; familyId: string | null };

/** Predicado «el cliente ve este producto en el portal» (para un lote). */
export async function clientSeesPredicate(clientId: string): Promise<(p: ProductRef & { brandHidden?: boolean }) => boolean> {
  const [vis, allowed, hiddenCategories] = await Promise.all([getClientVisibility(clientId), portalProductPredicate(clientId), customerHiddenCategoryIds()]);
  const hiddenCats = new Set(hiddenCategories);
  return (p) => {
    if (p.brandHidden) return false;
    if (vis.hidden.productIds.has(p.id)) return false;
    if (p.brandId && vis.hidden.brandIds.has(p.brandId)) return false;
    if (p.categoryId && (vis.hidden.categoryIds.has(p.categoryId) || hiddenCats.has(p.categoryId))) return false;
    if (p.distributorId && vis.hidden.distributorIds.has(p.distributorId)) return false;
    if (p.familyId && vis.hidden.familyIds.has(p.familyId)) return false;
    return allowed(p);
  };
}

/** Precios para el cliente elegido (portalClientId = Client.id; null = lista). */
export async function quoterPrices(productIds: string[], portalClientId: string | null, clientName: string | null): Promise<Map<string, QuoterPrice>> {
  const ids = [...new Set(productIds)].slice(0, 500);
  if (!ids.length) return new Map();
  const products = await prisma.product.findMany({
    where: { id: { in: ids } },
    select: { ...PRICING_PRODUCT_SELECT, requiresQuote: true, brand: { select: { hiddenFromCatalog: true, name: true } } },
  });
  const inputs = products.map(toPricingInput);
  const [list, forClient, sees, priceHidden] = await Promise.all([
    calculatePricesForProducts(inputs, null),
    portalClientId ? calculatePricesForProducts(inputs, portalClientId) : Promise.resolve(null),
    portalClientId ? clientSeesPredicate(portalClientId) : Promise.resolve(null),
    portalClientId ? portalPriceHiddenPredicate(portalClientId) : Promise.resolve(null),
  ]);
  const out = new Map<string, QuoterPrice>();
  for (const p of products) {
    const base = list.get(p.id);
    const mine = forClient?.get(p.id) ?? base;
    const listPriceUsd = round2(base?.finalPriceUsd ?? 0);
    const finalPriceUsd = round2(mine?.finalPriceUsd ?? 0);
    const clientRule = Boolean(mine?.appliedDiscountRule?.clientId) || Boolean(mine?.appliedMarginRule?.clientId);
    const discountPercent = finalPriceUsd > 0 && listPriceUsd > finalPriceUsd ? round2((1 - finalPriceUsd / listPriceUsd) * 100) : 0;
    out.set(p.id, {
      productId: p.id,
      listPriceUsd,
      finalPriceUsd,
      discountPercent,
      label: lineConditionLabel({ listPriceUsd, finalPriceUsd, discountPercent, clientName: portalClientId ? clientName : null, clientRule }),
      cardLabel: cardConditionLabel({ listPriceUsd, finalPriceUsd, discountPercent, clientName: portalClientId ? clientName : null, clientRule, brandName: p.brand?.name ?? null }),
      hiddenForClient: sees ? !sees({ ...p, brandHidden: p.brand?.hiddenFromCatalog ?? false }) : false,
      priceHiddenForClient: priceHidden ? priceHidden(p) : false,
      noPrice: p.requiresQuote || finalPriceUsd <= 0,
    });
  }
  return out;
}

/** Reglas propias de cada cliente, resumidas para «Precio por cliente» y la franja. */
export async function clientRuleSummaries(clientIds: string[]): Promise<Map<string, ClientRuleSummary[]>> {
  const ids = [...new Set(clientIds)];
  const out = new Map<string, ClientRuleSummary[]>(ids.map((id) => [id, []]));
  if (!ids.length) return out;
  const [discounts, margins] = await Promise.all([
    prisma.discountRule.findMany({
      where: { clientId: { in: ids }, isActive: true, isExemption: false },
      select: { clientId: true, scopeType: true, scopeId: true, discountPercent: true, name: true },
    }),
    prisma.marginRule.findMany({ where: { clientId: { in: ids }, isActive: true, isExemption: false }, select: { clientId: true } }),
  ]);
  const brandIds = discounts.filter((d) => d.scopeType === "BRAND" && d.scopeId).map((d) => d.scopeId!);
  const categoryIds = discounts.filter((d) => d.scopeType === "CATEGORY" && d.scopeId).map((d) => d.scopeId!);
  const [brands, categories] = await Promise.all([
    brandIds.length ? prisma.brand.findMany({ where: { id: { in: brandIds } }, select: { id: true, name: true } }) : [],
    categoryIds.length ? prisma.category.findMany({ where: { id: { in: categoryIds } }, select: { id: true, name: true, tangoPath: true } }) : [],
  ]);
  const brandName = new Map(brands.map((b) => [b.id, b.name]));
  const categoryName = new Map(categories.map((c) => [c.id, c.tangoPath ? tangoPathLabel(c.tangoPath) : c.name]));
  for (const d of discounts) {
    if (!d.clientId) continue;
    const target =
      d.scopeType === "GLOBAL" || d.scopeType === "CLIENT"
        ? null
        : d.scopeType === "BRAND"
          ? brandName.get(d.scopeId ?? "") ?? "una marca"
          : d.scopeType === "CATEGORY"
            ? categoryName.get(d.scopeId ?? "") ?? "un rubro"
            : "algunos productos";
    out.get(d.clientId)?.push({ kind: "DISCOUNT", percent: Number(d.discountPercent), target });
  }
  for (const m of margins) if (m.clientId) out.get(m.clientId)?.push({ kind: "MARGIN", percent: 0, target: null });
  return out;
}

export async function clientConditionWords(clientId: string | null): Promise<string> {
  if (!clientId) return "Precio de lista";
  const rules = await clientRuleSummaries([clientId]);
  return conditionWords(rules.get(clientId) ?? []);
}
