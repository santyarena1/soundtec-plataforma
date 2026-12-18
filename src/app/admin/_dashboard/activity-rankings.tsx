import Link from "next/link";
import { Eye, Info, Search, SearchX } from "lucide-react";
import { surfaceLabel } from "@/lib/activity/audience";
import { productLabel } from "@/lib/reports/aggregate";
import type { RankedSearch, RankedView } from "@/lib/activity/types";
import { Quiet, timeOrDate } from "./ui";

/**
 * Listas de «Lo más buscado», «Búsquedas sin resultados» y «Fichas más
 * vistas». Las mismas en el inicio del panel y en Reportes: término o
 * producto, personas distintas, cuántas veces, dónde y cuándo fue la última.
 */

const plural = (n: number, one: string, many: string) => `${n.toLocaleString("es-AR")} ${n === 1 ? one : many}`;
const where = (surfaces: string[]) => surfaces.map(surfaceLabel).join(" · ");

function Figures({ people, count, unit }: { people: number; count: number; unit: [string, string] }) {
  return (
    <span className="shrink-0 text-right leading-tight">
      <span className="block text-sm font-semibold tabular-nums">{plural(people, "persona", "personas")}</span>
      <span className="block text-[11px] text-muted-foreground tabular-nums">{plural(count, unit[0], unit[1])}</span>
    </span>
  );
}

export function SearchRanking({ rows, zero = false, empty, now, testId }: { rows: RankedSearch[]; zero?: boolean; empty: string; now: Date; testId?: string }) {
  if (!rows.length) return <Quiet>{empty}</Quiet>;
  const Icon = zero ? SearchX : Search;
  return (
    <ol className="divide-y divide-border">
      {rows.map((s, i) => (
        <li key={s.query} data-testid={testId}>
          <Link
            // Con resultados: lo que vio quien buscó. Sin resultados: el buscador del panel, para ver si está cargado con otro nombre.
            href={zero ? `/admin/products?q=${encodeURIComponent(s.query)}` : `/portal/products?q=${encodeURIComponent(s.query)}`}
            className="group -mx-2 flex items-center justify-between gap-3 rounded-md px-2 py-1.5 hover:bg-accent/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="flex min-w-0 items-start gap-2">
              <span className="mt-0.5 w-4 shrink-0 text-right text-[11px] font-semibold tabular-nums text-muted-foreground">{i + 1}</span>
              <span className="min-w-0">
                <span className="flex min-w-0 items-center gap-1.5 text-sm group-hover:text-accent">
                  <Icon className={zero ? "h-3 w-3 shrink-0 text-warning" : "h-3 w-3 shrink-0 text-muted-foreground"} aria-hidden />
                  <span className="truncate">{s.query}</span>
                </span>
                <span className="block truncate text-[11px] text-muted-foreground">
                  {where(s.surfaces)} · última {timeOrDate(s.lastAt, now)}
                  {zero ? null : ` · ${plural(s.lastResults, "resultado", "resultados")}`}
                </span>
              </span>
            </span>
            <Figures people={s.people} count={s.count} unit={["vez", "veces"]} />
          </Link>
        </li>
      ))}
    </ol>
  );
}

export function ViewRanking({
  rows,
  empty,
  now,
  viewedBy,
  testId,
}: {
  rows: RankedView[];
  empty: string;
  now: Date;
  viewedBy?: Map<string, Array<{ id: string; company: string }>>;
  testId?: string;
}) {
  if (!rows.length) return <Quiet>{empty}</Quiet>;
  const max = Math.max(1, ...rows.map((p) => p.people));
  return (
    <ol className="space-y-2.5">
      {rows.map((p, i) => {
        const clients = viewedBy?.get(p.productId) ?? [];
        return (
          <li key={p.productId} className="min-w-0" data-testid={testId}>
            <div className="flex items-start justify-between gap-3">
              <span className="flex min-w-0 items-start gap-2">
                <span className="mt-0.5 w-4 shrink-0 text-right text-[11px] font-semibold tabular-nums text-muted-foreground">{i + 1}</span>
                <span className="min-w-0">
                  <Link href={`/admin/products/${p.productId}`} className="block truncate text-sm font-medium hover:text-accent hover:underline">
                    {productLabel(p)}
                  </Link>
                  <span className="block truncate text-[11px] text-muted-foreground">
                    {[p.brand ?? "Sin marca", where(p.surfaces), `última ${timeOrDate(p.lastAt, now)}`].filter(Boolean).join(" · ")}
                  </span>
                </span>
              </span>
              <Figures people={p.people} count={p.count} unit={["vista", "vistas"]} />
            </div>
            <div className="ml-6 mt-1 h-1 overflow-hidden rounded-full bg-secondary" aria-hidden>
              <div className="h-full rounded-full bg-accent/70" style={{ width: `${Math.max(6, (p.people / max) * 100)}%` }} />
            </div>
            {clients.length ? (
              <p className="ml-6 mt-0.5 truncate text-[11px] text-muted-foreground">
                <Eye className="mr-1 inline h-3 w-3 align-[-2px]" aria-hidden />
                {clients.map((c, j) => (
                  <span key={c.id}>
                    {j ? ", " : ""}
                    <Link href={`/admin/clients/${c.id}`} className="text-foreground/80 hover:text-accent hover:underline">
                      {c.company}
                    </Link>
                  </span>
                ))}
              </p>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

/** «Datos completos desde…»: el período arranca antes de que se registrara todo el portal. */
export function CompletenessNote({ since }: { since: Date | null }) {
  if (!since) return null;
  const date = since.toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Argentina/Buenos_Aires" });
  return (
    <p className="mb-3 flex items-start gap-1.5 rounded-md border border-border bg-secondary/50 px-2.5 py-1.5 text-[11px] leading-snug text-muted-foreground" data-testid="activity-complete-since">
      <Info className="mt-px h-3 w-3 shrink-0" aria-hidden />
      <span>
        <strong className="font-semibold text-foreground">Datos completos desde el {date}.</strong> Antes solo se contaban clientes y visitantes en el catálogo y el portal (sin el
        equipo, Soundtec AI ni listas), y las fichas vistas por bots se descartaron.
      </span>
    </p>
  );
}
