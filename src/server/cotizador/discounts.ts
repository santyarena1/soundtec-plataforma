/**
 * Pedidos de descuento: el vendedor no pone descuentos; los pide (por línea o
 * para toda la cotización) con un comentario, a una persona puntual (un admin
 * o alguien con «Aprobar descuentos del Cotizador») o «a cualquier
 * administrador». Le llega solo a ese destinatario (mail y «Para mí»); los
 * admins igual ven todos los pendientes. Al aprobarse se aplica a esa
 * cotización y queda quién lo aprobó.
 */
import { prisma } from "@/lib/prisma";
import { appUrl } from "@/lib/app-url";
import { approvedPercentFrom, canApproveDiscounts, canDecideDiscountRequest, formatUsdPlain, lineUnitFinal, round2 } from "@/lib/cotizador/core";
import type { Prisma } from "@prisma/client";
import { renderTransactional } from "@/lib/mail/transactional/template";
import { sendTransactional } from "@/server/mail/transactional";
import type { DiscountDecisionInput } from "@/lib/cotizador/schemas";
import { QuoterError, type QuoterContext } from "./access";
import { addEvent, quoteForEditor, totalsOf } from "./quotes";
import { userNames } from "./clients";
import { quoterStaff } from "./collab";

const pct = (n: number) => `${Number(n.toFixed(3)).toLocaleString("es-AR")} %`;

/** Mails de los administradores activos (SUPER_ADMIN y ADMIN). */
async function adminEmails(): Promise<string[]> {
  const rows = await prisma.user.findMany({ where: { isActive: true, role: { in: ["SUPER_ADMIN", "ADMIN"] } }, select: { email: true } });
  return [...new Set(rows.map((r) => r.email.trim().toLowerCase()).filter((e) => e && !e.endsWith(".test")))];
}

export async function requestDiscount(ctx: QuoterContext, input: { quoteId: string; itemId: string | null; comment: string; assigneeId?: string | null }): Promise<void> {
  const quote = await quoteForEditor(ctx, input.quoteId);
  const assignee = input.assigneeId ? (await quoterStaff()).find((s) => s.id === input.assigneeId && s.approver) ?? null : null;
  if (input.assigneeId && !assignee) throw new QuoterError("Esa persona no puede aprobar descuentos. Elegí otra o «A cualquier administrador».");
  if (quote.status === "ACCEPTED") throw new QuoterError("La cotización ya está aceptada.");
  const item = input.itemId ? quote.items.find((i) => i.id === input.itemId) : null;
  if (input.itemId && !item) throw new QuoterError("Esa línea ya no está en la cotización.");
  if (!quote.items.length) throw new QuoterError("Agregá productos antes de pedir un descuento.");
  const already = quote.discountRequests.find((r) => r.status === "PENDING" && r.itemId === (input.itemId ?? null));
  if (already) throw new QuoterError("Ya hay un pedido de descuento esperando aprobación para eso.");
  const request = await prisma.cotizadorDiscountRequest.create({
    data: { quoteId: quote.id, itemId: input.itemId, comment: input.comment, requestedById: ctx.user.id, assigneeId: assignee?.id ?? null },
  });
  const what = item ? `para ${item.name}` : "para toda la cotización";
  await addEvent(quote.id, "discount_requested", `Pidió descuento ${what} a ${assignee ? assignee.name : "cualquier administrador"}: «${input.comment}»`, ctx.user.id, { requestId: request.id, assigneeId: assignee?.id ?? null });
  // El mail no frena el pedido: si no sale, queda el aviso en el panel.
  void notifyAdmins({ to: assignee ? [assignee.email] : null, requestId: request.id, quoteNumber: quote.number, clientName: quote.client?.name ?? "sin cliente", seller: ctx.user.name ?? "Un vendedor", what, comment: input.comment, totalUsd: totalsOf(quote).totalUsd }).catch((error) =>
    console.error("[cotizador] no se pudo avisar del pedido de descuento", error)
  );
}

