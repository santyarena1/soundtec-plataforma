import Link from "next/link";
import { cn } from "@/lib/utils";
import { AUDIENCE_FILTERS, activityHref, type AudienceFilter } from "@/lib/activity/audience";

export { activityHref };
import type { ReportPeriod } from "@/lib/reports/period";

const chip = (active: boolean) =>
  cn(
    "inline-flex items-center rounded-full border px-3 py-1 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
    active ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-secondary"
  );

/** Período (7 días, 30 días, de una fecha a otra), igual que en Reportes. */
export function PeriodPicker({
  basePath,
  period,
  audience,
  anchor,
  idPrefix = "report",
}: {
  basePath: string;
  period: ReportPeriod;
  audience: AudienceFilter;
  anchor?: string;
  /** Prefijo de los campos de fecha (#report-from / #report-to en Reportes). */
  idPrefix?: string;
}) {
  const id = idPrefix;
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="report-period">
      <Link href={activityHref(basePath, { kind: "7" }, audience, anchor)} className={chip(period.kind === "7")} scroll={false}>
        7 días
      </Link>
      <Link href={activityHref(basePath, { kind: "30" }, audience, anchor)} className={chip(period.kind === "30")} scroll={false}>
        30 días
      </Link>
      <form action={basePath} className={cn("flex max-w-full flex-wrap items-center gap-x-1.5 rounded-2xl border sm:rounded-full px-3 py-0.5 text-sm", period.kind === "custom" ? "border-primary" : "border-border")}>
        <input type="hidden" name="periodo" value="custom" />
        {audience !== "todos" ? <input type="hidden" name="quien" value={audience} /> : null}
        <label className="sr-only" htmlFor={`${id}-from`}>Desde</label>
        <input id={`${id}-from`} type="date" name="desde" defaultValue={period.fromInput} className="w-[7.75rem] min-w-0 bg-transparent text-sm tabular-nums outline-none" />
        <span className="text-muted-foreground">a</span>
        <label className="sr-only" htmlFor={`${id}-to`}>Hasta</label>
        <input id={`${id}-to`} type="date" name="hasta" defaultValue={period.toInput} className="w-[7.75rem] min-w-0 bg-transparent text-sm tabular-nums outline-none" />
        <button type="submit" className="rounded-full px-2 py-0.5 text-xs font-medium text-accent hover:bg-accent/10">
          Ver
        </button>
      </form>
    </div>
  );
}

/** Quién: todos (por defecto), clientes, equipo SOUNDTEC o visitantes sin cuenta. */
export function AudiencePicker({ basePath, period, audience, anchor }: { basePath: string; period: ReportPeriod; audience: AudienceFilter; anchor?: string }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Quién" data-testid="audience-filter">
      {AUDIENCE_FILTERS.map((f) => (
        <Link
          key={f.value}
          href={activityHref(basePath, period, f.value, anchor)}
          scroll={false}
          aria-current={audience === f.value ? "true" : undefined}
          className={cn(
            "rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            audience === f.value ? "bg-accent/15 text-accent" : "text-muted-foreground hover:bg-secondary hover:text-foreground"
          )}
        >
          {f.label}
        </Link>
      ))}
    </div>
  );
}
