import { Mail } from "lucide-react";
import { requireStaff } from "@/lib/auth-helpers";
import { parseReportPeriod } from "@/lib/reports/period";
import { audienceOf, parseAudienceFilter } from "@/lib/activity/audience";
import { AudiencePicker, PeriodPicker } from "../_dashboard/activity-filters";
import { PageHeader } from "@/components/ui/page-header";
import { ButtonLink } from "@/components/ui/button";
import { buildViewer } from "@/server/dashboard/viewer";
import { loadReport } from "@/server/reports/load";
import { Figure } from "./_ui";
import { CatalogSection, PricesSection } from "./_catalog";
import { ClientsSection, HealthSection, SalesSection, SearchesSection } from "./_clients";

export const metadata = { title: "Admin · Reportes" };
export const dynamic = "force-dynamic";

type SP = { periodo?: string; desde?: string; hasta?: string; quien?: string };

export default async function ReportsPage({ searchParams }: { searchParams: SP }) {
  const { user, permissions, isAdmin } = await requireStaff("reports.view");
  const viewer = buildViewer(user, permissions, isAdmin);
  const now = new Date();
  const period = parseReportPeriod(searchParams ?? {}, now);
  const audience = parseAudienceFilter(searchParams?.quien);
  const data = await loadReport(viewer, period, { now, audience: audienceOf(audience), cacheKey: `${period.kind}|${period.fromInput}|${period.toInput}` });
  const c = data.catalog;
  const cl = data.clients;

  return (
    <div className="mx-auto max-w-[1480px] space-y-6">
      <PageHeader
        title="Reportes"
        description={`Novedades ${period.kind === "custom" ? period.label : `de los ${period.label}`}: lo que trajeron los proveedores, lo que buscan los clientes y lo que quedó para resolver. Cada línea lleva a donde se resuelve.`}
        actions={
          isAdmin ? (
            <ButtonLink href="/admin/reportes/configuracion" variant="outline" size="sm">
              <Mail className="h-4 w-4" /> Configurar mails
            </ButtonLink>
          ) : null
        }
      />
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
        <PeriodPicker basePath="/admin/reportes" period={period} audience={audience} />
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">Búsquedas y fichas de</span>
          <AudiencePicker basePath="/admin/reportes" period={period} audience={audience} />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7" data-testid="report-figures">
        {c ? <Figure value={c.pendingNewTotal} label="nuevos para aprobar" tone="warn" href="#catalogo" /> : null}
        {c ? <Figure value={c.priceChanges.ups + c.priceChanges.downs} label="cambios de costo" href="#costos" /> : null}
        {c ? <Figure value={c.stock.wentOutCount} label="quedaron sin stock" href="#stock" /> : null}
        {cl ? <Figure value={cl.noResultsTotal} label="búsquedas sin resultados" tone="warn" href="#busquedas" /> : null}
        {cl?.requests ? <Figure value={cl.requests.pending} label="solicitudes de cuenta" tone="warn" href="#clientes" /> : null}
        {data.sales ? <Figure value={data.sales.issued} label="cotizaciones emitidas" href="#ventas" /> : null}
        {data.health ? <Figure value={data.health.mailFailed} label="mails que no salieron" tone="warn" href="#salud" /> : null}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {c ? <CatalogSection data={c} now={now} /> : null}
        {cl ? <SearchesSection data={cl} audience={audience} now={now} /> : null}
        {data.prices ? <PricesSection data={data.prices} now={now} /> : null}
        {cl ? <ClientsSection data={cl} now={now} /> : null}
        {data.sales ? <SalesSection data={data.sales} /> : null}
        {data.health ? <HealthSection data={data.health} /> : null}
      </div>

      <p className="text-xs text-muted-foreground">
        Los cambios de costo, stock y fichas salen del registro de cada sincronización (las ediciones a mano y los Excel importados no entran). Las búsquedas y fichas vistas son de todo el portal (catálogo público, portal, Soundtec AI, listas y links de cotización) y de todos: clientes, equipo y visitantes sin cuenta (se filtran arriba). No cuentan bots ni usuarios de prueba; la misma persona abriendo la misma ficha en 30 minutos es una vista. Datos de hace un par de minutos como mucho.
      </p>
    </div>
  );
}
