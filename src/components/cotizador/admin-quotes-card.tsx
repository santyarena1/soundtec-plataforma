/**
 * Cotizaciones del Cotizador en las fichas del admin (cliente, usuario del
 * equipo, usuario de un cliente): número, fecha, quién la hizo, quién la
 * tiene, total + IVA, estado y último contacto, con link para abrirla.
 * Solo la ven los admins y quien tiene «Ver las cotizaciones de todos».
 */
import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { Badge } from "@/components/ui/badge";
import { formatDateShort, formatUsd } from "@/lib/utils";
import { STATUS_LABEL, STATUS_TONE, effectiveStatus, quoteTotals, timeAgo, type CotizadorStatusKey, type EffectiveStatus } from "@/lib/cotizador/core";
import { isAdminRole, permissionsHave, type Permissions } from "@/lib/permissions";

/** ¿Puede ver las cotizaciones del Cotizador de otros en el admin? */
export function canSeeQuoterQuotes(user: { role: string }, permissions: Permissions): boolean {
  return isAdminRole(user.role) || permissionsHave(permissions, "quotes.view_all");
}

const FILTERS: Array<{ value: EffectiveStatus | ""; label: string }> = [
  { value: "", label: "Todas" },
  { value: "DRAFT", label: "Borrador" },
  { value: "SENT", label: "Enviada" },
  { value: "VIEWED", label: "Vista" },
  { value: "ON_HOLD", label: "En espera" },
  { value: "ACCEPTED", label: "Aceptada" },
  { value: "NOT_ADVANCED", label: "No avanzó" },
  { value: "EXPIRED", label: "Vencida" },
];

export function parseQuoteFilter(value: string | undefined): EffectiveStatus | "" {
  return FILTERS.find((f) => f.value === value)?.value ?? "";
}

export async function AdminQuotesCard({
  title,
  where,
  status = "",
  filterHref,
  testId,
}: {
  title: string;
  where: Prisma.CotizadorQuoteWhereInput;
  status?: EffectiveStatus | "";
  /** Con esto se muestran los filtros de estado (arma el link de cada uno). */
  filterHref?: (status: EffectiveStatus | "") => string;
  testId?: string;
}) {
  const rows = await prisma.cotizadorQuote.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: 200,
    select: {
      id: true,
      number: true,
      status: true,
      validUntil: true,
      createdAt: true,
      ownerId: true,
      createdById: true,
      lastContactAt: true,
      discountPercent: true,
      client: { select: { name: true } },
      items: { select: { quantity: true, unitPriceUsd: true, approvedDiscountPercent: true } },
    },
  });
  const ids = [...new Set(rows.flatMap((r) => [r.ownerId, r.createdById]).filter((x): x is string => Boolean(x)))];
  const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
  const names = new Map(users.map((u) => [u.id, u.name]));
  const list = rows
    .map((r) => ({
      ...r,
      effective: effectiveStatus(r.status as CotizadorStatusKey, r.validUntil),
      totalUsd: quoteTotals(
        r.items.map((i) => ({ quantity: i.quantity, unitPriceUsd: Number(i.unitPriceUsd), approvedDiscountPercent: i.approvedDiscountPercent == null ? null : Number(i.approvedDiscountPercent) })),
        r.discountPercent == null ? null : Number(r.discountPercent)
      ).totalUsd,
    }))
    .filter((r) => !status || r.effective === status);

  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-4 shadow-sm" data-testid={testId}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold">{title}</h2>
        <span className="text-sm text-muted-foreground">{list.length} {list.length === 1 ? "cotización" : "cotizaciones"}</span>
      </div>
      {filterHref ? (
        <nav aria-label={`Filtrar ${title} por estado`} className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <Link
              key={f.value || "all"}
              href={filterHref(f.value)}
              scroll={false}
              className={`rounded-full border px-3 py-1 text-sm ${status === f.value ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-secondary"}`}
            >
              {f.label}
            </Link>
          ))}
        </nav>
      ) : null}
      {list.length ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs uppercase tracking-wider text-muted-foreground">
                <th className="py-2 pr-3">Número</th>
                <th className="py-2 pr-3">Fecha</th>
                <th className="py-2 pr-3">Cliente</th>
                <th className="py-2 pr-3">La hizo</th>
                <th className="py-2 pr-3">La tiene</th>
                <th className="py-2 pr-3 text-right">Total</th>
                <th className="py-2 pr-3">Estado</th>
                <th className="py-2 pr-3">Último contacto</th>
                <th className="py-2" />
              </tr>
            </thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.id} className="border-b border-border/70 last:border-0">
                  <td className="py-2 pr-3 font-semibold text-primary">{r.number}</td>
                  <td className="py-2 pr-3 tabular-nums">{formatDateShort(r.createdAt)}</td>
                  <td className="py-2 pr-3">{r.client?.name ?? "Sin cliente"}</td>
                  <td className="py-2 pr-3">{names.get(r.createdById ?? r.ownerId) ?? "—"}</td>
                  <td className="py-2 pr-3">{names.get(r.ownerId) ?? "—"}</td>
                  <td className="whitespace-nowrap py-2 pr-3 text-right font-semibold tabular-nums">{formatUsd(r.totalUsd)} <span className="font-normal text-muted-foreground">+ IVA</span></td>
                  <td className="py-2 pr-3"><Badge tone={STATUS_TONE[r.effective]}>{STATUS_LABEL[r.effective]}</Badge></td>
                  <td className="py-2 pr-3 text-muted-foreground">{r.lastContactAt ? timeAgo(r.lastContactAt) : "—"}</td>
                  <td className="py-2 text-right">
                    <Link href={`/portal/cotizaciones/${r.id}`} className="inline-flex h-9 items-center rounded-md border border-border px-3 font-medium hover:bg-secondary">
                      Abrir
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{status ? "No hay cotizaciones con ese estado." : "Todavía no hay cotizaciones del Cotizador."}</p>
      )}
    </section>
  );
}
