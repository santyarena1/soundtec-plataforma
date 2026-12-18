import Link from "next/link";
import { redirect } from "next/navigation";
import { FileText, Search } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { formatDateShort, formatUsd } from "@/lib/utils";
import { STATUS_LABEL, STATUS_TONE, contactDue, quoteDate, timeAgo, type EffectiveStatus } from "@/lib/cotizador/core";
import { getQuoterContext } from "@/server/cotizador/access";
import { listQuotes } from "@/server/cotizador/quotes";
import { pendingDiscountCount } from "@/server/cotizador/discounts";
import { QuoteRowActions } from "./row-actions";
import { ReadOnlyBanner } from "./read-only-banner";
import { ForMeInbox } from "./for-me";
import { quoterInboxCount } from "@/server/cotizador/collab";

export const metadata = { title: "Mis cotizaciones" };

const STATUS_FILTERS: Array<{ value: EffectiveStatus | ""; label: string }> = [
  { value: "", label: "Todas" },
  { value: "DRAFT", label: "Borrador" },
  { value: "SENT", label: "Enviada" },
  { value: "VIEWED", label: "Vista" },
  { value: "ACCEPTED", label: "Aceptada" },
  { value: "NOT_ADVANCED", label: "No avanzó" },
  { value: "ON_HOLD", label: "En espera" },
  { value: "EXPIRED", label: "Vencida" },
];

type View = "" | "para-mi" | "recontactar";

