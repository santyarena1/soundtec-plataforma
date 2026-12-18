import { audienceFilterLabel, audienceOf, type AudienceFilter } from "@/lib/activity/audience";
import type { ReportPeriod } from "@/lib/reports/period";
import { loadProductInterest } from "@/server/dashboard/activity";
import type { DashboardViewer } from "@/server/dashboard/viewer";
import { AudiencePicker, PeriodPicker, activityHref } from "./activity-filters";
import { CompletenessNote, SearchRanking, ViewRanking } from "./activity-rankings";
import { BlockError, Panel, SubHead } from "./ui";

const plural = (n: number, one: string, many: string) => `${n.toLocaleString("es-AR")} ${n === 1 ? one : many}`;

export type InterestFilters = { period: ReportPeriod; audience: AudienceFilter };

/**
 * «Qué miran y qué buscan»: búsquedas y fichas de todo el portal (catálogo
 * público, portal, Soundtec AI, listas y links de cotización), de todos o del
 * tipo de persona elegido, en el período elegido (mismo selector que Reportes).
 */
export async function InterestBlock({ viewer, filters, className }: { viewer: DashboardViewer; filters: InterestFilters; className?: string }) {
  const { period, audience } = filters;
  const now = new Date();
  let data: Awaited<ReturnType<typeof loadProductInterest>>;
  try {
    data = await loadProductInterest(viewer, { from: period.from, to: period.to, audience: audienceOf(audience) });
  } catch (error) {
    console.error("[dashboard] interés", error);
    return <BlockError title="Qué miran y qué buscan" className={className} />;
  }
  const who = audience === "todos" ? "todos" : audienceFilterLabel(audience).toLowerCase();
  const reportHref = activityHref("/admin/reportes", period, audience, "busquedas");

  return (
    <Panel
      eyebrow={`Todo el portal · ${period.label} · ${who}`}
      title="Qué miran y qué buscan"
      className={className}
      tour="dash-interest"
      action={viewer.isAdmin || viewer.can("reports.view") ? { href: reportHref, label: "En Reportes" } : undefined}
    >
      <div id="interes" className="scroll-mt-24" />
      <div className="mb-3 flex flex-col items-start gap-2">
        <AudiencePicker basePath="/admin" period={period} audience={audience} anchor="interes" />
        <PeriodPicker basePath="/admin" period={period} audience={audience} anchor="interes" idPrefix="interest" />
      </div>
      <CompletenessNote since={data.completeSince} />
      <p className="mb-3 text-xs text-muted-foreground" data-testid="interest-totals">
        {plural(data.totals.searches, "búsqueda", "búsquedas")} de {plural(data.totals.searchPeople, "persona", "personas")} ·{" "}
        {plural(data.totals.views, "ficha abierta", "fichas abiertas")} por {plural(data.totals.viewPeople, "persona", "personas")}
      </p>
      <div className="grid gap-x-6 gap-y-2 md:grid-cols-2">
        <div className="min-w-0 md:row-span-2">
          <SubHead aside="ordenado por personas">Fichas más vistas</SubHead>
          <ViewRanking rows={data.views} viewedBy={data.viewedBy} now={now} empty="Nadie abrió fichas en el período." testId="interest-viewed" />
        </div>
        <div className="min-w-0">
          <SubHead>Lo más buscado</SubHead>
          <SearchRanking rows={data.searches} now={now} empty="Sin búsquedas con resultados en el período." testId="interest-search" />
        </div>
        <div className="min-w-0">
          <SubHead aside={data.totals.zeroSearches ? plural(data.totals.zeroSearches, "búsqueda", "búsquedas") : undefined}>Búsquedas sin resultados</SubHead>
          <SearchRanking rows={data.zeroResults} zero now={now} empty="Todo lo que buscaron encontró algo." testId="interest-zero" />
          {data.zeroResults.length ? <p className="mt-2 text-xs text-muted-foreground">Lo que piden y no está cargado (o tiene otro nombre). Cada término abre el buscador de productos.</p> : null}
        </div>
      </div>
    </Panel>
  );
}
