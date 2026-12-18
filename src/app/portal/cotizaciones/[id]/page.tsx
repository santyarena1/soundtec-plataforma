import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatDate, formatUsd } from "@/lib/utils";
import { STATUS_LABEL, STATUS_TONE, contactDue, isEditable, quoteDate, timeAgo, type CotizadorStatusKey, type FollowUpChannel } from "@/lib/cotizador/core";
import { permissionsHave } from "@/lib/permissions";
import { getQuoterContext } from "@/server/cotizador/access";
import { canEditQuote, loadEvents, panelLines, quoteForViewer, repriceQuote, toPanelQuote, type PriceChange } from "@/server/cotizador/quotes";
import { loadFollowUps, loadInternalNotes, quoterStaff } from "@/server/cotizador/collab";
import { FollowUpSection, InternalNotesSection, TeamSection } from "./quote-collab";
import { ReadOnlyBanner } from "../read-only-banner";
import { clientQuoteDoc } from "@/server/cotizador/document";
import { userNames } from "@/server/cotizador/clients";
import { QuoteLines } from "./quote-lines";
import { QuoteDetailsForm } from "./quote-details";
import { QuoteSendBox } from "./quote-send";
import { PriceChangesBanner, QuoteSideActions } from "./quote-side-actions";

export const metadata = { title: "Cotización" };

