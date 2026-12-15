import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { expandCategoryIds } from "@/lib/category-tree";
import { buildCategoryCountTree, compareCategoryNames, type CategoryCountNode } from "@/lib/catalog-category-tree";

const sortCategoryNodes = (nodes: CategoryCountNode[]) => [...nodes].sort((a, b) => compareCategoryNames(a.name, b.name) || a.id.localeCompare(b.id));
import {
  calculatePricesForProducts,
  getClientVisibility,
  type PriceBreakdown,
  type ProductPricingInput,
} from "@/lib/pricing";
import { getGlobalMarginPercent } from "@/lib/settings";
import { productCoverImageInclude } from "@/lib/product-cover-image";
import { hasConfigurator } from "@/lib/product-display";
import { compareByPrice, missingPriceLast } from "@/lib/catalog-price-sort";
import { buildProductSearchAnd, productTokenOr, searchRank } from "@/lib/product-search";
import { compareByRelevance, hasEnoughViews } from "@/lib/catalog-relevance";
import {
  brandsWithLogos,
  getBrandsWithoutProducts,
  loadCrestronHomeSettings,
  withCrestronHome,
  type CatalogBrand,
} from "@/lib/catalog-brands";
import { loadProductViewCounts } from "@/server/catalog/product-views";
import { SHOW_STOCK_TO_CUSTOMERS } from "@/lib/stock-display";
import { customerHiddenCategoryIds } from "@/lib/customer-hidden-categories";
import { loadPortalAccess, withoutHiddenPrices } from "@/server/portal-access";
import { restrictionFor, soonIds } from "@/lib/portal-access";
import { customerCategoryName, isCustomerTreeNode } from "@/lib/tango-only";
import { createBrandListingIndex } from "@/lib/brand-listing-order";
import { loadBrandOrder } from "@/server/catalog/brand-listing-data";
import type { QuickFilterCounts } from "@/lib/catalog-quick-filters";
import { isBrandScope, MORE_FROM_SERIES_MAX, moreFromSeriesQuery, NO_SERIES, seriesFacetOptions } from "@/lib/product-lines/series-filter";

/**
 * Construye el OR del filtro de búsqueda extendido. Buscar SIMULTÁNEAMENTE en:
 * - nombre display (normalizedName) y original (originalName)
 * - SKUs (interno + proveedor + modelNumber + manufacturerItem)
 * - descripciones cortas y largas
 * - productLine, tariffPosition, coo
 * - nombre de brand / category / family (relations)
 * - JSON sourceMetadata / specifications (string_to_jsonb stringify match)
 *
 * Tokeniza por espacios y exige que TODOS los tokens matcheen en al menos un
 * campo (AND between tokens, OR between fields). Esto es lo que la gente
 * espera de un search "tipo Google" sobre catálogos.
 */
function buildSearchOr(search: string): Prisma.ProductWhereInput["OR"] {
  const tokens = search
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0);
  if (tokens.length === 0) return undefined;
  return productTokenOr(tokens[0]);
}

function buildSearchAnd(search: string): Prisma.ProductWhereInput[] | undefined {
  return buildProductSearchAnd(search);
}

export interface CatalogFilters {
  search?: string;
  brandIds?: string[];
  distributorIds?: string[];
  categoryIds?: string[];
  /** Serie del fabricante (?line=). Reemplaza a la faceta de familias. */
  lineIds?: string[];
  stock?: "in_stock" | "low_stock" | "on_request" | "any";
  /** Por defecto el catálogo oculta los productos sin stock; true los muestra. */
  includeOutOfStock?: boolean;
  hasDiscount?: boolean;
  favoritesOnly?: boolean;
  /** Solo la vista previa del admin: orden de rubros sin guardar (no sale de la URL). */
  brandCategoryOrder?: string[];
  /** Etiquetas del panel (Admin → Etiquetas, ?label=). Con varias, alcanza con una. */
  labelIds?: string[];
  /** Carteles comerciales (A_PEDIDO, LIQUIDACION…, ?tag=). Se suman a las etiquetas: alcanza con una. */
  commercialTags?: string[];
  crestronOnly?: boolean;
  kind?: "PRINCIPAL" | "ACCESORIO" | "any";
  minPrice?: number;
  maxPrice?: number;
  sort?: "relevance" | "price_asc" | "price_desc" | "name_asc" | "name_desc" | "newest";
  page?: number;
  pageSize?: number;
}

export interface CatalogProduct {
  id: string;
  internalSku: string | null;
  supplierSku: string | null;
  modelNumber: string | null;
  manufacturerItem: string | null;
  originalName: string;
  normalizedName: string;
  shortDescription: string | null;
  brandName: string | null;
  categoryName: string | null;
  /** Serie del fabricante (chip «Serie X» en la tarjeta). Nunca la familia vieja. */
  seriesName: string | null;
  primaryImage: string | null;
  /** Sin precio cargado (o marcado "a consultar"): se muestra "Precio a consultar". */
  requiresQuote: boolean;
  isDiscontinued: boolean;
  /** Cartel comercial elegido en el panel (A_PEDIDO, LIQUIDACION…); null = automático. */
  commercialTag: string | null;
  stockStatus: string;
  stockQuantity: number | null;
  isCustomizable: boolean;
  isCrestronHomeCompatible: boolean;
  /** Destacado (estrella): primero al entrar a su marca. */
  isFeatured: boolean;
  kind: "PRINCIPAL" | "ACCESORIO";
  accessoryRequiredWithPrimary: boolean;
  /** null en el catálogo público (sin precios). */
  pricing: PriceBreakdown | null;
  isFavorite: boolean;
  /** Etiquetas del panel que lleva el producto (se ven en la tarjeta y la ficha). */
  labels: Array<{ id: string; name: string; color: string }>;
}

export type FacetOption = { id: string; name: string; count: number };

export interface CatalogSidebarMeta {
  priceBounds: { min: number; max: number };
  brands: FacetOption[];
  categories: FacetOption[];
  series: FacetOption[];
  distributors: FacetOption[];
  stockCounts: { in_stock: number; low_stock: number; on_request: number; out_of_stock: number };
  discountCount: number;
  totalMatching: number;
}

