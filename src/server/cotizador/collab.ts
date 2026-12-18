/**
 * Trabajo en equipo sobre una cotización: seguimiento con el cliente
 * (recontactos), notas internas, asignarla a otro usuario y pedir revisión.
 * Todo queda en el historial y los avisos van por mail y a «Para mí».
 */
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { appUrl } from "@/lib/app-url";
import { isPanelRole, parsePermissions, resolveEffectivePermissions, type BaseRole } from "@/lib/permissions";
import { canApproveDiscounts, dateInputToDate, endOfTodayBuenosAires, FOLLOW_UP_CHANNELS, quoteDate, quoterAllowed, type FollowUpChannel } from "@/lib/cotizador/core";
import { renderTransactional } from "@/lib/mail/transactional/template";
import { sendTransactional } from "@/server/mail/transactional";
import type { MailKind } from "@/lib/mail/transactional/kinds";
import { QuoterError, type QuoterContext } from "./access";
import { addEvent, quoteForEditor, quoteForViewer } from "./quotes";

// ─── Usuarios de SOUNDTEC para elegir ───────────────────────────────────────

export interface StaffOption {
  id: string;
  name: string;
  email: string;
  /** Puede aprobar descuentos del Cotizador. */
  approver: boolean;
}

/** Equipo activo que usa el Cotizador (para «Asignar a…», «Pedir revisión» y «Pedir descuento a…»). */
export async function quoterStaff(): Promise<StaffOption[]> {
  const users = await prisma.user.findMany({
    where: { isActive: true, role: { in: ["SUPER_ADMIN", "ADMIN", "STAFF"] } },
    select: { id: true, name: true, email: true, role: true, customRole: { select: { permissionsJson: true, isActive: true } } },
    orderBy: { name: "asc" },
  });
  return users
    .filter((u) => isPanelRole(u.role))
    .map((u) => {
      const custom = u.customRole?.isActive ? parsePermissions(u.customRole.permissionsJson) : null;
      const permissions = resolveEffectivePermissions({ baseRole: u.role as BaseRole, customPermissions: custom });
      return { user: u, permissions };
    })
    .filter(({ user, permissions }) => quoterAllowed(user, permissions))
    .map(({ user, permissions }) => ({ id: user.id, name: user.name, email: user.email, approver: canApproveDiscounts(user, permissions) }));
}

async function staffById(id: string): Promise<StaffOption> {
  const staff = (await quoterStaff()).find((s) => s.id === id);
  if (!staff) throw new QuoterError("Ese usuario no está activo o no usa el Cotizador.");
  return staff;
}

async function mailTo(kind: MailKind, email: string, content: Parameters<typeof renderTransactional>[0]): Promise<void> {
  if (!email || email.endsWith(".test")) return;
  const mail = renderTransactional({ ...content, internal: true }, appUrl());
  await sendTransactional({ kind, to: [email], ...mail }).catch((error) => console.error("[cotizador] no se pudo mandar el aviso", error));
}

const quoteUrl = (id: string) => `${appUrl()}/portal/cotizaciones/${id}`;

// ─── Seguimiento ────────────────────────────────────────────────────────────

export async function addFollowUp(ctx: QuoterContext, input: { quoteId: string; contactedAt: string | null; channel: FollowUpChannel; comment: string; nextContactAt: string | null }): Promise<void> {
  const quote = await quoteForEditor(ctx, input.quoteId);
  const now = new Date();
  const contactedAt = input.contactedAt ? dateInputToDate(input.contactedAt, "start") ?? now : now;
  if (contactedAt.getTime() > now.getTime() + 60_000 && input.contactedAt !== now.toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" })) {
    throw new QuoterError("La fecha del contacto no puede ser futura: para eso está «Próximo contacto».");
  }
  const next = dateInputToDate(input.nextContactAt, "start");
  await prisma.$transaction(async (tx) => {
    await tx.cotizadorFollowUp.create({ data: { quoteId: quote.id, contactedAt, channel: input.channel, comment: input.comment, nextContactAt: next, authorId: ctx.user.id } });
    const latest = quote.lastContactAt && quote.lastContactAt > contactedAt ? quote.lastContactAt : contactedAt;
    await tx.cotizadorQuote.update({ where: { id: quote.id }, data: { lastContactAt: latest, nextContactAt: next } });
    await addEvent(quote.id, "follow_up", `Contacto con el cliente (${FOLLOW_UP_CHANNELS[input.channel]}): «${input.comment}»${next ? ` · próximo contacto ${quoteDate(next)}` : ""}`, ctx.user.id, undefined, tx);
  });
}

export async function loadFollowUps(quoteId: string) {
  return prisma.cotizadorFollowUp.findMany({ where: { quoteId }, orderBy: [{ contactedAt: "desc" }, { createdAt: "desc" }], take: 100 });
}

// ─── Notas internas ─────────────────────────────────────────────────────────

