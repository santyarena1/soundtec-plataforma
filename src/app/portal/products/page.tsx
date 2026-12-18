import { canSeeCosts, isPanelRole, permissionsHave } from "@/lib/permissions";
import { getCurrentPermissions, requireUser } from "@/lib/auth-helpers";
import Link from "next/link";
import { resolveCommercialClientId } from "@/lib/client-context";
import { catalogFilterMeta, getCatalog, listBrandSeriesFacet, listCatalogCategoryTree, listQuickFilterCounts, listVisibleCatalogBrands } from "@/lib/catalog";
import { QuickFilterBar } from "@/components/catalog/quick-filter-bar";
import { ConditionsToggle } from "@/components/catalog/conditions-toggle";
import { PresentationToggle } from "@/components/presentation-mode/presentation-toggle";
import { getConditionsView } from "@/server/catalog/client-conditions";
import { countActiveCatalogFilters, parseCatalogSearchParams, withoutLegacyFamilyParam } from "@/lib/catalog-url";
import { redirect } from "next/navigation";
import { SeriesFilterPanel, hasSeriesFilter } from "@/components/catalog/series-filter-panel";
import { CRESTRON_HOME_ID } from "@/lib/catalog-brands";
import { BrandGrid } from "@/app/catalogo/brand-grid";
import { BrandBar } from "@/app/catalogo/brand-bar";
import { getActiveDraftSummary } from "@/lib/draft-request";
import { CUSTOMER_ORDERS_ENABLED } from "@/lib/customer-orders";
import { CatalogToolbar } from "./catalog-toolbar";
import { CatalogLayout } from "./catalog-sidebar";
import { CatalogGrid } from "./catalog-grid";
import { getRubroHighlights } from "@/server/catalog/brand-listing-data";
import { CatalogTable } from "./catalog-table";
import { CatalogMultiSelectProvider } from "./catalog-multi-select";
import { EmptyState } from "@/components/ui/empty-state";
import { AssistantEntry } from "@/components/expo/assistant-entry";
import { Package, Send } from "lucide-react";
import { RememberCatalog } from "@/components/catalog/catalog-memory";
import { PriceTaxNotice } from "@/components/catalog/price-tax-notice";
import { ComingSoonBanner } from "@/components/catalog/coming-soon-banner";
import { CatalogCategoryBar, CatalogCategoryRail } from "./catalog-side-rails";
import { ActivityBeacon } from "@/components/activity/activity-beacon";
import { canUseFeature } from "@/lib/portal-access";
import { loadPortalAccess } from "@/server/portal-access";
import { getQuoterContext } from "@/server/cotizador/access";
import { activePriceClient } from "@/server/cotizador/quotes";
import { quoterPrices } from "@/server/cotizador/pricing";

export const metadata = { title: "Catálogo" };