const CATALOG_FETCH_CAP = 4000;

export type CatalogContext = {
  commercialClientId: string | null;
  /** null para visitantes sin sesión (catálogo público). */
  userId: string | null;
  isAdmin: boolean;
  /** Catálogo público: sin precios, sin stock, sin favoritos. */
  publicMode?: boolean;
  /**
   * Con qué cliente se calcula el precio que se muestra, si no es el de
   * visibilidad: null = precio de lista («Activá tus descuentos» apagado).
   * Sin definir = el mismo `commercialClientId`.
   */
  priceClientId?: string | null;
  /**
   * Empresa cuyo «Qué puede ver y usar» se aplica (marcas, rubros, precios).
   * Sin definir = la de visibilidad (`commercialClientId`) salvo para el equipo.
   * El catálogo público lo pasa cuando mira un usuario del portal con sesión.
   */
  accessClientId?: string | null;
};

/** Empresa cuyas restricciones de portal se aplican (ver lib/portal-access). */
function accessClientOf(ctx: CatalogContext): string | null {
  if (ctx.accessClientId !== undefined) return ctx.accessClientId;
  return ctx.isAdmin ? null : ctx.commercialClientId;
}

/** Precios ocultos: catálogo público o empresa sin «Ver precios». */
async function pricesHidden(ctx: CatalogContext): Promise<boolean> {
  if (ctx.publicMode) return true;
  const resolved = await loadPortalAccess(accessClientOf(ctx));
  return !resolved.access.features.prices;
}

/** ¿Esta empresa ve precios en el portal? Para pantallas que cotizan por su cuenta (ficha, listas, comparar). */
export async function catalogShowsPrices(ctx: CatalogContext): Promise<boolean> {
  return !(await pricesHidden(ctx));
}

/** Cliente para el cálculo de precio (lista o con condiciones, ver lib/client-conditions). */
function pricingClientOf(ctx: CatalogContext): string | null {
  return ctx.priceClientId !== undefined ? ctx.priceClientId : ctx.commercialClientId;
}

type ProductRow = Prisma.ProductGetPayload<{
  include: {
    brand: { select: { id: true; name: true } };
    category: { select: { id: true; name: true } };
    series: { select: { id: true; name: true } };
    images: { orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }]; take: 1 };
    _count: { select: { options: true } };
    labels: { select: { label: { select: { id: true; name: true; color: true } } } };
  };
}>;

async function resolveVisibility(clientId: string | null, isAdmin: boolean) {
  if (!clientId || isAdmin) {
    return {
      hiddenProductIds: [] as string[],
      hiddenBrandIds: [] as string[],
      hiddenCategoryIds: [] as string[],
      hiddenDistributorIds: [] as string[],
      hiddenFamilyIds: [] as string[],
    };
  }
  const vis = await getClientVisibility(clientId);
  return {
    hiddenProductIds: [...vis.hidden.productIds],
    hiddenBrandIds: [...vis.hidden.brandIds],
    hiddenCategoryIds: [...vis.hidden.categoryIds],
    hiddenDistributorIds: [...vis.hidden.distributorIds],
    hiddenFamilyIds: [...vis.hidden.familyIds],
  };
}

