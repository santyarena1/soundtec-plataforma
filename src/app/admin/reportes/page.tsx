import Link from "next/link";
import { Mail } from "lucide-react";
import { requireStaff } from "@/lib/auth-helpers";
import { cn } from "@/lib/utils";
import { parseReportPeriod, type ReportPeriod } from "@/lib/reports/period";
import { PageHeader } from "@/components/ui/page-header";
import { ButtonLink } from "@/components/ui/button";
import { buildViewer } from "@/server/dashboard/viewer";
import { loadReport } from "@/server/reports/load";
import { Figure } from "./_ui";
import { CatalogSection, PricesSection } from "./_catalog";
import { ClientsSection, HealthSection, SalesSection, SearchesSection } from "./_clients";

export const metadata = { title: "Admin · Reportes" };
export const dynamic = "force-dynamic";

type SP = { periodo?: string; desde?: string; hasta?: string };

function PeriodPicker({ period }: { period: ReportPeriod }) {
  const chip = (active: boolean) =>
    cn("rounded-full border px-3 py-1 text-sm transition-colors", active ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-secondary");
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="report-period">
      <Link href="/admin/reportes" className={chip(period.kind === "7")}>
        7 días
      </Link>
      <Link href="/admin/reportes?periodo=30" className={chip(period.kind === "30")}>
        30 días
      </Link>
      <form action="/admin/reportes" className={cn("flex items-center gap-1.5 rounded-full border px-3 py-0.5 text-sm", period.kind === "custom" ? "border-primary" : "border-border")}>
        <input type="hidden" name="periodo" value="custom" />
        <label className="sr-only" htmlFor="report-from">Desde</label>
        <input id="report-from" type="date" name="desde" defaultValue={period.fromInput} className="bg-transparent text-sm tabular-nums outline-none" />
        <span className="text-muted-foreground">a</span>
        <label className="sr-only" htmlFor="report-to">Hasta</label>
        <input id="report-to" type="date" name="hasta" defaultValue={period.toInput} className="bg-transparent text-sm tabular-nums outline-none" />
        <button type="submit" className="rounded-full px-2 py-0.5 text-xs font-medium text-accent hover:bg-accent/10">
          Ver
        </button>
      </form>
    </div>
  );
}

export default async function ReportsPage({ searchParams }: { searchParams: SP }) {
  const { user, permissions, isAdmin } = await requireStaff("reports.view");
  const viewer = buildViewer(user, permissions, isAdmin);
  const now = new Date();
  const period = parseReportPeriod(searchParams ?? {}, now);
  const data = await loadReport(viewer, period, { now, cacheKey: `${period.kind}|${period.fromInput}|${period.toInput}` });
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
      <PeriodPicker period={period} />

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
        {cl ? <SearchesSection data={cl} /> : null}
        {data.prices ? <PricesSection data={data.prices} now={now} /> : null}
        {cl ? <ClientsSection data={cl} now={now} /> : null}
        {data.sales ? <SalesSection data={data.sales} /> : null}
        {data.health ? <HealthSection data={data.health} /> : null}
      </div>

      <p className="text-xs text-muted-foreground">
        Los cambios de costo, stock y fichas salen del registro de cada sincronización (las ediciones a mano y los Excel importados no entran). Las búsquedas y vistas son de clientes y visitantes; las del equipo no se registran. Datos de hace un par de minutos como mucho.
      </p>
    </div>
  );
}
