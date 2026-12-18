import { isCatalogModeOn } from "@/lib/catalog-mode";
import Link from "next/link";
import { cookies } from "next/headers";
import { getViewerSession } from "@/lib/auth-helpers";
import { catalogFilterMeta, getCatalog, listBrandSeriesFacet, listQuickFilterCounts, listVisibleCatalogBrands, type CatalogContext } from "@/lib/catalog";
import { canUseFeature } from "@/lib/portal-access";
import { getViewerPortalAccess } from "@/server/portal-access-viewer";
import { QuickFilterBar } from "@/components/catalog/quick-filter-bar";
import { parseCatalogSearchParams, countActiveCatalogFilters, withoutLegacyFamilyParam } from "@/lib/catalog-url";
import { redirect } from "next/navigation";
import { SeriesFilterPanel, hasSeriesFilter } from "@/components/catalog/series-filter-panel";
import { CategoryDropdown } from "@/app/portal/products/catalog-category-client";
import { CRESTRON_HOME_ID, getCatalogBrands, totalProducts } from "@/lib/catalog-brands";
import { BrandGrid } from "@/app/catalogo/brand-grid";
import { BrandBar } from "@/app/catalogo/brand-bar";
import { StickyAccountCta } from "@/components/catalog/account-cta";
import { CatalogToolbar } from "@/app/portal/products/catalog-toolbar";
import { CatalogLayout } from "@/app/portal/products/catalog-sidebar";
import { CatalogGrid } from "@/app/portal/products/catalog-grid";
import { CatalogTable } from "@/app/portal/products/catalog-table";
import { EmptyState } from "@/components/ui/empty-state";
import { AssistantEntry } from "@/components/expo/assistant-entry";
import { VISITOR_COOKIE, QR_COOKIE } from "@/lib/expo/visitor-cookies";
import { findLiveQr, recordVisit } from "@/server/expo/visits";
import { ArrowRight, Package } from "lucide-react";
import type { Metadata } from "next";
import { ogImageUrl, ogMeta, siteCardUrl } from "@/lib/og/meta";
import { RememberCatalog } from "@/components/catalog/catalog-memory";
import { ComingSoonBanner } from "@/components/catalog/coming-soon-banner";
import { logCatalogSearch } from "@/server/catalog/search-log";

export const dynamic = "force-dynamic";

const BASE_PATH = "/catalogo";

/** Vista previa al pegar el enlace: la de la marca si viene filtrado por una, o la del catálogo. */
export async function generateMetadata({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }): Promise<Metadata> {
  const sp = await searchParams;
  const rawBrand = Array.isArray(sp.brand) ? sp.brand[0] : sp.brand;
  const brandId = sp.crestron === "1" ? CRESTRON_HOME_ID : rawBrand?.split(",")[0];
  const brand = brandId ? (await getCatalogBrands().catch(() => [])).find((b) => b.id === brandId) : undefined;
  if (brand) {
    return {
      title: `${brand.name} · Catálogo`,
      ...ogMeta({
        title: `${brand.name} en SOUNDTEC`,
        description: `${brand.count.toLocaleString("es-AR")} productos con ficha técnica.`,
        image: ogImageUrl(`/api/og/brand/${brand.id}`),
      }),
    };
  }
  return {
    title: "Catálogo",
    ...ogMeta({ title: "Catálogo SOUNDTEC", description: "Todas nuestras marcas, con la ficha técnica de cada producto.", image: siteCardUrl("catalogo") }),
  };
}

/**
 * Catálogo público: cualquiera puede explorar productos y fichas técnicas.
 * Sin precios, sin stock, sin favoritos ni pedidos. Para eso hay que ingresar.
 */