async function buildCatalogWhere(
  filters: CatalogFilters,
  ctx: CatalogContext,
  options?: { skipPrice?: boolean }
): Promise<Prisma.ProductWhereInput | null> {
  const [hidden, catalogHiddenBrands, filterCategoryIds, staffOnlyCategoryIds, portalAccess] = await Promise.all([
    resolveVisibility(ctx.commercialClientId, ctx.isAdmin),
    prisma.brand.findMany({ where: { hiddenFromCatalog: true }, select: { id: true } }),
    // Rubro elegido u oculto = ese nodo del árbol y todo lo que cuelga de él.
    expandCategoryIds(filters.categoryIds ?? []),
    // Rubros que solo ve el equipo (Indumentaria): fuera del portal del cliente y del catálogo público.
    ctx.isAdmin ? Promise.resolve([] as string[]) : customerHiddenCategoryIds(),
    // Marcas y rubros que la empresa tiene habilitados («Qué puede ver y usar»).
    loadPortalAccess(accessClientOf(ctx)),
  ]);
  const hiddenCategoryIds = [...(await expandCategoryIds(hidden.hiddenCategoryIds)), ...staffOnlyCategoryIds];
  // Marcas ocultas (por visibilidad del cliente o desde Admin → Marcas) combinadas
  // con el filtro de marca: un `in` no puede pisar el `notIn`.
  const excludedBrandIds = [...hidden.hiddenBrandIds, ...catalogHiddenBrands.map((b) => b.id)];
  // `notIn` en SQL descarta los productos sin marca (NULL): con filtro de marca
  // no importa; sin filtro, se los vuelve a incluir con un OR.
  const brandFilter: Prisma.ProductWhereInput = filters.brandIds?.length
    ? { brandId: { in: filters.brandIds, ...(excludedBrandIds.length ? { notIn: excludedBrandIds } : {}) } }
    : excludedBrandIds.length
      ? { OR: [{ brandId: null }, { brandId: { notIn: excludedBrandIds } }] }
      : {};

  const where: Prisma.ProductWhereInput = {
    isActive: true,
    ...(hidden.hiddenProductIds.length ? { id: { notIn: hidden.hiddenProductIds } } : {}),
    ...brandFilter,
    ...(hidden.hiddenDistributorIds.length ? { distributorId: { notIn: hidden.hiddenDistributorIds } } : {}),
    ...(hidden.hiddenFamilyIds.length ? { familyId: { notIn: hidden.hiddenFamilyIds } } : {}),
    ...(ctx.isAdmin && filters.distributorIds?.length
      ? { distributorId: { in: filters.distributorIds } }
      : {}),
    ...(filterCategoryIds.length ? { categoryId: { in: filterCategoryIds } } : {}),
    ...(filters.lineIds?.length ? { lineId: { in: filters.lineIds.filter((id) => id !== NO_SERIES) } } : {}),
    ...(filters.kind === "PRINCIPAL" ? { kind: "PRINCIPAL" } : {}),
    ...(filters.kind === "ACCESORIO" ? { kind: "ACCESORIO" } : {}),
    ...(filters.stock === "in_stock"
      ? { stockStatus: "IN_STOCK" }
      : filters.stock === "low_stock"
        ? { stockStatus: "LOW_STOCK" }
        : filters.stock === "on_request"
          ? { stockStatus: "ON_REQUEST" }
          : filters.includeOutOfStock || ctx.publicMode || !SHOW_STOCK_TO_CUSTOMERS
            ? {}
            : { stockStatus: { not: "OUT_OF_STOCK" } }),
    ...(filters.hasDiscount ? { discountPercent: { gt: 0 } } : {}),
    ...(filters.crestronOnly ? { isCrestronHomeCompatible: true } : {}),
    ...(filters.search
      ? (() => {
          const ands = buildSearchAnd(filters.search);
          return ands && ands.length > 0 ? { AND: ands } : {};
        })()
      : {}),
  };
  // Rubros ocultos: `notIn` en SQL descarta los productos sin rubro (NULL), así que se los vuelve a incluir.
  if (hiddenCategoryIds.length) {
    const categoryExclusion: Prisma.ProductWhereInput = { OR: [{ categoryId: null }, { categoryId: { notIn: hiddenCategoryIds } }] };
    const previous = where.AND ? (Array.isArray(where.AND) ? where.AND : [where.AND]) : [];
    where.AND = [...previous, categoryExclusion];
  }
  if (portalAccess.restrictsProducts) {
    const previous = where.AND ? (Array.isArray(where.AND) ? where.AND : [where.AND]) : [];
    where.AND = [...previous, portalAccess.productWhere];
  }
  // Etiquetas: van al AND (pueden traer su propio OR y no deben pisar el de marcas).
  const tagWhere = tagFilterWhere(filters);
  if (Object.keys(tagWhere).length > 0) {
    const previous = where.AND ? (Array.isArray(where.AND) ? where.AND : [where.AND]) : [];
    where.AND = [...previous, tagWhere];
  }
  // Mantenemos la referencia al builder OR para compatibilidad con otros llamadores.
  void buildSearchOr;

  if (filters.favoritesOnly && ctx.userId && portalAccess.access.features.favorites) {
    const favs = await prisma.wishlistItem.findMany({
      where: { wishlist: { userId: ctx.userId } },
      select: { productId: true },
    });
    const ids = favs.map((f) => f.productId);
    if (ids.length === 0) return null;
    where.id = { in: ids };
  }

  void options;
  return where;
}

/**
 * Botones de etiqueta (carteles comerciales y etiquetas del panel): alcanza con
 * que el producto tenga UNA de las tocadas. Se combina (AND) con marca, rubro,
 * búsqueda, descuento y favoritos. Sin etiquetas tocadas no agrega nada.
 */
function tagFilterWhere(filters: CatalogFilters): Prisma.ProductWhereInput {
  const labelIds = filters.labelIds ?? [];
  const tags = filters.commercialTags ?? [];
  const or: Prisma.ProductWhereInput[] = [
    ...(labelIds.length ? [{ labels: { some: { labelId: { in: labelIds } } } }] : []),
    ...(tags.length ? [{ commercialTag: { in: tags } }] : []),
  ];
  if (or.length === 0) return {};
  return or.length === 1 ? or[0] : { OR: or };
}

/**
 * Productos que ve este usuario en la vista por defecto del catálogo:
 * aplica la visibilidad de su cliente y las marcas ocultas. Sirve para
 * cualquier total o listado que se le muestre fuera del catálogo.
 */
export async function getVisibleProductsWhere(ctx: CatalogContext): Promise<Prisma.ProductWhereInput> {
  return (await buildCatalogWhere({}, ctx)) ?? { isActive: true };
}

/**
 * Un cliente del portal sin reglas de visibilidad propias. Sirve para contar
 * "lo que ve un cliente" fuera del portal (login, activar cuenta): activos,
 * marcas no ocultas, sin los rubros que solo ve el equipo (Indumentaria).
 */
export const CUSTOMER_CATALOG_CONTEXT: CatalogContext = { commercialClientId: null, userId: null, isAdmin: false };

/** Mismo total que muestra el portal al entrar (grilla de marcas). */
export async function countCustomerVisibleProducts(): Promise<number> {
  return prisma.product.count({ where: await getVisibleProductsWhere(CUSTOMER_CATALOG_CONTEXT) });
}

/**
 * Marcas del catálogo de este usuario, sin leer ni cotizar cada producto.
 * La grilla y la barra solo necesitan cantidad y logo.
 */
export async function listVisibleCatalogBrands(ctx: CatalogContext): Promise<{ brands: CatalogBrand[]; total: number }> {
  const where = await getVisibleProductsWhere(ctx);
  const [groups, total, crestronHomeCount, settings, emptyBrands] = await Promise.all([
    prisma.product.groupBy({
      by: ["brandId"],
      where: { AND: [where, { brandId: { not: null } }] },
      _count: { _all: true },
    }),
    prisma.product.count({ where }),
    prisma.product.count({ where: { AND: [where, { isCrestronHomeCompatible: true }] } }),
    loadCrestronHomeSettings(),
    getBrandsWithoutProducts(),
  ]);
  const ids = groups.map((g) => g.brandId).filter((id): id is string => !!id);
  const rows = ids.length
    ? await prisma.brand.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
    : [];
  const countById = new Map(groups.map((g) => [g.brandId, g._count._all]));
  const withLogos = await brandsWithLogos(
    rows.map((b) => ({ id: b.id, name: b.name, count: countById.get(b.id) ?? 0 }))
  );
  // «Qué puede ver y usar»: las marcas «Próximamente» para esta cuenta siguen en el menú (atenuadas, sin entrar);
  // las vacías de siempre se filtran igual que las demás.
  const { scopes } = await loadPortalAccess(accessClientOf(ctx));
  const soon = await unavailableBrands(scopes.brands, new Set(ids));
  const empties = emptyBrands
    .filter((b) => !["hidden", "soon"].includes(restrictionFor(scopes.brands, b.id) ?? ""));
  return {
    brands: [...withCrestronHome(withLogos, crestronHomeCount, settings), ...empties, ...soon],
    total,
  };
}