export default async function ProductsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const rawParams = await searchParams;
  // ?family= (familias retiradas) → la misma vista sin ese filtro; ahora se filtra por serie (?line=).
  const legacy = withoutLegacyFamilyParam("/portal/products", rawParams);
  if (legacy) redirect(legacy);
  const urlState = parseCatalogSearchParams(rawParams);
  const user = await requireUser();
  const isAdmin = user.role === "ADMIN" || user.role === "SUPER_ADMIN";
  // El equipo interno ve el catálogo completo con los precios de venta generales (sin condiciones de un cliente).
  const internal = isPanelRole(user.role);
  const commercialClientId = internal ? null : await resolveCommercialClientId(user.id);

  // «Activá tus descuentos»: clientes con condiciones propias ven lista hasta que lo prenden.
  // «Qué puede ver y usar» de su empresa (marcas y rubros los aplica el catálogo; acá, los botones).
  const { access: portalAccess } = await loadPortalAccess(commercialClientId);
  const showPrices = canUseFeature(portalAccess, "prices");
  const canFavorite = canUseFeature(portalAccess, "favorites");
  const canCompare = canUseFeature(portalAccess, "compare");
  const conditions = internal || !showPrices ? null : await getConditionsView(user.id, commercialClientId);
  // Cotizador prendido (equipo): el catálogo muestra los precios del cliente de la cotización.
  const quoterCtx = internal ? await getQuoterContext() : null;
  const quoter = quoterCtx ? await activePriceClient(quoterCtx) : null;
  const ctx = {
    commercialClientId,
    userId: user.id,
    isAdmin: internal,
    priceClientId: quoter?.portalClientId ? quoter.portalClientId : conditions ? conditions.priceClientId : commercialClientId,
  };
  const conditionsToggle = conditions?.offerToggle ? <ConditionsToggle on={conditions.conditionsOn} /> : null;
  // Debajo: «Ocultar precios para mostrar a tus clientes» (clientes del portal; el equipo tiene «Catálogo sin precios»).
  const presentationToggle = internal ? null : <PresentationToggle />;
  const toggles = (layout: string) =>
    conditionsToggle || presentationToggle ? (
      <div className={layout}>
        {conditionsToggle}
        {presentationToggle}
      </div>
    ) : null;
  // Editar precios desde el catálogo: quien gestiona márgenes y ve costos.
  const permissions = internal ? (await getCurrentPermissions()).permissions : null;
  const canEditPrices = !!permissions && permissionsHave(permissions, "margins.manage") && canSeeCosts(permissions);
  // Estrella (sale primero al entrar a la marca): quien edita productos.
  const canFeature = !!permissions && permissionsHave(permissions, "products.edit");
  const filters = {
    search: urlState.search,
    brandIds: urlState.brandIds,
    distributorIds: isAdmin ? urlState.distributorIds : undefined,
    categoryIds: urlState.categoryIds,
    lineIds: urlState.lineIds,
    stock: urlState.stock,
    includeOutOfStock: urlState.includeOutOfStock,
    hasDiscount: urlState.hasDiscount,
    favoritesOnly: urlState.favoritesOnly,
    labelIds: urlState.labelIds,
    commercialTags: urlState.commercialTags,
    crestronOnly: urlState.crestronOnly,
    kind: urlState.kind,
    minPrice: urlState.minPrice,
    maxPrice: urlState.maxPrice,
    sort: urlState.sort,
    page: urlState.page,
    pageSize: urlState.pageSize,
  };

  // Grilla y barra: un groupBy por marca. No se leen ni cotizan todos los productos.
  const showGrid = rawParams.all !== "1" && countActiveCatalogFilters(urlState) === 0;
  const brandsPromise = listVisibleCatalogBrands(ctx);
  if (showGrid) {
    const [listed, quickCounts] = await Promise.all([brandsPromise, listQuickFilterCounts(filters, ctx)]);
    return (
      <>
        <RememberCatalog memoryKey="portal" />
        {toggles("mx-auto mb-4 grid max-w-4xl gap-2 sm:grid-cols-2")}
        <QuickFilterBar counts={quickCounts} state={urlState} params={rawParams} basePath="/portal/products" className="mx-auto mb-5 max-w-4xl" />
        <BrandGrid brands={listed.brands} total={listed.total} basePath="/portal/products" />
      </>
    );
  }
  const activeBrandId = urlState.brandIds?.length === 1 ? urlState.brandIds[0] : null;

  const [listed, { items, total, page, pageSize }, meta, draft, categoryTree, brandSeries, quickCounts] = await Promise.all([
    brandsPromise,
    getCatalog(filters, ctx),
    catalogFilterMeta(filters),
    // Pedidos apagados (src/lib/customer-orders.ts): sin «Mi pedido».
    CUSTOMER_ORDERS_ENABLED ? getActiveDraftSummary(user.id) : null,
    listCatalogCategoryTree(filters, ctx),
    listBrandSeriesFacet(filters, ctx),
    listQuickFilterCounts(filters, ctx),
  ]);
  const brands = listed.brands;
  // «Destacar rubro en su marca» en cada tarjeta (equipo con permiso de estrella).
  const rubroHighlights = canFeature ? await getRubroHighlights(items.map((i) => i.id)) : undefined;
  // Por producto: si el cliente de la cotización lo ve, de dónde sale el precio y si se puede cotizar.
  const quoterFlags = quoter?.on ? Object.fromEntries(await quoterPrices(items.map((i) => i.id), quoter.portalClientId, quoter.clientName)) : undefined;
  // Series del fabricante: debajo de Rubros (columna en PC; mismo desplegable en tablet y celular).
  const seriesProps = { series: brandSeries, brandIds: urlState.brandIds, crestronOnly: urlState.crestronOnly, activeIds: urlState.lineIds, params: rawParams, basePath: "/portal/products" };
  const series = hasSeriesFilter(seriesProps)
    ? { sidebar: <SeriesFilterPanel {...seriesProps} />, panel: <SeriesFilterPanel {...seriesProps} variant="panel" /> }
    : null;
  const categoryProps = {
    series,
    nodes: categoryTree,
    activeId: urlState.categoryIds?.[0] ?? null,
    params: rawParams,
    basePath: "/portal/products",
  };
  // Un solo rubro y presente en el árbol: su camino ya se ve arriba del listado.
  const categoryInPath = urlState.categoryIds?.length === 1 && categoryTree.some((n) => n.id === categoryProps.activeId);
  const comingSoonBrand = activeBrandId ? brands.find((b) => b.id === activeBrandId && b.comingSoon) ?? null : null;

  const onlyComingSoon = comingSoonBrand !== null && total === 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  // «Lo más buscado» del panel: lo registra el navegador, de todos (el panel separa clientes y equipo). Solo la primera página.
  const searchEvent = urlState.search?.trim() && page === 1 ? { kind: "search" as const, query: urlState.search, results: total, surface: "portal" as const } : null;

  const paginationParams = new URLSearchParams();
  for (const [key, value] of Object.entries(rawParams)) {
    if (key === "page" || value == null) continue;
    // keep perPage so page navigation preserves the chosen page size
    if (Array.isArray(value)) for (const v of value) paginationParams.append(key, v);
    else paginationParams.set(key, value);
  }

  return (
    <>
      <RememberCatalog memoryKey="portal" />
      <ActivityBeacon event={searchEvent} />
      {/*
        PC: la columna de rubros arranca a la altura del título y el resto va a su derecha.
        Orden de la derecha: encabezado (título, aviso de precios, Soundtec AI) → marcas (el
        alcance) → buscar/ordenar/vista (refinan dentro de ese alcance) → camino del rubro y
        cantidad → resultados.
      */}
      <div className="xl:grid xl:grid-cols-[16rem_minmax(0,1fr)] xl:gap-8">
        <CatalogCategoryRail {...categoryProps} below={toggles("space-y-2")} />
        <div className="min-w-0 space-y-6">
          <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <h1 className="heading-2 leading-none">Catálogo</h1>
              {showPrices ? <PriceTaxNotice className="mt-2.5" /> : null}
            </div>
            <div className="flex flex-wrap items-center gap-2 sm:justify-end">
              {draft ? (
                <Link
                  href={`/portal/requests/${draft.id}`}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-4 text-sm font-medium text-primary hover:bg-primary/15"
                >
                  <Send className="h-4 w-4" />
                  Mi pedido ({draft.itemCount})
                </Link>
              ) : null}
              {canUseFeature(portalAccess, "assistant") ? <AssistantEntry href="/expo?from=portal" /> : null}
            </div>
          </header>

          {/* Celular y tablet (sin columna de rubros): el control va arriba del listado. */}
          {toggles("grid gap-2 sm:grid-cols-2 xl:hidden")}

          <BrandBar brands={brands} activeBrandId={activeBrandId ?? (urlState.crestronOnly ? CRESTRON_HOME_ID : null)} activeBrandIds={urlState.brandIds} basePath="/portal/products" />

          {comingSoonBrand ? <ComingSoonBanner brand={comingSoonBrand} /> : null}

      {/* Marca «Próximamente» sin productos: solo el aviso, sin «0 resultados» ni buscador vacío. */}
      {onlyComingSoon ? null : (
      <CatalogMultiSelectProvider productIds={items.map((i) => i.id)} canEditPrices={canEditPrices} canOrder={CUSTOMER_ORDERS_ENABLED && canUseFeature(portalAccess, "orders")}>
      <CatalogLayout
        state={urlState}
        meta={meta}
        total={total}
        categoryShownAbove={categoryInPath}
        toolbar={<CatalogToolbar state={urlState} />}
        quickFilters={<QuickFilterBar counts={quickCounts} state={urlState} params={rawParams} basePath="/portal/products" />}
        lead={<CatalogCategoryBar {...categoryProps} />}
      >
        {items.length === 0 && comingSoonBrand ? null : items.length === 0 ? (
          <EmptyState
            icon={<Package className="h-5 w-5" />}
            title="Sin resultados"
            description="Probá con otra palabra, otra marca o «Todos los rubros»."
          />
        ) : urlState.view === "table" ? (
          <CatalogTable items={items} internal={internal} canFavorite={canFavorite} canCompare={canCompare} quoterFlags={quoterFlags} />
        ) : (
          // Una sola grilla continua (destacados primero, después los rubros en el orden de la marca), sin títulos.
          <CatalogGrid items={items} internal={internal} canFeature={canFeature} rubroHighlights={rubroHighlights} withSidebar canFavorite={canFavorite} canCompare={canCompare} quoterFlags={quoterFlags} />
        )}

        {totalPages > 1 ? (
          <div className="flex flex-wrap items-center justify-center gap-2 border-t border-border pt-6 text-sm">
            {page > 1 ? (
              <Link
                href={`?${(() => {
                  const p = new URLSearchParams(paginationParams.toString());
                  p.set("page", String(page - 1));
                  return p.toString();
                })()}`}
                className="rounded-md border border-border px-3 py-1.5 hover:bg-secondary"
              >
                Anterior
              </Link>
            ) : null}
            <span className="text-muted-foreground">
              Página {page} de {totalPages}
            </span>
            {page < totalPages ? (
              <Link
                href={`?${(() => {
                  const p = new URLSearchParams(paginationParams.toString());
                  p.set("page", String(page + 1));
                  return p.toString();
                })()}`}
                className="rounded-md border border-border px-3 py-1.5 hover:bg-secondary"
              >
                Siguiente
              </Link>
            ) : null}
          </div>
        ) : null}
      </CatalogLayout>
      </CatalogMultiSelectProvider>
      )}
        </div>
      </div>
    </>
  );
}