async function notifyAdmins(input: { to: string[] | null; requestId: string; quoteNumber: string; clientName: string; seller: string; what: string; comment: string; totalUsd: number }) {
  const to = (input.to ?? (await adminEmails())).filter((e) => e && !e.endsWith(".test"));
  if (!to.length) return;
  const portalUrl = appUrl();
  const mail = renderTransactional(
    {
      subject: `Pedido de descuento · ${input.quoteNumber} · ${input.clientName}`,
      kicker: "Cotizador · aviso interno",
      title: `${input.seller} pide un descuento`,
      paragraphs: [`Es ${input.what} en la cotización ${input.quoteNumber}. Mientras no lo apruebes, el vendedor la puede mandar sin el descuento o esperar.`],
      details: [
        { label: "Cotización", value: input.quoteNumber },
        { label: "Cliente", value: input.clientName },
        { label: "Vendedor", value: input.seller },
        { label: "Qué pide", value: input.what },
        { label: "Comentario", value: input.comment },
        { label: "Total actual", value: `${formatUsdPlain(input.totalUsd)} + IVA` },
      ],
      button: { label: "Aprobar o rechazar", url: `${portalUrl}/portal/cotizaciones?vista=para-mi&pedido=${input.requestId}` },
      internal: true,
    },
    portalUrl
  );
  await sendTransactional({ kind: "cotizador_discount_request", to, ...mail });
}

/**
 * Pedidos de descuento (pendientes primero). Sin `forUserId`: todos (pantalla
 * del admin). Con `forUserId`: los que le pidieron a esa persona y, si es
 * admin, también los «a cualquier administrador»; con `supervisedIds`, los
 * «a cualquier administrador» que pidieron los usuarios que supervisa.
 */
export async function listDiscountRequests(options: { status?: "PENDING" | "DONE"; forUserId?: string; includeUnassigned?: boolean; supervisedIds?: string[] } = {}) {
  const fromTeam: Prisma.CotizadorDiscountRequestWhereInput[] = options.supervisedIds?.length ? [{ assigneeId: null, requestedById: { in: options.supervisedIds } }] : [];
  const who: Prisma.CotizadorDiscountRequestWhereInput = options.forUserId
    ? options.includeUnassigned
      ? { OR: [{ assigneeId: options.forUserId }, { assigneeId: null }] }
      : { OR: [{ assigneeId: options.forUserId }, ...fromTeam] }
    : {};
  const rows = await prisma.cotizadorDiscountRequest.findMany({
    where: { ...who, ...(options.status === "DONE" ? { status: { in: ["APPROVED", "REJECTED"] } } : { status: "PENDING" }) },
    orderBy: { createdAt: options.status === "DONE" ? "desc" : "asc" },
    take: options.status === "DONE" ? 60 : 200,
    include: { quote: { include: { client: { select: { name: true, linkedClientId: true } }, items: true } } },
  });
  const names = await userNames(rows.flatMap((r) => [r.requestedById, r.decidedById, r.quote.ownerId, r.assigneeId]));
  return rows.map((r) => {
    const item = r.itemId ? r.quote.items.find((i) => i.id === r.itemId) ?? null : null;
    const totals = totalsOf(r.quote);
    const base = item ? lineUnitFinal({ quantity: item.quantity, unitPriceUsd: Number(item.unitPriceUsd), approvedDiscountPercent: null }) : totals.subtotalUsd;
    return {
      id: r.id,
      status: r.status,
      createdAt: r.createdAt,
      comment: r.comment,
      quoteId: r.quoteId,
      quoteNumber: r.quote.number,
      clientName: r.quote.client?.name ?? "Sin cliente",
      sellerName: names.get(r.requestedById) ?? "—",
      assigneeName: r.assigneeId ? names.get(r.assigneeId) ?? "—" : null,
      decidedBy: r.decidedById ? names.get(r.decidedById) ?? "—" : null,
      decidedAt: r.decidedAt,
      decisionNote: r.decisionNote,
      approvedPercent: r.approvedPercent == null ? null : Number(r.approvedPercent),
      target: item ? { kind: "line" as const, name: item.name, code: item.code, quantity: item.quantity, listPriceUsd: Number(item.listPriceUsd), unitPriceUsd: Number(item.unitPriceUsd) } : { kind: "quote" as const, lines: r.quote.items.length },
      /** Precio sobre el que se aplica: el unitario de la línea o el subtotal de la cotización. */
      basePriceUsd: round2(base),
      totalUsd: totals.totalUsd,
    };
  });
}