/** Cualquiera que ve la cotización (y no está en «Ver como») puede dejar una nota. */
export async function addInternalNote(ctx: QuoterContext, input: { quoteId: string; body: string }): Promise<void> {
  if (ctx.readOnly) throw new QuoterError("Estás viendo como otro usuario: solo lectura.");
  const quote = await quoteForViewer(ctx, input.quoteId);
  await prisma.cotizadorNote.create({ data: { quoteId: quote.id, body: input.body, authorId: ctx.user.id } });
}

export async function loadInternalNotes(quoteId: string) {
  return prisma.cotizadorNote.findMany({ where: { quoteId }, orderBy: { createdAt: "desc" }, take: 100 });
}

// ─── Asignar ────────────────────────────────────────────────────────────────

export async function assignQuote(ctx: QuoterContext, input: { quoteId: string; userId: string; comment: string | null }): Promise<void> {
  const quote = await quoteForEditor(ctx, input.quoteId);
  if (input.userId === quote.ownerId) throw new QuoterError("Ya la tiene ese usuario.");
  // Quien la gestiona por supervisar al que la tiene la reparte solo entre él y los suyos.
  if (!ctx.isAdmin && quote.ownerId !== ctx.user.id && input.userId !== ctx.user.id && !ctx.supervisedIds.includes(input.userId)) {
    throw new QuoterError("Solo la podés pasar a vos o a alguien de tu equipo.");
  }
  const target = await staffById(input.userId);
  const previous = await prisma.user.findUnique({ where: { id: quote.ownerId }, select: { name: true } });
  await prisma.cotizadorQuote.update({ where: { id: quote.id }, data: { ownerId: target.id, createdById: quote.createdById ?? quote.ownerId } });
  await addEvent(
    quote.id,
    "assigned",
    `${ctx.user.name ?? "Alguien"} se la asignó a ${target.name} (la tenía ${previous?.name ?? "otro usuario"})${input.comment ? `: «${input.comment}»` : ""}`,
    ctx.user.id,
    { from: quote.ownerId, to: target.id } as Prisma.InputJsonValue
  );
  await mailTo("cotizador_assigned", target.email, {
    subject: `Te asignaron la cotización ${quote.number}`,
    kicker: "Cotizador · aviso interno",
    title: `${ctx.user.name ?? "Alguien"} te asignó la ${quote.number}`,
    paragraphs: [`Desde ahora la tenés vos: aparece en tus «Mis cotizaciones» y en «Para mí».${input.comment ? ` Comentario: «${input.comment}».` : ""}`],
    details: [
      { label: "Cotización", value: quote.number },
      { label: "Cliente", value: quote.client?.name ?? "Sin cliente" },
    ],
    button: { label: "Abrir la cotización", url: quoteUrl(quote.id) },
  });
}

// ─── Revisión ───────────────────────────────────────────────────────────────

export async function requestReview(ctx: QuoterContext, input: { quoteId: string; reviewerId: string; comment: string }): Promise<void> {
  const quote = await quoteForEditor(ctx, input.quoteId);
  if (input.reviewerId === ctx.user.id) throw new QuoterError("Elegí a otra persona para que la revise.");
  const reviewer = await staffById(input.reviewerId);
  if (quote.reviews.some((r) => r.status === "PENDING" && r.reviewerId === reviewer.id)) throw new QuoterError(`${reviewer.name} ya tiene una revisión pendiente de esta cotización.`);
  const review = await prisma.cotizadorReview.create({ data: { quoteId: quote.id, requestedById: ctx.user.id, reviewerId: reviewer.id, comment: input.comment } });
  await addEvent(quote.id, "review_requested", `${ctx.user.name ?? "Alguien"} le pidió revisión a ${reviewer.name}: «${input.comment}»`, ctx.user.id, { reviewId: review.id });
  await mailTo("cotizador_review_request", reviewer.email, {
    subject: `Revisión pedida · ${quote.number} · ${quote.client?.name ?? "sin cliente"}`,
    kicker: "Cotizador · aviso interno",
    title: `${ctx.user.name ?? "Alguien"} te pide que revises la ${quote.number}`,
    paragraphs: [`«${input.comment}»`, "Abrila, mirala y respondé con «Revisada» o «Devolver con observaciones»."],
    details: [
      { label: "Cotización", value: quote.number },
      { label: "Cliente", value: quote.client?.name ?? "Sin cliente" },
    ],
    button: { label: "Revisar la cotización", url: quoteUrl(quote.id) },
  });
}