export default async function MyQuotesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await getQuoterContext();
  if (!ctx) redirect("/portal");
  const params = await searchParams;
  const status = (STATUS_FILTERS.find((s) => s.value === params.estado)?.value ?? "") as EffectiveStatus | "";
  const q = (params.q ?? "").slice(0, 80);
  // Quien supervisa a otros por su rol («Jefe de ventas») ve las suyas y las de su equipo, con filtro por vendedor.
  const team = !ctx.isAdmin && ctx.supervisedIds.length > 0;
  const sellerId = ctx.isAdmin || team ? params.vendedor ?? "" : "";
  const view: View = params.vista === "para-mi" || params.vista === "recontactar" ? params.vista : "";
  const [rows, sellers, pendingDiscounts, inboxCount] = await Promise.all([
    view === "para-mi" ? Promise.resolve([]) : listQuotes(ctx, { q, status, sellerId, due: view === "recontactar" }),
    ctx.isAdmin
      ? prisma.cotizadorQuote.groupBy({ by: ["ownerId"], _count: { _all: true } }).then(async (groups) => {
          const users = await prisma.user.findMany({ where: { id: { in: groups.map((g) => g.ownerId) } }, select: { id: true, name: true } });
          return users.sort((a, b) => a.name.localeCompare(b.name, "es-AR"));
        })
      : team
        ? prisma.user.findMany({ where: { id: { in: [ctx.user.id, ...ctx.supervisedIds] } }, select: { id: true, name: true } }).then((users) => users.sort((a, b) => a.name.localeCompare(b.name, "es-AR")))
        : Promise.resolve([]),
    ctx.isAdmin ? pendingDiscountCount() : Promise.resolve(0),
    quoterInboxCount(ctx).catch(() => 0),
  ]);
  const hrefWith = (patch: Record<string, string>) => {
    const sp = new URLSearchParams();
    const next = { q, estado: status, vendedor: sellerId, vista: view, ...patch };
    for (const [k, v] of Object.entries(next)) if (v) sp.set(k, v);
    const s = sp.toString();
    return `/portal/cotizaciones${s ? `?${s}` : ""}`;
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="heading-2">{ctx.isAdmin ? "Cotizaciones del Cotizador" : team ? "Cotizaciones de tu equipo" : "Mis cotizaciones"}</h1>
          <p className="muted-text mt-1 max-w-2xl text-[15px]">
            {ctx.isAdmin
              ? "Las de todos los vendedores; filtrá por vendedor para ver las de uno."
              : team
                ? "Las tuyas y las de los vendedores a tu cargo; filtrá por vendedor para ver las de uno."
                : "Las que armaste desde el catálogo."} Tocá una para verla, mandarla o marcar cómo terminó. Los precios son en USD + IVA.
          </p>
        </div>
        <Link href="/portal/products" className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-accent px-5 text-[15px] font-semibold text-accent-foreground hover:bg-accent/90">
          <FileText className="h-4 w-4" aria-hidden /> Ir al catálogo a cotizar
        </Link>
      </header>

      {ctx.readOnly ? <ReadOnlyBanner name={ctx.user.name ?? "este usuario"} /> : null}

      <nav aria-label="Vistas" className="flex flex-wrap gap-2 border-b border-border pb-3">
        {([
          { value: "", label: "Cotizaciones" },
          { value: "recontactar", label: "Para recontactar" },
          { value: "para-mi", label: inboxCount ? `Para mí (${inboxCount})` : "Para mí" },
        ] as Array<{ value: View; label: string }>).map((v) => (
          <Link
            key={v.value || "all"}
            href={hrefWith({ vista: v.value, estado: "" })}
            aria-current={view === v.value ? "page" : undefined}
            className={`inline-flex h-11 items-center rounded-lg px-4 text-[15px] font-semibold ${view === v.value ? "bg-primary text-primary-foreground" : "border border-border bg-card text-foreground hover:bg-secondary"}`}
          >
            {v.label}
          </Link>
        ))}
      </nav>

      {view === "para-mi" ? <ForMeInbox ctx={ctx} pedido={params.pedido ?? null} /> : null}

      {view !== "para-mi" && ctx.isAdmin && pendingDiscounts > 0 ? (
        <Link href="/admin/cotizador" className="flex items-center justify-between gap-3 rounded-xl border-2 border-warning/40 bg-warning/5 px-5 py-4 text-[16px] font-semibold text-foreground hover:bg-warning/10">
          <span>{pendingDiscounts === 1 ? "Hay 1 pedido de descuento esperando tu aprobación" : `Hay ${pendingDiscounts} pedidos de descuento esperando tu aprobación`}</span>
          <span className="shrink-0 text-warning">Revisar →</span>
        </Link>
      ) : null}

      {view === "para-mi" ? null : (<>
      <form className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-end" action="/portal/cotizaciones">
        <label className="relative block flex-1">
          <span className="mb-1.5 block text-sm font-medium">Buscar</span>
          <Search className="pointer-events-none absolute bottom-3 left-3 h-5 w-5 text-muted-foreground" aria-hidden />
          <input
            name="q"
            defaultValue={q}
            placeholder="Número, cliente o producto"
            className="h-11 w-full rounded-md border border-input bg-card pl-10 pr-3 text-base shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
          />
        </label>
        {ctx.isAdmin || team ? (
          <label className="block sm:w-56">
            <span className="mb-1.5 block text-sm font-medium">Vendedor</span>
            <select name="vendedor" defaultValue={sellerId} className="h-11 w-full rounded-md border border-input bg-card px-3 text-base shadow-sm">
              <option value="">Todos</option>
              {sellers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {status ? <input type="hidden" name="estado" value={status} /> : null}
        {view ? <input type="hidden" name="vista" value={view} /> : null}
        <button type="submit" className="h-11 rounded-md bg-primary px-5 text-[15px] font-semibold text-primary-foreground hover:bg-primary/90">
          Buscar
        </button>
      </form>

      <nav aria-label="Filtrar por estado" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {STATUS_FILTERS.map((s) => (
          <Link
            key={s.value || "all"}
            href={hrefWith({ estado: s.value })}
            className={`shrink-0 rounded-full border px-4 py-2 text-[15px] font-medium ${status === s.value ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground hover:bg-secondary"}`}
          >
            {s.label}
          </Link>
        ))}
      </nav>

      {rows.length === 0 ? (
        <EmptyState
          icon={<FileText className="h-5 w-5" />}
          title={view === "recontactar" ? "No hay clientes para recontactar hoy" : q || status ? "No hay cotizaciones con ese filtro" : "Todavía no armaste cotizaciones"}
          description={view === "recontactar" ? "Aparecen las que tienen el próximo contacto para hoy o ya vencido." : q || status ? "Probá con otra palabra o «Todas»." : "Prendé el Cotizador arriba, elegí el cliente y agregá productos desde el catálogo."}
        />
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => (
            <li key={r.id} className={`rounded-xl border bg-card p-4 shadow-sm sm:p-5 ${contactDue(r.nextContactAt) && r.status !== "ACCEPTED" && r.status !== "NOT_ADVANCED" ? "border-2 border-warning/50" : "border-border"}`} data-testid="quote-row">
              <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link href={`/portal/cotizaciones/${r.id}`} className="text-lg font-bold text-primary hover:underline">
                      {r.number}
                    </Link>
                    <Badge tone={STATUS_TONE[r.status]} className="text-[13px]">{STATUS_LABEL[r.status]}</Badge>
                    {r.pendingDiscounts ? <Badge tone="warning" className="text-[13px]">Descuento pedido</Badge> : null}
                  </div>
                  <p className="mt-1 text-[16px] font-semibold">{r.clientName ?? "Sin cliente"}</p>
                  <p className="mt-0.5 text-sm text-muted-foreground">
                    {[
                      `Creada ${formatDateShort(r.createdAt)}`,
                      `${r.lines} ${r.lines === 1 ? "producto" : "productos"}`,
                      r.validUntil && r.status !== "DRAFT" ? `vence ${formatDateShort(r.validUntil)}` : null,
                      r.viewCount ? `vista ${r.viewCount} ${r.viewCount === 1 ? "vez" : "veces"}${r.lastViewedAt ? `, la última ${timeAgo(r.lastViewedAt)}` : ""}` : r.sentAt ? "todavía no la abrió" : null,
                      ctx.isAdmin || team ? `por ${r.sellerName}` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  {r.clientOwnerName ? <p className="mt-1 text-sm font-medium text-warning">Cotizado por {r.sellerName}, cliente de {r.clientOwnerName}</p> : null}
                  {r.creatorName ? <p className="mt-1 text-sm text-muted-foreground">La armó {r.creatorName} · la tiene {r.sellerName}</p> : null}
                  <ContactLine last={r.lastContactAt} next={r.nextContactAt} closed={r.status === "ACCEPTED" || r.status === "NOT_ADVANCED"} />
                </div>
                <div className="text-right">
                  <p className="text-xl font-bold tabular-nums">{formatUsd(r.totalUsd)}</p>
                  <p className="text-sm text-muted-foreground">+ IVA</p>
                </div>
              </div>
              {ctx.readOnly ? null : <QuoteRowActions id={r.id} status={r.status} mine={r.ownerId === ctx.user.id} canEdit={ctx.isAdmin || r.ownerId === ctx.user.id || ctx.supervisedIds.includes(r.ownerId)} />}
            </li>
          ))}
        </ul>
      )}
      </>)}
    </div>
  );
}

/** «Último contacto: hace 3 días» y, si toca, «Recontactar hoy» / «Recontactar: venció el…». */
function ContactLine({ last, next, closed }: { last: Date | null; next: Date | null; closed: boolean }) {
  const due = closed ? null : contactDue(next);
  if (!last && !next) return null;
  return (
    <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <span className="text-muted-foreground">{last ? `Último contacto: ${timeAgo(last)}` : "Sin contactos anotados"}</span>
      {next && !closed ? (
        <span className={due ? "rounded-full bg-warning/10 px-2.5 py-0.5 font-semibold text-warning" : "text-foreground"}>
          {due === "overdue" ? `Recontactar: venció el ${quoteDate(next)}` : due === "today" ? "Recontactar hoy" : `Próximo contacto: ${quoteDate(next)}`}
        </span>
      ) : null}
    </p>
  );
}
