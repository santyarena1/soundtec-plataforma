import { Prisma, ProductKind, StockStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { calculatePricesForProducts, getClientVisibility } from "@/lib/pricing";
import { loadPortalAccess, withoutHiddenPrices } from "@/server/portal-access";
import { getGlobalMarginPercent } from "@/lib/settings";
import { productCoverImageInclude } from "@/lib/product-cover-image";
import { buildProductSearchAnd } from "@/lib/product-search";
import { customerCategoryName } from "@/lib/tango-only";
import { customerProductCode } from "@/lib/product-display";
import { expandCategoryIds } from "@/lib/category-tree";

export interface ShareablePriceListFilters {
  brandIds?: string[];
  categoryIds?: string[];
  familyIds?: string[];
  distributorIds?: string[];
  productIds?: string[];
  excludeProductIds?: string[];
  kinds?: ProductKind[];
  search?: string;
  inStockOnly?: boolean;
  hasDiscountOnly?: boolean;
}

export function parseShareListFilters(raw: unknown): ShareablePriceListFilters {
  if (!raw || typeof raw !== "object") return {};
  const o = raw as Record<string, unknown>;
  const arr = (v: unknown) => (Array.isArray(v) ? v.map(String).filter(Boolean) : undefined);
  const kinds = arr(o.kinds)?.filter((k): k is ProductKind => k === "PRINCIPAL" || k === "ACCESORIO");
  return {
    brandIds: arr(o.brandIds),
    categoryIds: arr(o.categoryIds),
    familyIds: arr(o.familyIds),
    distributorIds: arr(o.distributorIds),
    productIds: arr(o.productIds),
    excludeProductIds: arr(o.excludeProductIds),
    kinds: kinds?.length ? kinds : undefined,
    search: typeof o.search === "string" ? o.search.trim() || undefined : undefined,
    inStockOnly: o.inStockOnly === true,
    hasDiscountOnly: o.hasDiscountOnly === true,
  };
}

/** Elegir un rubro incluye sus subrubros (se expande al consultar, así toma también los que se creen después). */
async function withSubrubros(filters: ShareablePriceListFilters): Promise<ShareablePriceListFilters> {
  if (!filters.categoryIds?.length) return filters;
  return { ...filters, categoryIds: await expandCategoryIds(filters.categoryIds) };
}

export function buildProductWhereFromFilters(filters: ShareablePriceListFilters): Prisma.ProductWhereInput {
  const and: Prisma.ProductWhereInput[] = [{ isActive: true }];

  if (filters.brandIds?.length) and.push({ brandId: { in: filters.brandIds } });
  if (filters.categoryIds?.length) and.push({ categoryId: { in: filters.categoryIds } });
  if (filters.familyIds?.length) and.push({ familyId: { in: filters.familyIds } });
  if (filters.distributorIds?.length) and.push({ distributorId: { in: filters.distributorIds } });
  if (filters.productIds?.length) and.push({ id: { in: filters.productIds } });
  if (filters.kinds?.length) and.push({ kind: { in: filters.kinds } });

  if (filters.inStockOnly) {
    and.push({ stockStatus: { in: [StockStatus.IN_STOCK, StockStatus.LOW_STOCK] } });
  }
  if (filters.hasDiscountOnly) {
    and.push({ discountPercent: { gt: 0 } });
  }

  if (filters.search) {
    const ands = buildProductSearchAnd(filters.search);
    if (ands?.length) and.push(...ands);
  }

  const where: Prisma.ProductWhereInput = { AND: and };
  if (filters.excludeProductIds?.length) {
    where.NOT = { id: { in: filters.excludeProductIds } };
  }
  return where;
}

export async function applyClientVisibilityToWhere(
  clientId: string,
  where: Prisma.ProductWhereInput
): Promise<Prisma.ProductWhereInput> {
  const vis = await getClientVisibility(clientId);
  const hidden = vis.hidden;
  const extraAnd: Prisma.ProductWhereInput[] = [];

  if (hidden.productIds.size) extraAnd.push({ id: { notIn: [...hidden.productIds] } });
  if (hidden.brandIds.size) {
    extraAnd.push({ OR: [{ brandId: null }, { brandId: { notIn: [...hidden.brandIds] } }] });
  }
  if (hidden.categoryIds.size) {
    extraAnd.push({ OR: [{ categoryId: null }, { categoryId: { notIn: [...hidden.categoryIds] } }] });
  }
  if (hidden.distributorIds.size) {
    extraAnd.push({ OR: [{ distributorId: null }, { distributorId: { notIn: [...hidden.distributorIds] } }] });
  }
  if (hidden.familyIds.size) {
    extraAnd.push({ OR: [{ familyId: null }, { familyId: { notIn: [...hidden.familyIds] } }] });
  }
  // Marcas y rubros que la empresa tiene habilitados («Qué puede ver y usar»).
  const portal = await loadPortalAccess(clientId);
  if (portal.restrictsProducts) extraAnd.push(portal.productWhere);

  if (!extraAnd.length) return where;
  const base = where.AND ? (Array.isArray(where.AND) ? where.AND : [where.AND]) : [];
  return { ...where, AND: [...base, ...extraAnd] };
}

export async function resolveShareablePriceListProducts(input: {
  filters: ShareablePriceListFilters;
  clientId?: string | null;
  limit?: number;
  offset?: number;
  includePrices?: boolean;
}) {
  let where = buildProductWhereFromFilters(await withSubrubros(input.filters));
  if (input.clientId) {
    where = await applyClientVisibilityToWhere(input.clientId, where);
  }

  const products = await prisma.product.findMany({
    where,
    orderBy: [{ brand: { name: "asc" } }, { normalizedName: "asc" }],
    take: input.limit ?? 5000,
    skip: input.offset ?? 0,
    include: {
      brand: { select: { name: true } },
      category: { select: { name: true } },
      family: { select: { name: true } },
      images: productCoverImageInclude,
    },
  });

  const prices = input.includePrices === false ? null : await calculatePricesForProducts(
    products.map((p) => ({
      productId: p.id,
      baseCostUsd: Number(p.baseCostUsd),
      brandId: p.brandId,
      distributorId: p.distributorId,
      categoryId: p.categoryId,
      familyId: p.familyId,
      productDiscountPercent: p.discountPercent ? Number(p.discountPercent) : null,
      tariffDutyPercent: p.tariffDutyPercent ? Number(p.tariffDutyPercent) : null,
      coefNac: p.coefNac != null ? Number(p.coefNac) : null,
      coefVta: p.coefVta != null ? Number(p.coefVta) : null,
      coefVtaFob: p.coefVtaFob != null ? Number(p.coefVtaFob) : null,
      ivaPercent: p.ivaPercent != null ? Number(p.ivaPercent) : null,
      impIntPercent: p.impIntPercent != null ? Number(p.impIntPercent) : null,
    })),
    input.clientId ?? null,
    await getGlobalMarginPercent()
  );

  // Lista para una empresa con marcas o rubros «Sin precios»: esos productos salen sin precio.
  const visiblePrices = prices && input.clientId ? await withoutHiddenPrices(input.clientId, products, prices) : prices;

  return products.map((p) => ({
    id: p.id,
    // Lista pública: el código del fabricante, nunca el Código Tango (interno de Soundtec).
    sku: customerProductCode(p),
    name: p.normalizedName,
    shortDescription: p.shortDescription,
    brandName: p.brand?.name ?? null,
    categoryName: customerCategoryName(p.category),
    familyName: p.family?.name ?? null,
    stockStatus: p.stockStatus,
    stockQuantity: p.stockQuantity,
    kind: p.kind,
    imageUrl: p.images[0]?.url ?? null,
    pricing: visiblePrices?.get(p.id) ?? null,
  }));
}

export async function countShareablePriceListProducts(
  filters: ShareablePriceListFilters,
  clientId?: string | null
) {
  let where = buildProductWhereFromFilters(await withSubrubros(filters));
  if (clientId) where = await applyClientVisibilityToWhere(clientId, where);
  return prisma.product.count({ where });
}

export { shareListPublicUrl } from "@/lib/share-list-url";