/** Marcas «Próximamente» para esta cuenta (activas y a la vista del público), con su logo. */
async function unavailableBrands(scope: Parameters<typeof soonIds>[0], already: Set<string>): Promise<CatalogBrand[]> {
  if (scope.mode === "all") return [];
  const candidates = await prisma.brand.findMany({ where: { isActive: true, hiddenFromCatalog: false }, select: { id: true, name: true } });
  const soon = new Set(soonIds(scope, candidates.map((b) => b.id)));
  const rows = candidates.filter((b) => soon.has(b.id) && !already.has(b.id));
  const withLogos = await brandsWithLogos(rows.map((b) => ({ id: b.id, name: b.name, count: 0 })));
  return withLogos.map((b) => ({ ...b, unavailable: true }));
}

/**
 * Árbol de rubros con la cantidad de productos que ve este usuario con los
 * filtros actuales, sin contar el filtro de rubro (así se puede pasar de uno a
 * otro). Cada nodo suma lo de sus subrubros. Para la columna de rubros del portal.
 */
export async function listCatalogCategoryTree(filters: CatalogFilters, ctx: CatalogContext): Promise<CategoryCountNode[]> {
  const where = await buildCatalogWhere({ ...filters, categoryIds: [], page: undefined }, ctx);
  if (!where) return [];
  const [groups, nodes] = await Promise.all([
    prisma.product.groupBy({ by: ["categoryId"], where: { AND: [where, { categoryId: { not: null } }] }, _count: { _all: true } }),
    prisma.category.findMany({ where: { tangoPath: { not: null } }, select: { id: true, name: true, parentId: true, tangoPath: true, slug: true } }),
  ]);
  const customerNodes = nodes.filter(isCustomerTreeNode);
  const tree = buildCategoryCountTree(
    // Solo rubros de Tango: ni categorías viejas ni «Sin categorizar» (sus productos siguen en búsquedas y por marca).
    customerNodes,
    groups.map((g) => ({ categoryId: g.categoryId, count: g._count._all }))
  );
  // Rubros «Próximamente» para esta cuenta: se ven en el árbol, atenuados y sin poder abrirlos.
  const { scopes } = await loadPortalAccess(accessClientOf(ctx));
  if (scopes.categories.mode === "all") return tree;
  const shown = new Set(tree.map((n) => n.id));
  const parentSoon = (id: string | null): boolean => !!id && restrictionFor(scopes.categories, id) === "soon";
  const soonNodes = customerNodes
    .filter((n) => !shown.has(n.id) && restrictionFor(scopes.categories, n.id) === "soon")
    // Solo el rubro elegido (no cada subrubro): el primero de la rama que queda «Próximamente».
    .filter((n) => !parentSoon(n.parentId) || shown.has(n.parentId!))
    .map((n) => ({ id: n.id, name: n.name, parentId: n.parentId && shown.has(n.parentId) ? n.parentId : null, count: 0, unavailable: true }));
  return soonNodes.length ? sortCategoryNodes([...tree, ...soonNodes]) : tree;
}

/**
 * Cuántos productos de los que ve este usuario (con marca, rubro, serie y
 * búsqueda actuales) tiene cada botón de filtro rápido: etiquetas del panel,
 * carteles comerciales, descuento y favoritos. Se cuentan sin los botones
 * tocados, así cada uno dice lo que trae por sí mismo.
 */
export async function listQuickFilterCounts(filters: CatalogFilters, ctx: CatalogContext): Promise<QuickFilterCounts> {
  const where = await buildCatalogWhere(
    { ...filters, hasDiscount: false, favoritesOnly: false, labelIds: [], commercialTags: [], page: undefined },
    ctx
  );
  const noPrices = await pricesHidden(ctx);
  const favoritesOn = !!ctx.userId && !ctx.publicMode && (await loadPortalAccess(accessClientOf(ctx))).access.features.favorites;
  if (!where) return { labels: [], tags: [], discount: noPrices ? null : 0, favorites: favoritesOn ? 0 : null };
  const [labelGroups, tagGroups, discount, favorites] = await Promise.all([
    prisma.productLabel.groupBy({ by: ["labelId"], where: { product: where }, _count: { _all: true } }),
    prisma.product.groupBy({ by: ["commercialTag"], where: { AND: [where, { commercialTag: { not: null } }] }, _count: { _all: true } }),
    noPrices ? Promise.resolve(null) : prisma.product.count({ where: { AND: [where, { discountPercent: { gt: 0 } }] } }),
    favoritesOn && ctx.userId
      ? prisma.product.count({ where: { AND: [where, { wishlistItems: { some: { wishlist: { userId: ctx.userId } } } }] } })
      : Promise.resolve(null),
  ]);
  const labelIds = labelGroups.map((g) => g.labelId);
  const labelRows = labelIds.length
    ? await prisma.label.findMany({ where: { id: { in: labelIds } }, select: { id: true, name: true, color: true } })
    : [];
  const labelCount = new Map(labelGroups.map((g) => [g.labelId, g._count._all]));
  return {
    labels: labelRows.map((l) => ({ ...l, count: labelCount.get(l.id) ?? 0 })),
    tags: tagGroups.filter((g) => g.commercialTag).map((g) => ({ key: g.commercialTag as string, count: g._count._all })),
    discount,
    favorites,
  };
}

/**
 * Productos puntuales (comparar) con lo que ve este usuario: visibilidad del
 * cliente, marcas y rubros ocultos, y su precio. Respeta el orden de `ids`.
 */