export default async function PublicCatalogPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const rawParams = await searchParams;
  // ?family= (familias retiradas) → la misma vista sin ese filtro; ahora se filtra por serie (?line=).
  const legacy = withoutLegacyFamilyParam(BASE_PATH, rawParams);
  if (legacy) redirect(legacy);
  const urlState = parseCatalogSearchParams(rawParams);
  // Con «Ver como», el usuario visto (no el admin).
  const session = await getViewerSession();
  // En modo catálogo (vendedor mostrándolo) se ve como un visitante: sin atajos al portal.
  const isLogged = !!session?.user && !isCatalogModeOn();

  // Usuario del portal con sesión: también acá ve solo las marcas y rubros de su cuenta (en modo catálogo, como un visitante).
  const viewer = isCatalogModeOn() ? null : await getViewerPortalAccess();
  const accessClientId = viewer?.isPortalClient ? viewer.clientId : null;
  const showAssistant = !viewer || canUseFeature(viewer.access, "assistant");

  const showAll = rawParams.all === "1";
  const brands = viewer?.restrictsProducts
    ? (await listVisibleCatalogBrands({ commercialClientId: null, userId: null, isAdmin: false, publicMode: true, accessClientId })).brands
    : await getCatalogBrands();
  if (!showAll && countActiveCatalogFilters(urlState) === 0 && !urlState.search?.trim()) {
    const total = totalProducts(brands);
    return (
      <>
        <RememberCatalog memoryKey="public" />
        <BrandGrid brands={brands} total={total} />
      </>
    );
  }
  const activeBrandId = urlState.brandIds?.length === 1 ? urlState.brandIds[0] : null;
  const comingSoonBrand = activeBrandId ? brands.find((b) => b.id === activeBrandId && b.comingSoon) ?? null : null;
  if (activeBrandId) {
    const store = await cookies();
    // La vista de marca se atribuye al QR solo mientras su evento está vigente.
    const qr = await findLiveQr(store.get(QR_COOKIE)?.value).catch(() => null);
    await recordVisit({ visitorId: store.get(VISITOR_COOKIE)?.value, qrId: qr?.id, type: "BRAND_VIEW", brandId: activeBrandId });
  }

  const ctx: CatalogContext = { commercialClientId: null, userId: null, isAdmin: false, publicMode: true, accessClientId };
  const filters = {
    search: urlState.search,
    brandIds: urlState.brandIds,
    categoryIds: urlState.categoryIds,
    lineIds: urlState.lineIds,
    crestronOnly: urlState.crestronOnly,
    labelIds: urlState.labelIds,
    commercialTags: urlState.commercialTags,
    kind: urlState.kind,
    sort: urlState.sort,
    page: urlState.page,
    pageSize: urlState.pageSize,
    includeOutOfStock: true,
  };

  const [{ items, total, page, pageSize }, meta, brandSeries, quickCounts] = await Promise.all([
    getCatalog(filters, ctx),
    catalogFilterMeta(filters),
    listBrandSeriesFacet(filters, ctx),
    listQuickFilterCounts(filters, ctx),
  ]);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  // Para «Lo más buscado» del panel. No espera a la base. El equipo interno no cuenta.
  const viewerRole = session?.user?.role;
  if (!viewerRole || viewerRole === "CLIENT" || isCatalogModeOn()) {
    logCatalogSearch({ query: urlState.search, results: total, surface: "catalogo", page, userId: viewerRole === "CLIENT" && !isCatalogModeOn() ? session?.user?.id : null });
  }

  // Series del fabricante: el catálogo público no tiene columna de rubros, va en su desplegable arriba del listado.
  const seriesProps = { series: brandSeries, brandIds: urlState.brandIds, crestronOnly: urlState.crestronOnly, activeIds: urlState.lineIds, params: rawParams, basePath: BASE_PATH };
  const seriesLead = hasSeriesFilter(seriesProps) ? (
    <CategoryDropdown label="Series">
      <SeriesFilterPanel {...seriesProps} variant="panel" />
    </CategoryDropdown>
  ) : null;

  const pageHref = (target: number) => {
    const p = new URLSearchParams();
    for (const [key, value] of Object.entries(rawParams)) {
      if (key === "page" || value == null) continue;
      if (Array.isArray(value)) for (const v of value) p.append(key, v);
      else p.set(key, value);
    }
    p.set("page", String(target));
    return `${BASE_PATH}?${p.toString()}`;
  };

  return (
    <div className={isLogged ? "space-y-6" : "space-y-6 pb-20 sm:pb-0"}>
      <RememberCatalog memoryKey="public" />
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="heading-1">Explorá los productos que representamos.</h1>
          <p className="muted-text mt-2 max-w-2xl">
            Fichas técnicas completas, especificaciones, documentos y accesorios de audio, video, control y
            videoconferencia. Precio y disponibilidad se ven con una cuenta de cliente.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {showAssistant ? <AssistantEntry href="/expo?from=catalogo" /> : null}
          {isLogged ? (
            <Link
              href="/portal/products"
              className="inline-flex h-10 shrink-0 items-center gap-2 rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground hover:bg-primary/90"
            >
              Ir a mi catálogo con precios <ArrowRight className="h-4 w-4" />
            </Link>
          ) : null}
        </div>
      </div>

      {!isLogged ? <StickyAccountCta /> : null}

      <BrandBar brands={brands} activeBrandId={activeBrandId ?? (urlState.crestronOnly ? CRESTRON_HOME_ID : null)} activeBrandIds={urlState.brandIds} />

      {comingSoonBrand ? <ComingSoonBanner brand={comingSoonBrand} /> : null}

      {/* Marca «Próximamente» sin productos: solo el aviso, sin «0 resultados» ni buscador vacío. */}
      {comingSoonBrand && total === 0 ? null : (
      <CatalogLayout
        state={urlState}
        meta={meta}
        total={total}
        publicMode
        toolbar={<CatalogToolbar state={urlState} publicMode />}
        quickFilters={<QuickFilterBar counts={quickCounts} state={urlState} params={rawParams} basePath={BASE_PATH} />}
        lead={seriesLead}
      >
        {items.length === 0 && comingSoonBrand ? null : items.length === 0 ? (
          <EmptyState
            icon={<Package className="h-5 w-5" />}
            title="Sin resultados"
            description="Probá con otra búsqueda o quitá filtros."
          />
        ) : urlState.view === "table" ? (
          <CatalogTable items={items} publicMode basePath={BASE_PATH} />
        ) : (
          // Una sola grilla continua (destacados primero, después los rubros en el orden de la marca), sin títulos.
          <CatalogGrid items={items} publicMode basePath={BASE_PATH} />
        )}

        {totalPages > 1 ? (
          <div className="flex flex-wrap items-center justify-center gap-2 border-t border-border pt-6 text-sm">
            {page > 1 ? (
              <Link href={pageHref(page - 1)} className="rounded-md border border-border px-3 py-1.5 hover:bg-secondary">
                Anterior
              </Link>
            ) : null}
            <span className="text-muted-foreground">
              Página {page} de {totalPages}
            </span>
            {page < totalPages ? (
              <Link href={pageHref(page + 1)} className="rounded-md border border-border px-3 py-1.5 hover:bg-secondary">
                Siguiente
              </Link>
            ) : null}
          </div>
        ) : null}
      </CatalogLayout>
      )}
    </div>
  );
}
