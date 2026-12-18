import Link from "next/link";
import { BadgePercent, CalendarClock, UserRoundCheck, UserRoundSearch } from "lucide-react";
import { canApproveDiscounts, contactDue, quoteDate, timeAgo } from "@/lib/cotizador/core";
import type { QuoterContext } from "@/server/cotizador/access";
import { quoterInbox } from "@/server/cotizador/collab";
import { listDiscountRequests } from "@/server/cotizador/discounts";
import { userNames } from "@/server/cotizador/clients";
import { DiscountDecision } from "@/app/admin/cotizador/discount-decision";

function Block({ icon, title, count, children, testId }: { icon: React.ReactNode; title: string; count: number; children: React.ReactNode; testId: string }) {
  return (
    <section className="space-y-3 rounded-2xl border border-border bg-card p-5 shadow-card" data-testid={testId}>
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        {icon} {title}
        <span className={`ml-1 rounded-full px-2.5 py-0.5 text-sm ${count ? "bg-warning/10 text-warning" : "bg-secondary text-muted-foreground"}`}>{count}</span>
      </h2>
      {children}
    </section>
  );
}

const ROW = "flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border px-4 py-3";
const OPEN = "inline-flex h-11 items-center rounded-lg bg-primary px-4 text-[15px] font-semibold text-primary-foreground hover:bg-primary/90";

/**
 * «Para mí»: todo lo que espera al usuario en un solo lugar — revisiones que
 * le pidieron, descuentos para aprobar, cotizaciones que le asignaron y
 * clientes para recontactar hoy.
 */
export async function ForMeInbox({ ctx, pedido }: { ctx: QuoterContext; pedido: string | null }) {
  const approver = canApproveDiscounts(ctx.user, ctx.permissions);
  const [inbox, discounts] = await Promise.all([
    quoterInbox(ctx),
    approver ? listDiscountRequests({ status: "PENDING", forUserId: ctx.user.id, includeUnassigned: ctx.isAdmin, supervisedIds: ctx.supervisedIds }) : Promise.resolve([]),
  ]);
  const names = await userNames([...inbox.reviews.map((r) => r.requestedById), ...inbox.assigned.map((a) => a.createdById)]);
  const empty = !inbox.reviews.length && !discounts.length && !inbox.assigned.length && !inbox.due.length;

  return (
    <div className="space-y-5" data-testid="for-me">
      {empty ? <p className="rounded-xl border border-border bg-card px-5 py-6 text-[16px] text-muted-foreground">No tenés nada pendiente. Acá aparecen las revisiones que te pidan, los descuentos para aprobar, las cotizaciones que te asignen y los clientes para recontactar.</p> : null}

      <Block icon={<CalendarClock className="h-5 w-5 text-primary" aria-hidden />} title="Para recontactar hoy" count={inbox.due.length} testId="for-me-due">
        {inbox.due.length ? (
          <ul className="space-y-2">
            {inbox.due.map((q) => (
              <li key={q.id} className={ROW}>
                <div>
                  <p className="text-[16px] font-semibold">{q.number} · {q.client?.name ?? "Sin cliente"}</p>
                  <p className="text-sm font-medium text-warning">
                    {contactDue(q.nextContactAt) === "overdue" && q.nextContactAt ? `Venció el ${quoteDate(q.nextContactAt)}` : "Hoy"}
                    <span className="font-normal text-muted-foreground">{q.lastContactAt ? ` · último contacto ${timeAgo(q.lastContactAt)}` : ""}</span>
                  </p>
                </div>
                <Link href={`/portal/cotizaciones/${q.id}`} className={OPEN}>Abrir</Link>
              </li>
            ))}
          </ul>
        ) : <p className="text-[15px] text-muted-foreground">Nadie para llamar hoy.</p>}
      </Block>

      <Block icon={<UserRoundSearch className="h-5 w-5 text-primary" aria-hidden />} title="Revisiones que te pidieron" count={inbox.reviews.length} testId="for-me-reviews">
        {inbox.reviews.length ? (
          <ul className="space-y-2">
            {inbox.reviews.map((r) => (
              <li key={r.id} className={ROW}>
                <div className="min-w-0">
                  <p className="text-[16px] font-semibold">{r.quote.number} · {r.quote.client?.name ?? "Sin cliente"}</p>
                  <p className="text-[15px]"><span className="text-muted-foreground">{names.get(r.requestedById) ?? "—"}:</span> «{r.comment}»</p>
                </div>
                <Link href={`/portal/cotizaciones/${r.quote.id}`} className={OPEN}>Revisar</Link>
              </li>
            ))}
          </ul>
        ) : <p className="text-[15px] text-muted-foreground">Sin revisiones pendientes.</p>}
      </Block>

      {approver ? (
        <Block icon={<BadgePercent className="h-5 w-5 text-primary" aria-hidden />} title="Descuentos para aprobar" count={discounts.length} testId="for-me-discounts">
          {discounts.length ? (
            <div className="space-y-3">
              {discounts.map((r) => (
                <DiscountDecision key={r.id} request={{ ...r, createdAt: r.createdAt.toISOString() }} highlighted={r.id === pedido} />
              ))}
            </div>
          ) : <p className="text-[15px] text-muted-foreground">No hay pedidos de descuento para vos.</p>}
        </Block>
      ) : null}

      <Block icon={<UserRoundCheck className="h-5 w-5 text-primary" aria-hidden />} title="Te las asignaron" count={inbox.assigned.length} testId="for-me-assigned">
        {inbox.assigned.length ? (
          <ul className="space-y-2">
            {inbox.assigned.map((q) => (
              <li key={q.id} className={ROW}>
                <div>
                  <p className="text-[16px] font-semibold">{q.number} · {q.client?.name ?? "Sin cliente"}</p>
                  <p className="text-sm text-muted-foreground">La armó {q.createdById ? names.get(q.createdById) ?? "—" : "—"} · {timeAgo(q.updatedAt)}</p>
                </div>
                <Link href={`/portal/cotizaciones/${q.id}`} className={OPEN}>Abrir</Link>
              </li>
            ))}
          </ul>
        ) : <p className="text-[15px] text-muted-foreground">Ninguna asignada por otra persona.</p>}
      </Block>
    </div>
  );
}