export async function getCatalogProductsByIds(ids: string[], ctx: CatalogContext): Promise<CatalogProduct[]> {
  if (ids.length === 0) return [];
  const where = await getVisibleProductsWhere(ctx);
  const rows = await prisma.product.findMany({ where: { AND: [where, { id: { in: ids } }] }, include: productInclude });
  const byId = new Map(rows.map((r) => [r.id, r]));
  const ordered = ids.map((id) => byId.get(id)).filter((r): r is ProductRow => !!r);
  const items = await mapProductsToCatalogItems(ordered, ctx);
  return ctx.publicMode ? items.map((i) => ({ ...i, pricing: null })) : items;
}

/** Nombres de los filtros activos, para las pastillas. No recorre el catálogo. */
export async function catalogFilterMeta(filters: CatalogFilters): Promise<CatalogSidebarMeta> {
  const empty: CatalogSidebarMeta = {
    priceBounds: { min: 0, max: 0 },
    brands: [],
    categories: [],
    series: [],
    distributors: [],
    stockCounts: { in_stock: 0, low_stock: 0, on_request: 0, out_of_stock: 0 },
    discountCount: 0,
    totalMatching: 0,
  };
  const [brands, categories, series] = await Promise.all([
    filters.brandIds?.length
      ? prisma.brand.findMany({ where: { id: { in: filters.brandIds } }, select: { id: true, name: true } })
      : [],
    filters.categoryIds?.length
      ? prisma.category.findMany({ where: { id: { in: filters.categoryIds } }, select: { id: true, name: true } })
      : [],
    filters.lineIds?.length
      ? prisma.productLine.findMany({ where: { id: { in: filters.lineIds } }, select: { id: true, name: true } })
      : [],
  ]);
  return {
    ...empty,
    brands: brands.map((b) => ({ id: b.id, name: b.name, count: 0 })),
    categories: categories.map((c) => ({ id: c.id, name: c.name, count: 0 })),
    series: series.map((s) => ({ id: s.id, name: s.name, count: 0 })),
  };
}

function toPricingInput(p: ProductRow): ProductPricingInput {
  return {
    productId: p.id,
    baseCostUsd: Number(p.baseCostUsd),
    brandId: p.brandId,
    distributorId: p.distributorId,
    categoryId: p.categoryId,
    familyId: p.familyId,
    familia: p.familia ?? null,
    productDiscountPercent: p.discountPercent ? Number(p.discountPercent) : null,
    tariffDutyPercent: p.tariffDutyPercent ? Number(p.tariffDutyPercent) : null,
    coefNac: p.coefNac != null ? Number(p.coefNac) : null,
    coefVta: p.coefVta != null ? Number(p.coefVta) : null,
    coefVtaFob: p.coefVtaFob != null ? Number(p.coefVtaFob) : null,
    ivaPercent: p.ivaPercent != null ? Number(p.ivaPercent) : null,
    impIntPercent: p.impIntPercent != null ? Number(p.impIntPercent) : null,
  };
}

/**
 * `withPricing` fuerza el cálculo de precios aunque sea el catálogo público:
 * se usa solo para ORDENAR por precio; getCatalog los borra antes de devolver.
 */
async function mapProductsToCatalogItems(
  products: ProductRow[],
  ctx: CatalogContext,
  options?: { withPricing?: boolean }
): Promise<CatalogProduct[]> {
  if (products.length === 0) return [];

  const [wishlistItems, globalMargin] = await Promise.all([
    ctx.userId
      ? prisma.wishlistItem.findMany({
          where: { wishlist: { userId: ctx.userId } },
          select: { productId: true },
        })
      : Promise.resolve([] as Array<{ productId: string }>),
    getGlobalMarginPercent(),
  ]);
  const favSet = new Set(wishlistItems.map((w) => w.productId));
  // Sin «Ver precios» no se cotiza nada (ni para ordenar): no hay precio que se pueda filtrar.
  const computed = (ctx.publicMode && !options?.withPricing) || (!ctx.publicMode && (await pricesHidden(ctx)))
    ? new Map<string, PriceBreakdown>()
    : await calculatePricesForProducts(
        products.map(toPricingInput),
        pricingClientOf(ctx),
        globalMargin
      );
  // Marcas o rubros «Sin precios» de la empresa: esos productos salen sin precio (ni para ordenar).
  const prices = ctx.publicMode ? computed : await withoutHiddenPrices(accessClientOf(ctx), products, computed);

  return products.map((p) => ({
    id: p.id,
    // Código Tango: solo el equipo de Soundtec. A clientes y visitantes no les llega (ni en los datos).
    internalSku: ctx.isAdmin && !ctx.publicMode ? p.internalSku : null,
    supplierSku: p.supplierSku,
    modelNumber: p.modelNumber,
    manufacturerItem: p.manufacturerItem,
    originalName: p.originalName,
    normalizedName: p.normalizedName,
    shortDescription: p.shortDescription,
    brandName: p.brand?.name ?? null,
    categoryName: customerCategoryName(p.category),
    seriesName: p.series?.name ?? null,
    primaryImage: p.images[0]?.url ?? null,
    requiresQuote: p.requiresQuote,
    isDiscontinued: p.isDiscontinued,
    commercialTag: p.commercialTag,
    stockStatus: p.stockStatus,
    stockQuantity: p.stockQuantity,
    // «Configurable» solo con opciones reales (ver hasConfigurator).
    isCustomizable: hasConfigurator({ isCustomizable: p.isCustomizable, optionCount: p._count.options }),
    isCrestronHomeCompatible: p.isCrestronHomeCompatible,
    isFeatured: p.isFeatured,
    kind: p.kind,
    accessoryRequiredWithPrimary: p.accessoryRequiredWithPrimary,
    pricing: prices.get(p.id) ?? null,
    isFavorite: favSet.has(p.id),
    labels: p.labels.map((l) => l.label).sort((a, b) => a.name.localeCompare(b.name, "es-AR", { sensitivity: "base" })),
  }));
}

