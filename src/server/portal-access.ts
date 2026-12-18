/**
 * Lado servidor de «Qué puede ver y usar» (src/lib/portal-access.ts): lee la
 * configuración de la empresa y la aplica. Toda pantalla, acción o API que
 * muestre productos, precios o use una función del portal pasa por acá;
 * ocultar en la interfaz no alcanza.
 *
 * Quién queda restringido: el usuario del portal (CLIENT) según su empresa, y
 * el admin con «Ver como» ese usuario (la sesión ya devuelve al usuario visto).
 * El equipo, los admins y los visitantes sin sesión no pasan por acá.
 */
import * as React from "react";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { categoryWithDescendants } from "@/lib/category-tree";
import {
  FULL_PORTAL_ACCESS,
  canUseFeature,
  expandScope,
  hasNoPriceRules,
  parsePortalAccess,
  portalAccessProductWhere,
  productPriceHidden,
  productVisible,
  type PortalAccess,
  type PortalFeature,
  type ResolvedScopes,
} from "@/lib/portal-access";

/** Memo por request (React.cache de Next). Fuera de Next (tests con tsx) no existe: sin memo. */
const cache: <T extends (...args: never[]) => unknown>(fn: T) => T =
  (React as unknown as { cache?: <T>(fn: T) => T }).cache ?? ((fn) => fn);

type ProductRef = { brandId: string | null; categoryId: string | null };

export interface ResolvedPortalAccess {
  access: PortalAccess;
  /** Marcas y rubros expandidos (rubros con todo lo que cuelga de ellos). */
  scopes: ResolvedScopes;
  /** Condición para los productos visibles: sin ocultos ni «Próximamente» ({} si no restringe). */
  productWhere: Prisma.ProductWhereInput;
  restrictsProducts: boolean;
  /** Hay precios que no se muestran (función apagada o alguna marca/rubro «Sin precios»). */
  restrictsPrices: boolean;
}

const OPEN_SCOPES: ResolvedScopes = { brands: expandScope(FULL_PORTAL_ACCESS.brands), categories: expandScope(FULL_PORTAL_ACCESS.categories) };

export const UNRESTRICTED_PORTAL_ACCESS: ResolvedPortalAccess = {
  access: FULL_PORTAL_ACCESS,
  scopes: OPEN_SCOPES,
  productWhere: {},
  restrictsProducts: false,
  restrictsPrices: false,
};

/** Árbol de rubros (id → padre) una vez por request, solo si hay restricción de rubros. */
const loadCategoryParents = cache(async () => prisma.category.findMany({ select: { id: true, parentId: true } }));

/**
 * Configuración de la empresa (o del id comercial legado = userId, que no es
 * una empresa: sin restricciones). Una consulta por request y empresa.
 */
export const loadPortalAccess = cache(async (clientId: string | null | undefined): Promise<ResolvedPortalAccess> => {
  if (!clientId) return UNRESTRICTED_PORTAL_ACCESS;
  const row = await prisma.client.findUnique({ where: { id: clientId }, select: { portalAccessJson: true } }).catch((error) => {
    console.error("[acceso-portal] no se pudo leer la configuración de la empresa", error);
    return null;
  });
  const access = parsePortalAccess(row?.portalAccessJson ?? null);
  if (access === FULL_PORTAL_ACCESS) return UNRESTRICTED_PORTAL_ACCESS;
  const rows = access.categories.mode === "all" ? [] : await loadCategoryParents();
  const scopes: ResolvedScopes = {
    brands: expandScope(access.brands),
    categories: expandScope(access.categories, (id) => categoryWithDescendants(id, rows)),
  };
  const productWhere = portalAccessProductWhere(scopes);
  return {
    access,
    scopes,
    productWhere,
    restrictsProducts: Object.keys(productWhere).length > 0,
    restrictsPrices: !canUseFeature(access, "prices") || hasNoPriceRules(scopes),
  };
});

/** ¿La empresa ve este producto (por marca y rubro)? «Sin precios» sí se ve. */
export async function isProductAllowedByPortalAccess(clientId: string | null | undefined, product: ProductRef): Promise<boolean> {
  const resolved = await loadPortalAccess(clientId ?? null);
  if (!resolved.restrictsProducts) return true;
  return productVisible(resolved.scopes, product);
}

/** Predicado para filtrar en memoria lo que la empresa ve (favoritos, listas, relaciones). */
export async function portalProductPredicate(clientId: string | null | undefined): Promise<(product: ProductRef) => boolean> {
  const resolved = await loadPortalAccess(clientId ?? null);
  if (!resolved.restrictsProducts) return () => true;
  return (product) => productVisible(resolved.scopes, product);
}

/** Predicado «a este producto se le oculta el precio» (función apagada o marca/rubro «Sin precios»). */
export async function portalPriceHiddenPredicate(clientId: string | null | undefined): Promise<(product: ProductRef) => boolean> {
  const resolved = await loadPortalAccess(clientId ?? null);
  if (!resolved.restrictsPrices) return () => false;
  return (product) => productPriceHidden(resolved.access, resolved.scopes, product);
}

/** Saca de un mapa de precios los productos que la empresa no tiene que ver con precio. */
export async function withoutHiddenPrices<P>(
  clientId: string | null | undefined,
  products: Array<ProductRef & { id: string }>,
  prices: Map<string, P>
): Promise<Map<string, P>> {
  const hidden = await portalPriceHiddenPredicate(clientId);
  const out = new Map(prices);
  for (const product of products) if (hidden(product)) out.delete(product.id);
  return out;
}

/** ¿La empresa puede usar esta función del portal? */
export async function clientCanUse(clientId: string | null | undefined, feature: PortalFeature): Promise<boolean> {
  const resolved = await loadPortalAccess(clientId ?? null);
  return canUseFeature(resolved.access, feature);
}

/** Lo que ve el cliente cuando intenta usar algo que su cuenta no tiene. */
export const PORTAL_FEATURE_DISABLED_MESSAGE = "Tu cuenta no tiene habilitada esta función. Si la necesitás, escribile a tu vendedor de SOUNDTEC.";