export async function answerReview(ctx: QuoterContext, input: { reviewId: string; decision: "REVIEWED" | "RETURNED"; response: string | null }): Promise<string> {
  if (ctx.readOnly) throw new QuoterError("Estás viendo como otro usuario: solo lectura.");
  const review = await prisma.cotizadorReview.findUnique({ where: { id: input.reviewId }, include: { quote: { select: { id: true, number: true, ownerId: true } } } });
  if (!review) throw new QuoterError("Ese pedido de revisión ya no existe.");
  const supervisor = ctx.supervisedIds.includes(review.quote.ownerId);
  if (review.reviewerId !== ctx.user.id && !ctx.isAdmin && !supervisor) throw new QuoterError("Esta revisión se la pidieron a otra persona.");
  if (review.status !== "PENDING") throw new QuoterError("Esa revisión ya se respondió.");
  await prisma.cotizadorReview.update({ where: { id: review.id }, data: { status: input.decision, response: input.response, decidedAt: new Date() } });
  const verb = input.decision === "REVIEWED" ? "la marcó como revisada" : "la devolvió con observaciones";
  await addEvent(review.quoteId, "review_answered", `${ctx.user.name ?? "Alguien"} ${verb}${input.response ? `: «${input.response}»` : ""}`, ctx.user.id, { reviewId: review.id, decision: input.decision });
  const requester = await prisma.user.findUnique({ where: { id: review.requestedById }, select: { email: true } });
  if (requester) {
    await mailTo("cotizador_review_request", requester.email, {
      subject: `${review.quote.number}: ${input.decision === "REVIEWED" ? "revisada" : "devuelta con observaciones"}`,
      kicker: "Cotizador · aviso interno",
      title: `${ctx.user.name ?? "Alguien"} ${verb} la ${review.quote.number}`,
      paragraphs: [input.response ? `«${input.response}»` : "Sin comentarios."],
      button: { label: "Abrir la cotización", url: quoteUrl(review.quote.id) },
    });
  }
  return review.quoteId;
}

// ─── «Para mí» ──────────────────────────────────────────────────────────────

/**
 * Pedidos de descuento pendientes que le tocan: los que le pidieron a él; un
 * admin, también los «a cualquier administrador»; quien supervisa, también
 * los «a cualquier administrador» de los suyos.
 */
export function pendingDiscountsWhere(ctx: QuoterContext): Prisma.CotizadorDiscountRequestWhereInput {
  if (ctx.isAdmin) return { status: "PENDING", OR: [{ assigneeId: null }, { assigneeId: ctx.user.id }] };
  if (ctx.supervisedIds.length) return { status: "PENDING", OR: [{ assigneeId: ctx.user.id }, { assigneeId: null, requestedById: { in: ctx.supervisedIds } }] };
  return { status: "PENDING", assigneeId: ctx.user.id };
}

/** Lo pendiente del usuario: revisiones que le pidieron, descuentos para aprobar, asignadas a él y recontactos de hoy. */
export async function quoterInbox(ctx: QuoterContext) {
  const dueBefore = endOfTodayBuenosAires();
  const discountWhere = pendingDiscountsWhere(ctx);
  const [reviews, discounts, assigned, due] = await Promise.all([
    prisma.cotizadorReview.findMany({ where: { reviewerId: ctx.user.id, status: "PENDING" }, orderBy: { createdAt: "asc" }, include: { quote: { select: { id: true, number: true, client: { select: { name: true } } } } } }),
    prisma.cotizadorDiscountRequest.count({ where: discountWhere }),
    prisma.cotizadorQuote.findMany({
      where: { ownerId: ctx.user.id, createdById: { not: ctx.user.id }, status: { notIn: ["ACCEPTED", "NOT_ADVANCED"] } },
      orderBy: { updatedAt: "desc" },
      take: 30,
      select: { id: true, number: true, createdById: true, client: { select: { name: true } }, updatedAt: true },
    }),
    prisma.cotizadorQuote.findMany({
      where: { ownerId: ctx.user.id, nextContactAt: { lte: dueBefore }, status: { notIn: ["ACCEPTED", "NOT_ADVANCED"] } },
      orderBy: { nextContactAt: "asc" },
      take: 50,
      select: { id: true, number: true, nextContactAt: true, lastContactAt: true, client: { select: { name: true } } },
    }),
  ]);
  return { reviews, discounts, assigned, due };
}

/** Número para el menú: revisiones + descuentos para aprobar + recontactos de hoy o vencidos. */
export async function quoterInboxCount(ctx: QuoterContext): Promise<number> {
  const discountWhere = pendingDiscountsWhere(ctx);
  const [reviews, discounts, due] = await Promise.all([
    prisma.cotizadorReview.count({ where: { reviewerId: ctx.user.id, status: "PENDING" } }),
    canApproveDiscounts(ctx.user, ctx.permissions) ? prisma.cotizadorDiscountRequest.count({ where: discountWhere }) : Promise.resolve(0),
    prisma.cotizadorQuote.count({ where: { ownerId: ctx.user.id, nextContactAt: { lte: endOfTodayBuenosAires() }, status: { notIn: ["ACCEPTED", "NOT_ADVANCED"] } } }),
  ]);
  return reviews + discounts + due;
}