function passesPriceFilter(item: CatalogProduct, filters: CatalogFilters) {
  if (!item.pricing) return true;
  const price = item.pricing.finalPriceUsd;
  if (filters.minPrice != null && price < filters.minPrice) return false;
  if (filters.maxPrice != null && price > filters.maxPrice) return false;
  return true;
}

function sortCatalogItems(
  items: CatalogProduct[],
  sort: CatalogFilters["sort"],
  search?: string,
  viewData?: { views: Map<string, number>; total: number }
) {
  const copy = [...items];
  // Con búsqueda, la relevancia manda: título/SKU antes que contenido.
  const query = search?.trim() ?? "";
  const rankOf = new Map<string, number>();
  if (query) {
    for (const item of items) {
      rankOf.set(
        item.id,
        searchRank(
          {
            normalizedName: item.normalizedName,
            internalSku: item.internalSku,
            brandName: item.brandName,
            modelNumber: item.modelNumber,
            manufacturerItem: item.manufacturerItem,
            supplierSku: item.supplierSku,
            originalName: item.originalName,
          },
          query
        )
      );
    }
  }
  const relevance = (a: CatalogProduct, b: CatalogProduct) =>
    query ? (rankOf.get(a.id) ?? 3) - (rankOf.get(b.id) ?? 3) : 0;
  // Comparador secundario: PRINCIPAL siempre antes que ACCESORIO. El criterio
  // primario sigue siendo el sort que pidió el usuario.
  const kindWeight = (k: string | null | undefined) => (k === "ACCESORIO" ? 1 : 0);
  const price = (item: CatalogProduct) => item.pricing?.finalPriceUsd ?? 0;
  switch (sort) {
    case "relevance": {
      const byRelevance = compareByRelevance(viewData?.views ?? new Map(), hasEnoughViews(viewData?.total ?? 0));
      const asRelevance = (item: CatalogProduct) => ({
        id: item.id,
        isCrestronHomeCompatible: item.isCrestronHomeCompatible,
        price: price(item),
      });
      copy.sort((a, b) => relevance(a, b) || byRelevance(asRelevance(a), asRelevance(b)));
      break;
    }
    // Sin precio al final en los dos sentidos (ver lib/catalog-price-sort).
    case "price_asc":
      copy.sort(
        (a, b) =>
          relevance(a, b) || missingPriceLast(a, b) || kindWeight(a.kind) - kindWeight(b.kind) || compareByPrice(a, b, "asc")
      );
      break;
    case "price_desc":
      copy.sort(
        (a, b) =>
          relevance(a, b) || missingPriceLast(a, b) || kindWeight(a.kind) - kindWeight(b.kind) || compareByPrice(a, b, "desc")
      );
      break;
    case "name_desc":
      copy.sort(
        (a, b) =>
          relevance(a, b) ||
          kindWeight(a.kind) - kindWeight(b.kind) ||
          b.normalizedName.localeCompare(a.normalizedName, "es")
      );
      break;
    case "newest":
      copy.sort((a, b) => relevance(a, b) || kindWeight(a.kind) - kindWeight(b.kind));
      break;
    default:
      copy.sort(
        (a, b) =>
          relevance(a, b) ||
          kindWeight(a.kind) - kindWeight(b.kind) ||
          a.normalizedName.localeCompare(b.normalizedName, "es")
      );
  }
  return copy;
}

const productInclude = {
  brand: { select: { id: true, name: true } },
  category: { select: { id: true, name: true } },
  series: { select: { id: true, name: true } },
  images: productCoverImageInclude,
  _count: { select: { options: true } },
  labels: { select: { label: { select: { id: true, name: true, color: true } } } },
} as const;

/**
 * Orden de rubros de la marca abierta (una sola marca, orden «Más relevantes»,
 * sin búsqueda). null = no se está mirando una marca: queda el orden de siempre.
 * Los rubros viejos guardados pasan a su rubro de Tango (ver brand-listing-data).
 */
async function loadBrandListingOrder(filters: CatalogFilters) {
  const brandId = filters.brandIds?.length === 1 ? filters.brandIds[0] : null;
  if (!brandId || filters.crestronOnly) return null;
  const state = await loadBrandOrder(brandId, { override: filters.brandCategoryOrder });
  return state ? createBrandListingIndex({ categoryOrder: state.order, categories: state.categories }) : null;
}