export default async function QuotePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getQuoterContext();
  if (!ctx) redirect("/portal");
  let quote = await quoteForViewer(ctx, id).catch(() => null);
  if (!quote) notFound();
  const canEdit = canEditQuote(ctx, quote);
  const pending = quote.discountRequests.filter((r) => r.status === "PENDING");
  const editable = isEditable(quote.status as CotizadorStatusKey) && canEdit;

  // Borrador: los precios se mantienen al día solos. Mandada: quedan congelados y se avisa si cambiaron.
  let changes: PriceChange[] = [];
  if (quote.status === "DRAFT") {
    const applied = await repriceQuote(ctx, quote.id, { apply: true, silent: true });
    if (applied.length) quote = (await quoteForViewer(ctx, id))!;
  } else if (editable) {
    changes = await repriceQuote(ctx, quote.id, { apply: false });
  }

  const [panel, doc, events, followUps, notes, staff] = await Promise.all([
    toPanelQuote(quote, ctx.user.id),
    clientQuoteDoc(quote),
    loadEvents(quote.id),
    loadFollowUps(quote.id),
    loadInternalNotes(quote.id),
    quoterStaff(),
  ]);
  const names = await userNames([
    ...events.map((e) => e.actorId),
    quote.ownerId,
    quote.createdById,
    ...quote.discountRequests.flatMap((r) => [r.requestedById, r.decidedById, r.assigneeId]),
    ...followUps.map((f) => f.authorId),
    ...notes.map((n) => n.authorId),
    ...quote.reviews.flatMap((r) => [r.reviewerId, r.requestedById]),
  ]);
  const due = contactDue(quote.nextContactAt);
  const pendingTo = pending.length ? pending.map((r) => (r.assigneeId ? names.get(r.assigneeId) ?? "—" : "cualquier administrador")) : [];
  const lines = panelLines(quote);
  const itemName = new Map(quote.items.map((i) => [i.id, i.name]));
  const mine = quote.ownerId === ctx.user.id;
  // La gestiona por supervisar a quien la tiene («Jefe de ventas»): la reparte solo entre él y los suyos.
  const supervising = !ctx.isAdmin && !mine && ctx.supervisedIds.includes(quote.ownerId);

  return (
    <div className="space-y-6">
      <Link href="/portal/cotizaciones" className="inline-flex items-center gap-1 text-[15px] text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Mis cotizaciones
      </Link>
      {ctx.readOnly ? <ReadOnlyBanner name={ctx.user.name ?? "este usuario"} /> : null}

      <header className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 shadow-card sm:flex-row sm:items-start sm:justify-between sm:p-6">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-3xl font-bold tracking-tight text-primary">{quote.number}</h1>
            <Badge tone={STATUS_TONE[panel.status]} className="text-sm">{STATUS_LABEL[panel.status]}</Badge>
            {pending.length ? <Badge tone="warning" className="text-sm">Descuento pedido a {[...new Set(pendingTo)].join(", ")} · esperando</Badge> : null}
          </div>
          <p className="text-lg">
            {panel.client ? (
              <>
                Para <strong className="font-semibold">{panel.client.name}</strong>
                <span className="text-muted-foreground"> · {panel.client.conditions}</span>
              </>
            ) : (
              <span className="text-muted-foreground">Sin cliente: precios de lista</span>
            )}
          </p>
          {panel.client?.otherSeller && panel.client.ownerName ? (
            <p className="text-[15px] font-medium text-warning">
              Cotizado por {names.get(quote.ownerId) ?? "—"}, cliente de {panel.client.ownerName}
            </p>
          ) : null}
          <p className="text-[15px] text-muted-foreground">
            {[
              quote.createdById && quote.createdById !== quote.ownerId ? `Armada por ${names.get(quote.createdById) ?? "—"}, la tiene ${names.get(quote.ownerId) ?? "—"}` : `Armada por ${names.get(quote.ownerId) ?? "—"}`,
              quote.lastContactAt ? `último contacto ${timeAgo(quote.lastContactAt)}` : null,
              quote.sentAt ? `enviada ${formatDate(quote.sentAt)}` : "todavía no se mandó",
              quote.viewCount ? `el cliente la abrió ${quote.viewCount} ${quote.viewCount === 1 ? "vez" : "veces"} (la última ${quote.lastViewedAt ? timeAgo(quote.lastViewedAt) : "—"})` : quote.sentAt ? "el cliente todavía no la abrió" : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        <div className="shrink-0 text-left sm:text-right">
          <p className="text-sm text-muted-foreground">Total</p>
          <p className="text-3xl font-bold tabular-nums">{formatUsd(panel.totals.totalUsd)}</p>
          <p className="text-[15px] font-semibold text-muted-foreground">+ IVA</p>
        </div>
      </header>

      {changes.length ? (
        <PriceChangesBanner quoteId={quote.id} changes={changes} />
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="min-w-0 space-y-6">
          <QuoteLines
            quoteId={quote.id}
            lines={lines}
            totals={panel.totals}
            editable={editable}
            pendingItemIds={pending.map((r) => r.itemId)}
            requests={quote.discountRequests.map((r) => ({
              id: r.id,
              target: r.itemId ? itemName.get(r.itemId) ?? "una línea que se quitó" : "toda la cotización",
              comment: r.comment,
              status: r.status,
              percent: r.approvedPercent == null ? null : Number(r.approvedPercent),
              by: names.get(r.requestedById) ?? "—",
              decidedBy: r.decidedById ? names.get(r.decidedById) ?? "—" : null,
              note: r.decisionNote,
              at: r.createdAt.toISOString(),
              assignee: r.assigneeId ? names.get(r.assigneeId) ?? "—" : null,
            }))}
            approvers={staff.filter((u) => u.approver && u.id !== ctx.user.id).map((u) => ({ id: u.id, name: u.name }))}
          />
          <QuoteDetailsForm
            quoteId={quote.id}
            editable={editable}
            validUntil={quote.validUntil ? quote.validUntil.toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }) : ""}
            notes={quote.notes ?? ""}
            terms={quote.terms ?? ""}
          />
          <FollowUpSection
            quoteId={quote.id}
            canAdd={canEdit}
            due={quote.nextContactAt ? { label: due === "overdue" ? `Recontactar: venció el ${quoteDate(quote.nextContactAt)}` : due === "today" ? "Recontactar hoy" : `Próximo contacto: ${quoteDate(quote.nextContactAt)}`, tone: due ?? "future" } : null}
            items={followUps.map((f) => ({
              id: f.id,
              contactedAt: formatDate(f.contactedAt),
              channel: f.channel as FollowUpChannel,
              comment: f.comment,
              nextContactAt: f.nextContactAt ? quoteDate(f.nextContactAt) : null,
              author: names.get(f.authorId) ?? "—",
            }))}
          />
          <InternalNotesSection
            quoteId={quote.id}
            canAdd={!ctx.readOnly}
            notes={notes.map((n) => ({ id: n.id, body: n.body, author: names.get(n.authorId) ?? "—", at: formatDate(n.createdAt) }))}
          />
        </div>

        <aside className="space-y-6">
          <TeamSection
            quoteId={quote.id}
            ownerId={quote.ownerId}
            viewerId={ctx.user.id}
            ownerName={names.get(quote.ownerId) ?? "—"}
            creatorName={quote.createdById && quote.createdById !== quote.ownerId ? names.get(quote.createdById) ?? "—" : null}
            staff={staff.map((u) => ({ id: u.id, name: u.name }))}
            assignees={supervising ? staff.filter((u) => u.id === ctx.user.id || ctx.supervisedIds.includes(u.id)).map((u) => ({ id: u.id, name: u.name })) : undefined}
            canManage={canEdit}
            canAnswer={!ctx.readOnly}
            answersAny={ctx.isAdmin || supervising}
            reviews={quote.reviews.map((r) => ({
              id: r.id,
              reviewer: names.get(r.reviewerId) ?? "—",
              reviewerId: r.reviewerId,
              requestedBy: names.get(r.requestedById) ?? "—",
              comment: r.comment,
              status: r.status,
              response: r.response,
              at: formatDate(r.decidedAt ?? r.createdAt),
            }))}
          />
          {canEdit ? (
          <>
          <QuoteSendBox
            quoteId={quote.id}
            hasLines={lines.length > 0}
            clientEmail={quote.client?.email ?? ""}
            clientWhatsapp={quote.client?.whatsapp ?? ""}
            publicUrl={doc.publicUrl}
            pendingDiscount={pending.length > 0}
          />
          <QuoteSideActions
            quoteId={quote.id}
            status={panel.status}
            mine={mine}
            editable={editable}
            hasClient={Boolean(quote.client)}
            canGiveAccount={Boolean(quote.client && !quote.client.linkedClientId && permissionsHave(ctx.permissions, "clients.create"))}
            clientName={quote.client?.name ?? null}
          />
          </>
          ) : null}
          <section className="rounded-2xl border border-border bg-card p-5 shadow-card">
            <h2 className="text-base font-semibold">Historial</h2>
            <ol className="mt-3 space-y-3">
              {events.map((e) => (
                <li key={e.id} className="border-l-2 border-border pl-3">
                  <p className="text-[15px] leading-snug">{e.message}</p>
                  <p className="text-[13px] text-muted-foreground">
                    {formatDate(e.createdAt)}
                    {e.actorId && !e.message.startsWith(names.get(e.actorId) ?? "\u0000") ? ` · ${names.get(e.actorId) ?? ""}` : ""}
                  </p>
                </li>
              ))}
            </ol>
          </section>
        </aside>
      </div>
    </div>
  );
}