export async function pendingDiscountCount(): Promise<number> {
  return prisma.cotizadorDiscountRequest.count({ where: { status: "PENDING" } }).catch(() => 0);
}

/**
 * ¿Puede resolver este pedido? Un admin cualquiera; si no, con el permiso: la
 * persona a quien se lo pidieron, o quien supervisa al que lo pidió «a
 * cualquier administrador».
 */
export function canDecideDiscount(ctx: QuoterContext, request: { assigneeId: string | null; requestedById: string }): boolean {
  if (ctx.readOnly) return false;
  return canDecideDiscountRequest({ id: ctx.user.id, isAdmin: ctx.isAdmin, supervisedIds: ctx.supervisedIds, approver: canApproveDiscounts(ctx.user, ctx.permissions) }, request);
}

export async function decideDiscount(ctx: QuoterContext, input: DiscountDecisionInput): Promise<{ quoteId: string }> {
  const request = await prisma.cotizadorDiscountRequest.findUnique({ where: { id: input.requestId }, include: { quote: { include: { items: true } } } });
  if (!request) throw new QuoterError("Ese pedido ya no existe.");
  if (!canDecideDiscount(ctx, request)) throw new QuoterError("Este pedido de descuento se lo hicieron a otra persona.");
  if (request.status !== "PENDING") throw new QuoterError("Ese pedido ya se resolvió.");
  const item = request.itemId ? request.quote.items.find((i) => i.id === request.itemId) ?? null : null;
  if (request.itemId && !item) throw new QuoterError("La línea ya no está en la cotización.");
  const now = new Date();
  const what = item ? item.name : "toda la cotización";

  if (input.decision === "reject") {
    await prisma.cotizadorDiscountRequest.update({ where: { id: request.id }, data: { status: "REJECTED", decidedById: ctx.user.id, decidedAt: now, decisionNote: input.note } });
    await addEvent(request.quoteId, "discount_rejected", `${ctx.user.name ?? "Un admin"} rechazó el descuento para ${what}${input.note ? `: «${input.note}»` : ""}`, ctx.user.id, { requestId: request.id });
    return { quoteId: request.quoteId };
  }

  const basePrice = item ? Number(item.unitPriceUsd) : totalsOf({ items: request.quote.items, discountPercent: null }).subtotalUsd;
  const percent = approvedPercentFrom(input.mode === "percent" ? { mode: "percent", percent: input.percent } : { mode: "price", price: input.price, basePrice });
  if (percent == null) throw new QuoterError(input.mode === "price" ? `El precio tiene que ser menor a ${formatUsdPlain(basePrice)}.` : "El porcentaje tiene que estar entre 0 y 100.");

  await prisma.$transaction(async (tx) => {
    await tx.cotizadorDiscountRequest.update({ where: { id: request.id }, data: { status: "APPROVED", approvedPercent: percent, decidedById: ctx.user.id, decidedAt: now, decisionNote: input.note } });
    if (item) await tx.cotizadorItem.update({ where: { id: item.id }, data: { approvedDiscountPercent: percent } });
    else await tx.cotizadorQuote.update({ where: { id: request.quoteId }, data: { discountPercent: percent } });
    await addEvent(
      request.quoteId,
      "discount_approved",
      `${ctx.user.name ?? "Un admin"} aprobó ${pct(percent)} de descuento para ${what}${input.note ? `: «${input.note}»` : ""}`,
      ctx.user.id,
      { requestId: request.id, percent },
      tx
    );
  });
  return { quoteId: request.quoteId };
}