export async function getCatalog(
  filters: CatalogFilters,
  ctx: CatalogContext
): Promise<{
  items: CatalogProduct[];
  total: number;
  page: number;
  pageSize: number;
}> {
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(60, Math.max(12, filters.pageSize ?? 24));
  // Empresa sin «Ver precios»: ni filtro ni orden por precio (dejarían adivinarlo).
  if (!ctx.publicMode && (await pricesHidden(ctx))) {
    const byPrice = filters.sort === "price_asc" || filters.sort === "price_desc";
    filters = { ...filters, minPrice: undefined, maxPrice: undefined, hasDiscount: false, sort: byPrice ? "name_asc" : filters.sort };
  }

  const where = await buildCatalogWhere(filters, ctx);
  if (!where) return { items: [], total: 0, page, pageSize };

  const hasSearch = !!filters.search?.trim();
  const sortsByPrice = filters.sort === "price_asc" || filters.sort === "price_desc";
  const needsPricePipeline =
    hasSearch ||
    sortsByPrice ||
    (!ctx.publicMode && (filters.minPrice != null || filters.maxPrice != null));

  // "Más relevantes" sin búsqueda: se ordena una lista liviana (id, Crestron
  // Home, costo) y recién después se cargan los productos de la página.
  if (!hasSearch && filters.sort === "relevance") {
    const start = (page - 1) * pageSize;
    const [rows, viewData, brandOrder] = await Promise.all([
      prisma.product.findMany({
        where,
        select: { id: true, isCrestronHomeCompatible: true, baseCostUsd: true, isFeatured: true, categoryId: true },
      }),
      loadProductViewCounts(),
      loadBrandListingOrder(filters),
    ]);
    // El costo base ordena igual que el precio dentro de una misma marca (mismo
    // markup), que es lo que importa para "Crestron Home de mayor a menor".
    const byRelevance = compareByRelevance(viewData.views, hasEnoughViews(viewData.total));
    type Light = { id: string; isCrestronHomeCompatible: boolean; price: number; isFeatured: boolean; categoryId: string | null };
    // Dentro de una marca: destacados primero y agrupado por rubro (ver lib/brand-listing-order).
    const comparator = brandOrder ? brandOrder.comparator<Light>(byRelevance) : byRelevance;
    const ordered = rows
      .map((r): Light => ({
        id: r.id,
        isCrestronHomeCompatible: r.isCrestronHomeCompatible,
        price: Number(r.baseCostUsd),
        isFeatured: r.isFeatured,
        categoryId: r.categoryId,
      }))
      .sort(comparator);
    const pageIds = ordered.slice(start, start + pageSize).map((r) => r.id);
    const products = await prisma.product.findMany({ where: { id: { in: pageIds } }, include: productInclude });
    const byId = new Map(products.map((p) => [p.id, p]));
    const pageProducts = pageIds.map((id) => byId.get(id)).filter((p): p is ProductRow => !!p);
    const items = await mapProductsToCatalogItems(pageProducts, ctx);
    // Una sola grilla continua: el orden (destacados y rubros) se respeta, sin encabezados.
    return { items, total: ordered.length, page, pageSize };
  }

  // ORDEN PRIMARIO: kind ASC → PRINCIPAL sale primero, ACCESORIO después.
  // Esto asegura que en cualquier vista (búsqueda, navegación por filtros,
  // categoría puntual) los productos principales aparezcan arriba y los
  // accesorios al final. El usuario tiene que ver los items "que vende"
  // primero, no los complementos.
  if (needsPricePipeline) {
    const products = await prisma.product.findMany({
      where,
      take: CATALOG_FETCH_CAP,
      orderBy:
        filters.sort === "newest"
          ? [{ kind: "asc" }, { createdAt: "desc" }]
          : [{ kind: "asc" }, { normalizedName: "asc" }],
      include: productInclude,
    });

    // En el público los precios se calculan solo para ordenar y se borran abajo.
    const withPricing = ctx.publicMode && (sortsByPrice || filters.sort === "relevance");
    let items = await mapProductsToCatalogItems(products, ctx, { withPricing });
    if (!ctx.publicMode) items = items.filter((i) => passesPriceFilter(i, filters));
    const viewData = filters.sort === "relevance" ? await loadProductViewCounts() : undefined;
    items = sortCatalogItems(items, filters.sort, filters.search, viewData);
    const total = items.length;
    const start = (page - 1) * pageSize;
    const pageItems = items.slice(start, start + pageSize);
    return {
      items: ctx.publicMode ? pageItems.map((i) => ({ ...i, pricing: null })) : pageItems,
      total,
      page,
      pageSize,
    };
  }

  const orderBy: Prisma.ProductOrderByWithRelationInput[] =
    filters.sort === "name_desc"
      ? [{ kind: "asc" }, { normalizedName: "desc" }]
      : filters.sort === "newest"
        ? [{ kind: "asc" }, { createdAt: "desc" }]
        : [{ kind: "asc" }, { normalizedName: "asc" }];

  const [total, products] = await Promise.all([
    prisma.product.count({ where }),
    prisma.product.findMany({
      where,
      orderBy,
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: productInclude,
    }),
  ]);

  const items = await mapProductsToCatalogItems(products, ctx);
  return { items, total, page, pageSize };
}

function countFacet(map: Map<string, { name: string; count: number }>, id: string | null, name: string | null) {
  if (!id || !name) return;
  const prev = map.get(id);
  if (prev) prev.count += 1;
  else map.set(id, { name, count: 1 });
}

/** Recorre y cotiza el catálogo. La grilla usa listVisibleCatalogBrands; las pastillas, catalogFilterMeta. */
export async function getCatalogSidebarMeta(
  filters: CatalogFilters,
  ctx: CatalogContext,
  options?: { includeDistributors?: boolean }
): Promise<CatalogSidebarMeta> {
  const includeDistributors = options?.includeDistributors ?? ctx.isAdmin;
  const filtersNoPrice = { ...filters, minPrice: undefined, maxPrice: undefined };
  const where = await buildCatalogWhere(filtersNoPrice, ctx);
  if (!where) {
    return {
      priceBounds: { min: 0, max: 0 },
      brands: [],
      categories: [],
      series: [],
      distributors: [],
      stockCounts: { in_stock: 0, low_stock: 0, on_request: 0, out_of_stock: 0 },
      discountCount: 0,
      totalMatching: 0,
    };
  }
  // Cuántos "sin stock" quedan ocultos por el toggle (misma consulta, sin la exclusión).
  const hidesOutOfStock =
    SHOW_STOCK_TO_CUSTOMERS &&
    !filtersNoPrice.includeOutOfStock &&
    !ctx.publicMode &&
    (!filtersNoPrice.stock || filtersNoPrice.stock === "any");
  const outOfStockHidden = hidesOutOfStock
    ? await prisma.product.count({ where: { ...where, stockStatus: "OUT_OF_STOCK" } })
    : 0;

  const products = await prisma.product.findMany({
    where,
    take: CATALOG_FETCH_CAP,
    select: {
      id: true,
      baseCostUsd: true,
      brandId: true,
      brand: { select: { name: true } },
      categoryId: true,
      category: { select: { name: true } },
      familyId: true,
      familia: true,
      lineId: true,
      series: { select: { name: true } },
      distributorId: true,
      distributor: { select: { name: true } },
      stockStatus: true,
      discountPercent: true,
      tariffDutyPercent: true,
      coefNac: true,
      coefVta: true,
      coefVtaFob: true,
      ivaPercent: true,
      impIntPercent: true,
    },
  });

  const globalMargin = await getGlobalMarginPercent();
  const allPrices = (await pricesHidden(ctx))
    ? new Map<string, PriceBreakdown>()
    : await calculatePricesForProducts(
    products.map((p) => ({
      productId: p.id,
      baseCostUsd: Number(p.baseCostUsd),
      brandId: p.brandId,
      distributorId: p.distributorId,
      categoryId: p.categoryId,
      familyId: p.familyId,
      familia: p.familia ?? null,
      productDiscountPercent: p.discountPercent ? Number(p.discountPercent) : null,
      tariffDutyPercent: null,
      coefNac: p.coefNac != null ? Number(p.coefNac) : null,
      coefVta: p.coefVta != null ? Number(p.coefVta) : null,
      coefVtaFob: p.coefVtaFob != null ? Number(p.coefVtaFob) : null,
      ivaPercent: p.ivaPercent != null ? Number(p.ivaPercent) : null,
      impIntPercent: p.impIntPercent != null ? Number(p.impIntPercent) : null,
    })),
    pricingClientOf(ctx),
    globalMargin
  );
  // Sin los precios de marcas o rubros «Sin precios» (el rango de precios no los delata).
  const prices = await withoutHiddenPrices(accessClientOf(ctx), products.map((p) => ({ id: p.id, brandId: p.brandId, categoryId: p.categoryId })), allPrices);

  const brandMap = new Map<string, { name: string; count: number }>();
  const categoryMap = new Map<string, { name: string; count: number }>();
  const seriesMap = new Map<string, { name: string; count: number }>();
  const distributorMap = new Map<string, { name: string; count: number }>();
  const stockCounts = { in_stock: 0, low_stock: 0, on_request: 0, out_of_stock: outOfStockHidden };
  let discountCount = 0;
  let priceMin = Infinity;
  let priceMax = 0;

  for (const p of products) {
    const price = prices.get(p.id)?.finalPriceUsd;
    if (price != null) {
      if (price < priceMin) priceMin = price;
      if (price > priceMax) priceMax = price;
    }

    countFacet(brandMap, p.brandId, p.brand?.name ?? null);
    countFacet(categoryMap, p.categoryId, p.category?.name ?? null);
    countFacet(seriesMap, p.lineId, p.series?.name ?? null);
    if (includeDistributors) countFacet(distributorMap, p.distributorId, p.distributor?.name ?? null);

    if (p.stockStatus === "IN_STOCK") stockCounts.in_stock += 1;
    else if (p.stockStatus === "LOW_STOCK") stockCounts.low_stock += 1;
    else if (p.stockStatus === "ON_REQUEST") stockCounts.on_request += 1;
    else if (p.stockStatus === "OUT_OF_STOCK") stockCounts.out_of_stock += 1;

    const breakdown = prices.get(p.id);
    if (breakdown && breakdown.discountPercent > 0) discountCount += 1;
  }

  const toSorted = (m: Map<string, { name: string; count: number }>): FacetOption[] =>
    [...m.entries()]
      .map(([id, v]) => ({ id, name: v.name, count: v.count }))
      .sort((a, b) => a.name.localeCompare(b.name, "es"));

  if (!Number.isFinite(priceMin)) priceMin = 0;
  if (!Number.isFinite(priceMax)) priceMax = 0;

  return {
    priceBounds: { min: Math.floor(priceMin), max: Math.ceil(priceMax) },
    brands: toSorted(brandMap),
    categories: toSorted(categoryMap),
    series: toSorted(seriesMap),
    distributors: toSorted(distributorMap),
    stockCounts,
    discountCount,
    totalMatching: products.length,
  };
}

/** @deprecated Usar getCatalogSidebarMeta */
export async function getCatalogFilterOptions() {
  const [brands, distributors, categories, families] = await Promise.all([
    prisma.brand.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.distributor.findMany({
      where: { isActive: true },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    prisma.category.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.productFamily.findMany({
      where: { isActive: true },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);
  return { brands, distributors, categories, families };
}

/**
 * Series de la marca (o del grupo de marcas, o Crestron Home) abierta, con
 * cuántos productos ve este usuario con los filtros actuales (sin contar el
 * filtro de serie, así se puede pasar de una a otra). Para el filtro «Series»
 * de la columna izquierda.
 */
export async function listBrandSeriesFacet(filters: CatalogFilters, ctx: CatalogContext): Promise<FacetOption[]> {
  if (!isBrandScope(filters)) return [];
  const where = await buildCatalogWhere({ ...filters, lineIds: [], page: undefined }, ctx);
  if (!where) return [];
  const groups = await prisma.product.groupBy({ by: ["lineId"], where: { AND: [where, { lineId: { not: null } }] }, _count: { _all: true } });
  const ids = groups.map((g) => g.lineId).filter((id): id is string => !!id);
  if (!ids.length) return [];
  const rows = await prisma.productLine.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, brand: { select: { name: true } } } });
  const count = new Map(groups.map((g) => [g.lineId, g._count._all]));
  return seriesFacetOptions(rows.map((r) => ({ id: r.id, name: r.name, brandName: r.brand.name, count: count.get(r.id) ?? 0 })));
}


/**
 * «Más de la serie X» en la ficha: hasta 8 productos de la misma serie y marca
 * que este usuario puede ver (visibilidad del cliente, marcas y rubros ocultos),
 * sin el producto abierto. Principales primero, después por nombre.
 */
export async function getMoreFromSeries(
  product: { id: string; lineId: string | null; brandId: string | null },
  ctx: CatalogContext,
  limit = MORE_FROM_SERIES_MAX
): Promise<CatalogProduct[]> {
  const q = moreFromSeriesQuery(product, limit);
  if (!q) return [];
  const where = await buildCatalogWhere({ brandIds: q.brandIds, lineIds: q.lineIds, includeOutOfStock: true }, ctx);
  if (!where) return [];
  const rows = await prisma.product.findMany({
    where: { AND: [where, { id: { not: q.excludeId } }] },
    orderBy: [{ kind: "asc" }, { isFeatured: "desc" }, { normalizedName: "asc" }],
    take: q.take,
    include: productInclude,
  });
  const items = await mapProductsToCatalogItems(rows, ctx);
  return ctx.publicMode ? items.map((i) => ({ ...i, pricing: null })) : items;
}
