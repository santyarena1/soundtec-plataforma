/**
 * Cotizaciones del Cotizador: una sola abierta por usuario (CotizadorState),
 * se guarda sola en cada cambio y los precios los calcula siempre el servidor.
 * Al mandarla, los precios quedan congelados; «Actualizar precios» los vuelve
 * a calcular y avisa qué cambió.
 */
import { randomBytes } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { productTitle, tangoCode } from "@/lib/product-display";
import { productCoverImageInclude } from "@/lib/product-cover-image";
import {
  canAccessQuote,
  canManageQuote,
  effectiveStatus,
  isEditable,
  lineSubtotal,
  lineUnitFinal,
  quoteTotals,
  round2,
  validUntilFrom,
  endOfTodayBuenosAires,
  moveInOrder,
  type CotizadorStatusKey,
  type EffectiveStatus,
  type ManualStatus,
  type QuoteTotals,
} from "@/lib/cotizador/core";
import { QuoterError, type QuoterContext } from "./access";
import { ensureLinkedClient, userNames } from "./clients";
import { clientConditionWords, quoterPrices } from "./pricing";
import { allocateCotrNumber, getCotizadorSettings } from "./settings";

// ─── Historial ───────────────────────────────────────────────────────────────

export type EventKind =
  | "created"
  | "client"
  | "other_seller"
  | "item_added"
  | "item_removed"
  | "edited"
  | "repriced"
  | "sent"
  | "viewed"
  | "status"
  | "duplicated"
  | "reopened"
  | "edited_after_sent"
  | "follow_up"
  | "assigned"
  | "review_requested"
  | "review_answered"
  | "discount_requested"
  | "discount_approved"
  | "discount_rejected"
  | "account";

export async function addEvent(quoteId: string, kind: EventKind, message: string, actorId: string | null, meta?: Prisma.InputJsonValue, tx: Prisma.TransactionClient = prisma) {
  await tx.cotizadorEvent.create({ data: { quoteId, kind, message: message.slice(0, 500), actorId, meta } });
}

// ─── Estado del usuario ─────────────────────────────────────────────────────

export async function getQuoterState(userId: string) {
  return (await prisma.cotizadorState.findUnique({ where: { userId } })) ?? { userId, isOn: false, quoteId: null, collapsed: false, updatedAt: new Date() };
}

export async function saveQuoterState(userId: string, data: { isOn?: boolean; quoteId?: string | null; collapsed?: boolean }) {
  return prisma.cotizadorState.upsert({ where: { userId }, update: data, create: { userId, isOn: data.isOn ?? false, quoteId: data.quoteId ?? null, collapsed: data.collapsed ?? false } });
}

// ─── Lectura ─────────────────────────────────────────────────────────────────

const quoteInclude = {
  client: true,
  items: { orderBy: [{ position: "asc" }, { createdAt: "asc" }] },
  discountRequests: { orderBy: { createdAt: "desc" } },
  reviews: { orderBy: { createdAt: "desc" } },
} satisfies Prisma.CotizadorQuoteInclude;

export type LoadedQuote = Prisma.CotizadorQuoteGetPayload<{ include: typeof quoteInclude }>;

export async function loadQuote(id: string): Promise<LoadedQuote | null> {
  return prisma.cotizadorQuote.findUnique({ where: { id }, include: quoteInclude });
}

/** Quienes participan sin tenerla: revisores y a quien se le pidió un descuento. */
export function quoteParticipants(quote: Pick<LoadedQuote, "reviews" | "discountRequests">): string[] {
  return [...quote.reviews.map((r) => r.reviewerId), ...quote.discountRequests.map((r) => r.assigneeId).filter((x): x is string => Boolean(x))];
}

/** La cotización, si el usuario puede verla (quien la tiene, quien la armó, un participante, quien la supervisa o un admin). */
export async function quoteForViewer(ctx: QuoterContext, id: string): Promise<LoadedQuote> {
  const quote = await loadQuote(id);
  if (!quote || !canAccessQuote({ id: ctx.user.id, isAdmin: ctx.isAdmin || ctx.viewAll, supervisedIds: ctx.supervisedIds }, quote, quoteParticipants(quote))) throw new QuoterError("No encontramos esa cotización.");
  return quote;
}

/** ¿Puede cambiarla? Quien la tiene ahora, quien supervisa a quien la tiene o un admin (nunca en «Ver como»). */
export function canEditQuote(ctx: QuoterContext, quote: Pick<LoadedQuote, "ownerId">): boolean {
  return !ctx.readOnly && canManageQuote({ id: ctx.user.id, isAdmin: ctx.isAdmin, supervisedIds: ctx.supervisedIds }, quote);
}

/** Para cambiarla: la ve y además la puede editar. */
export async function quoteForEditor(ctx: QuoterContext, id: string): Promise<LoadedQuote> {
  const quote = await quoteForViewer(ctx, id);
  if (!canEditQuote(ctx, quote)) throw new QuoterError(ctx.readOnly ? "Estás viendo como otro usuario: las cotizaciones son solo lectura." : "Esta cotización la tiene otro vendedor: la podés ver, pero no cambiar.");
  return quote;
}

const num = (v: Prisma.Decimal | number | null | undefined) => (v == null ? null : Number(v));

export function totalsOf(quote: Pick<LoadedQuote, "items" | "discountPercent">): QuoteTotals {
  return quoteTotals(
    quote.items.map((i) => ({ quantity: i.quantity, unitPriceUsd: Number(i.unitPriceUsd), approvedDiscountPercent: num(i.approvedDiscountPercent) })),
    num(quote.discountPercent)
  );
}

export interface PanelLine {
  id: string;
  productId: string | null;
  name: string;
  code: string | null;
  brand: string | null;
  imageUrl: string | null;
  quantity: number;
  listPriceUsd: number;
  unitPriceUsd: number;
  unitFinalUsd: number;
  approvedDiscountPercent: number | null;
  subtotalUsd: number;
  conditionLabel: string | null;
  note: string | null;
}

export interface PanelQuote {
  id: string;
  number: string;
  status: EffectiveStatus;
  editable: boolean;
  client: { id: string; name: string; portalClientId: string | null; conditions: string; ownerName: string | null; otherSeller: boolean } | null;
  lines: PanelLine[];
  totals: QuoteTotals;
  pendingDiscounts: number;
  /** Ya se mandó al cliente (el vendedor eligió seguir con ella): si cambia, hay que volver a mandarla. */
  sentBefore: boolean;
}

/** La cotización recién mandada: sale del panel y el vendedor elige cómo seguir. */
export interface SentNotice {
  id: string;
  number: string;
  client: PanelQuote["client"];
}

export interface QuoterSnapshot {
  /** Cuándo se leyó (el navegador descarta un estado más viejo que el que ya tiene). */
  version: number;
  on: boolean;
  collapsed: boolean;
  quote: PanelQuote | null;
  /** Con una cotización recién mandada no hay cotización abierta: el panel ofrece cómo seguir. */
  sent: SentNotice | null;
}

export function panelLines(quote: LoadedQuote): PanelLine[] {
  return quote.items.map((i) => {
    const line = { quantity: i.quantity, unitPriceUsd: Number(i.unitPriceUsd), approvedDiscountPercent: num(i.approvedDiscountPercent) };
    return {
      id: i.id,
      productId: i.productId,
      name: i.name,
      code: i.code,
      brand: i.brand,
      imageUrl: i.imageUrl,
      quantity: i.quantity,
      listPriceUsd: Number(i.listPriceUsd),
      unitPriceUsd: Number(i.unitPriceUsd),
      unitFinalUsd: lineUnitFinal(line),
      approvedDiscountPercent: line.approvedDiscountPercent,
      subtotalUsd: lineSubtotal(line),
      conditionLabel: i.conditionLabel,
      note: i.note,
    };
  });
}

async function panelClient(quote: LoadedQuote, viewerId: string): Promise<PanelQuote["client"]> {
  const client = quote.client;
  if (!client) return null;
  const owners = await userNames([client.ownerId]);
  return {
    id: client.id,
    name: client.name,
    portalClientId: client.linkedClientId,
    conditions: client.linkedClientId ? await clientConditionWords(client.linkedClientId) : "Precio de lista",
    ownerName: client.ownerId ? owners.get(client.ownerId) ?? null : null,
    otherSeller: Boolean(client.ownerId && client.ownerId !== viewerId),
  };
}

export async function toPanelQuote(quote: LoadedQuote, viewerId: string): Promise<PanelQuote> {
  return {
    id: quote.id,
    number: quote.number,
    status: effectiveStatus(quote.status as CotizadorStatusKey, quote.validUntil),
    editable: isEditable(quote.status as CotizadorStatusKey),
    client: await panelClient(quote, viewerId),
    lines: panelLines(quote),
    totals: totalsOf(quote),
    pendingDiscounts: quote.discountRequests.filter((r) => r.status === "PENDING").length,
    sentBefore: quote.status !== "DRAFT",
  };
}

/**
 * ¿La cotización ya salió del panel? Pasa al mandarla (PDF, link, mail o
 * WhatsApp) y vuelve solo si el vendedor elige «Seguir con…» (evento
 * «reopened» posterior al último envío). Una aceptada no vuelve.
 */
export async function isParkedAfterSend(quote: Pick<LoadedQuote, "id" | "status">): Promise<boolean> {
  if (quote.status === "DRAFT") return false;
  if (!isEditable(quote.status as CotizadorStatusKey)) return true;
  const last = await prisma.cotizadorEvent.findFirst({
    where: { quoteId: quote.id, kind: { in: ["sent", "reopened"] } },
    orderBy: { createdAt: "desc" },
    select: { kind: true },
  });
  return last?.kind !== "reopened";
}

/** Lo que necesita el portal (franja, panel, botones) para este usuario. */
export async function loadSnapshot(ctx: QuoterContext): Promise<QuoterSnapshot> {
  const version = Date.now();
  const state = await getQuoterState(ctx.user.id);
  if (!state.isOn) return { version, on: false, collapsed: state.collapsed, quote: null, sent: null };
  const quote = state.quoteId ? await loadQuote(state.quoteId) : null;
  if (!quote || !canAccessQuote({ id: ctx.user.id, isAdmin: ctx.isAdmin }, quote)) return { version, on: true, collapsed: state.collapsed, quote: null, sent: null };
  if (await isParkedAfterSend(quote)) {
    return { version, on: true, collapsed: state.collapsed, quote: null, sent: { id: quote.id, number: quote.number, client: await panelClient(quote, ctx.user.id) } };
  }
  return { version, on: true, collapsed: state.collapsed, quote: await toPanelQuote(quote, ctx.user.id), sent: null };
}

/** Cliente del portal con cuyos precios cotiza el usuario ahora (null = lista o sin Cotizador). */
export async function activePriceClient(ctx: QuoterContext): Promise<{ portalClientId: string | null; clientName: string | null; on: boolean }> {
  const state = await getQuoterState(ctx.user.id);
  if (!state.isOn || !state.quoteId) return { portalClientId: null, clientName: null, on: state.isOn };
  const quote = await prisma.cotizadorQuote.findUnique({ where: { id: state.quoteId }, select: { ownerId: true, client: { select: { linkedClientId: true, name: true } } } });
  if (!quote || !canAccessQuote({ id: ctx.user.id, isAdmin: ctx.isAdmin }, quote)) return { portalClientId: null, clientName: null, on: true };
  return { portalClientId: quote.client?.linkedClientId ?? null, clientName: quote.client?.name ?? null, on: true };
}

// ─── Crear y abrir ──────────────────────────────────────────────────────────

function newShareToken(): string {
  return randomBytes(24).toString("base64url");
}

/** Cotización nueva y abierta en el panel. Con `client`, arranca para ese cliente (sus precios). */
export async function createQuote(ctx: QuoterContext, client?: { id: string; ownerId: string | null } | null): Promise<LoadedQuote> {
  const [number, settings] = await Promise.all([allocateCotrNumber(), getCotizadorSettings()]);
  const quote = await prisma.cotizadorQuote.create({
    data: {
      number,
      ownerId: ctx.user.id,
      createdById: ctx.user.id,
      clientId: client?.id ?? null,
      clientOwnerId: client?.ownerId ?? null,
      shareToken: newShareToken(),
      validUntil: validUntilFrom(new Date(), settings.validityDays),
      terms: settings.terms,
      pricedAt: new Date(),
    },
  });
  await addEvent(quote.id, "created", `${ctx.user.name ?? "Alguien"} creó la cotización`, ctx.user.id);
  // El panel queda como estaba (abierto o achicado).
  await saveQuoterState(ctx.user.id, { isOn: true, quoteId: quote.id });
  return (await loadQuote(quote.id))!;
}

/** La cotización del panel (aunque ya se haya mandado), si el usuario la puede ver. */
async function stateQuote(ctx: QuoterContext): Promise<LoadedQuote | null> {
  const state = await getQuoterState(ctx.user.id);
  const quote = state.quoteId ? await loadQuote(state.quoteId) : null;
  return quote && canAccessQuote({ id: ctx.user.id, isAdmin: ctx.isAdmin }, quote) ? quote : null;
}

const clientOf = (quote: LoadedQuote | null) => (quote?.client ? { id: quote.client.id, ownerId: quote.client.ownerId } : null);

/**
 * La cotización abierta, o una nueva si no hay. Si la del panel ya se mandó
 * (y no se eligió seguir con ella), la nueva arranca para el mismo cliente.
 */
export async function ensureOpenQuote(ctx: QuoterContext): Promise<LoadedQuote> {
  const state = await getQuoterState(ctx.user.id);
  const quote = await stateQuote(ctx);
  if (quote && isEditable(quote.status as CotizadorStatusKey) && !(await isParkedAfterSend(quote))) {
    if (!state.isOn) await saveQuoterState(ctx.user.id, { isOn: true });
    return quote;
  }
  return createQuote(ctx, clientOf(quote));
}

/** «Nueva cotización» para el mismo cliente de la del panel (la anterior queda guardada). */
export async function createQuoteSameClient(ctx: QuoterContext): Promise<LoadedQuote> {
  return createQuote(ctx, clientOf(await stateQuote(ctx)));
}

/** Cambiar una cotización ya mandada queda en el historial (una vez por envío) con el aviso de volver a mandarla. */
async function noteEditAfterSent(ctx: QuoterContext, quote: Pick<LoadedQuote, "id" | "status">, what: string): Promise<void> {
  if (quote.status === "DRAFT") return;
  const last = await prisma.cotizadorEvent.findFirst({
    where: { quoteId: quote.id, kind: { in: ["sent", "reopened", "edited_after_sent"] } },
    orderBy: { createdAt: "desc" },
    select: { kind: true },
  });
  if (last?.kind === "edited_after_sent") return;
  await addEvent(quote.id, "edited_after_sent", `Cambió la cotización después de mandarla (${what}): hay que volver a enviarla`, ctx.user.id);
}

function assertEditable(quote: LoadedQuote) {
  if (!isEditable(quote.status as CotizadorStatusKey)) throw new QuoterError("Esta cotización ya está aceptada: no se puede cambiar. Duplicala para armar otra.");
}

// ─── Cliente ────────────────────────────────────────────────────────────────

export async function setQuoteClient(
  ctx: QuoterContext,
  quoteId: string,
  choice: { kind: "portal"; clientId: string } | { kind: "quick"; quickClientId: string } | { kind: "none" }
): Promise<void> {
  const quote = await quoteForEditor(ctx, quoteId);
  assertEditable(quote);
  let client: { id: string; name: string; ownerId: string | null; linkedClientId: string | null } | null = null;
  if (choice.kind === "portal") {
    client = await ensureLinkedClient(choice.clientId, ctx.user.id);
    if (!client) throw new QuoterError("Ese cliente no existe o está dado de baja.");
  } else if (choice.kind === "quick") {
    client = await prisma.cotizadorClient.findUnique({ where: { id: choice.quickClientId }, select: { id: true, name: true, ownerId: true, linkedClientId: true } });
    if (!client) throw new QuoterError("No encontramos ese cliente.");
  }
  if ((client?.id ?? null) === quote.clientId) return;
  // Mandada: sus precios quedan congelados para ese cliente. Para otro cliente se duplica.
  if (quote.status !== "DRAFT") throw new QuoterError(`La ${quote.number} ya se mandó: para otro cliente, duplicala o empezá una nueva.`);
  const hadApprovals = quote.discountPercent != null || quote.items.some((i) => i.approvedDiscountPercent != null) || quote.discountRequests.some((r) => r.status === "PENDING");
  await prisma.$transaction([
    prisma.cotizadorQuote.update({ where: { id: quote.id }, data: { clientId: client?.id ?? null, clientOwnerId: client?.ownerId ?? null, discountPercent: null } }),
    // Los descuentos se aprobaron para el cliente anterior: no pasan al nuevo.
    prisma.cotizadorItem.updateMany({ where: { quoteId: quote.id }, data: { approvedDiscountPercent: null } }),
    prisma.cotizadorDiscountRequest.updateMany({ where: { quoteId: quote.id, status: "PENDING" }, data: { status: "REJECTED", decisionNote: "Se cambió el cliente de la cotización.", decidedAt: new Date() } }),
  ]);
  await addEvent(quote.id, "client", `${client ? `Cliente: ${client.name}` : "Sacó el cliente (precios de lista)"}${hadApprovals ? " · los descuentos aprobados o pedidos quedaron sin efecto" : ""}`, ctx.user.id);
  if (client?.ownerId && client.ownerId !== ctx.user.id) {
    const names = await userNames([client.ownerId, ctx.user.id]);
    await addEvent(
      quote.id,
      "other_seller",
      `Cotizado por ${names.get(ctx.user.id) ?? "otro vendedor"}, cliente de ${names.get(client.ownerId) ?? "otro vendedor"}`,
      ctx.user.id,
      { sellerId: ctx.user.id, clientOwnerId: client.ownerId }
    );
  }
  // Los precios cambian con el cliente: se recalculan todas las líneas.
  await repriceQuote(ctx, quote.id, { apply: true, silent: true });
}

// ─── Líneas ─────────────────────────────────────────────────────────────────

export async function addProduct(ctx: QuoterContext, productId: string): Promise<{ quote: LoadedQuote; name: string; quantity: number }> {
  const quote = await ensureOpenQuote(ctx);
  assertEditable(quote);
  await noteEditAfterSent(ctx, quote, "agregó productos");
  const product = await prisma.product.findFirst({
    where: { id: productId, isActive: true },
    select: { id: true, normalizedName: true, modelNumber: true, originalName: true, internalSku: true, brand: { select: { name: true } }, images: productCoverImageInclude },
  });
  if (!product) throw new QuoterError("Ese producto ya no está en el catálogo.");
  const portalClientId = quote.client?.linkedClientId ?? null;
  const price = (await quoterPrices([product.id], portalClientId, quote.client?.name ?? null)).get(product.id);
  if (!price) throw new QuoterError("No pudimos calcular el precio de ese producto.");
  if (price.hiddenForClient) throw new QuoterError(`${quote.client?.name ?? "Este cliente"} no ve este producto en el portal: no se puede cotizar.`);
  if (price.noPrice) throw new QuoterError("Este producto no tiene precio cargado («Consultá precio»). Pedile el precio a un administrador.");
  const name = productTitle(product);
  const existing = quote.items.find((i) => i.productId === product.id);
  if (existing) {
    await prisma.cotizadorItem.update({ where: { id: existing.id }, data: { quantity: { increment: 1 } } });
  } else {
    await prisma.cotizadorItem.create({
      data: {
        quoteId: quote.id,
        productId: product.id,
        position: (quote.items.at(-1)?.position ?? 0) + 1,
        quantity: 1,
        code: tangoCode(product.internalSku) ?? product.modelNumber ?? null,
        brand: product.brand?.name ?? null,
        name,
        imageUrl: product.images[0]?.url ?? null,
        listPriceUsd: price.listPriceUsd,
        unitPriceUsd: price.finalPriceUsd,
        conditionLabel: price.label,
      },
    });
    await addEvent(quote.id, "item_added", `Agregó ${name}`, ctx.user.id);
  }
  await prisma.cotizadorQuote.update({ where: { id: quote.id }, data: { updatedAt: new Date() } });
  const fresh = (await loadQuote(quote.id))!;
  return { quote: fresh, name, quantity: fresh.items.find((i) => i.productId === product.id)?.quantity ?? 1 };
}

async function itemForViewer(ctx: QuoterContext, itemId: string) {
  const item = await prisma.cotizadorItem.findUnique({ where: { id: itemId }, select: { id: true, quoteId: true, name: true } });
  if (!item) throw new QuoterError("Esa línea ya no está.");
  const quote = await quoteForEditor(ctx, item.quoteId);
  assertEditable(quote);
  await noteEditAfterSent(ctx, quote, `cambió ${item.name}`);
  return { item, quote };
}

/** Mueve una línea a la posición `toIndex` (0 = primera) y guarda el orden de todas (1, 2, 3…). */
export async function moveItem(ctx: QuoterContext, itemId: string, toIndex: number): Promise<string> {
  const { item, quote } = await itemForViewer(ctx, itemId);
  const order = moveInOrder(quote.items.map((i) => i.id), item.id, toIndex);
  await prisma.$transaction([
    ...order.map((id, index) => prisma.cotizadorItem.update({ where: { id }, data: { position: index + 1 } })),
    prisma.cotizadorQuote.update({ where: { id: quote.id }, data: { updatedAt: new Date() } }),
  ]);
  return quote.id;
}

export async function setItemQuantity(ctx: QuoterContext, itemId: string, quantity: number): Promise<string> {
  const { item } = await itemForViewer(ctx, itemId);
  await prisma.cotizadorItem.update({ where: { id: item.id }, data: { quantity } });
  await prisma.cotizadorQuote.update({ where: { id: item.quoteId }, data: { updatedAt: new Date() } });
  return item.quoteId;
}

export async function removeItem(ctx: QuoterContext, itemId: string): Promise<string> {
  const { item } = await itemForViewer(ctx, itemId);
  await prisma.$transaction(async (tx) => {
    await tx.cotizadorItem.delete({ where: { id: item.id } });
    // Un pedido de descuento pendiente de esa línea ya no tiene sentido.
    await tx.cotizadorDiscountRequest.updateMany({ where: { itemId: item.id, status: "PENDING" }, data: { status: "REJECTED", decisionNote: "Se quitó la línea de la cotización.", decidedAt: new Date() } });
    await addEvent(item.quoteId, "item_removed", `Quitó ${item.name}`, ctx.user.id, undefined, tx);
  });
  return item.quoteId;
}

export async function setItemNote(ctx: QuoterContext, itemId: string, note: string | null): Promise<string> {
  const { item } = await itemForViewer(ctx, itemId);
  await prisma.cotizadorItem.update({ where: { id: item.id }, data: { note } });
  return item.quoteId;
}

export async function updateQuoteDetails(ctx: QuoterContext, input: { quoteId: string; validUntil?: string | null; notes: string | null; terms: string | null }): Promise<void> {
  const quote = await quoteForEditor(ctx, input.quoteId);
  assertEditable(quote);
  const validUntil = input.validUntil ? new Date(`${input.validUntil}T23:59:00-03:00`) : quote.validUntil;
  await prisma.cotizadorQuote.update({ where: { id: quote.id }, data: { validUntil, notes: input.notes, terms: input.terms } });
  const changed: string[] = [];
  if (validUntil?.getTime() !== quote.validUntil?.getTime()) changed.push("el vencimiento");
  if ((input.notes ?? "") !== (quote.notes ?? "")) changed.push("las observaciones");
  if ((input.terms ?? "") !== (quote.terms ?? "")) changed.push("las condiciones");
  if (changed.length) {
    await addEvent(quote.id, "edited", `Cambió ${changed.join(", ")}`, ctx.user.id);
    await noteEditAfterSent(ctx, quote, changed.join(", "));
  }
}

// ─── Precios ────────────────────────────────────────────────────────────────

export interface PriceChange {
  itemId: string;
  name: string;
  beforeUsd: number;
  afterUsd: number;
}

/** Vuelve a calcular los precios de las líneas. Con `apply`, los guarda. */
export async function repriceQuote(ctx: QuoterContext, quoteId: string, options: { apply: boolean; silent?: boolean }): Promise<PriceChange[]> {
  const quote = await quoteForViewer(ctx, quoteId);
  const productIds = quote.items.map((i) => i.productId).filter((x): x is string => Boolean(x));
  const prices = await quoterPrices(productIds, quote.client?.linkedClientId ?? null, quote.client?.name ?? null);
  const changes: PriceChange[] = [];
  const updates: Array<{ id: string; list: number; unit: number; label: string }> = [];
  for (const item of quote.items) {
    const p = item.productId ? prices.get(item.productId) : null;
    if (!p || p.noPrice) continue;
    const before = Number(item.unitPriceUsd);
    if (Math.abs(before - p.finalPriceUsd) >= 0.005) changes.push({ itemId: item.id, name: item.name, beforeUsd: before, afterUsd: p.finalPriceUsd });
    if (Math.abs(before - p.finalPriceUsd) >= 0.005 || Math.abs(Number(item.listPriceUsd) - p.listPriceUsd) >= 0.005 || item.conditionLabel !== p.label) {
      updates.push({ id: item.id, list: p.listPriceUsd, unit: p.finalPriceUsd, label: p.label });
    }
  }
  if (options.apply && isEditable(quote.status as CotizadorStatusKey) && canEditQuote(ctx, quote)) {
    await prisma.$transaction([
      ...updates.map((u) => prisma.cotizadorItem.update({ where: { id: u.id }, data: { listPriceUsd: u.list, unitPriceUsd: u.unit, conditionLabel: u.label } })),
      prisma.cotizadorQuote.update({ where: { id: quote.id }, data: { pricedAt: new Date() } }),
    ]);
    if (changes.length && !options.silent) {
      await addEvent(quote.id, "repriced", `Actualizó precios: ${changes.length} ${changes.length === 1 ? "línea cambió" : "líneas cambiaron"}`, ctx.user.id, {
        changes: changes.map((c) => ({ name: c.name, before: round2(c.beforeUsd), after: round2(c.afterUsd) })),
      });
    }
  }
  return changes;
}

// ─── Envío y estados ────────────────────────────────────────────────────────

export const SEND_CHANNEL_LABEL = { mail: "por mail", whatsapp: "por WhatsApp", pdf: "en PDF (descargado)", link: "copiando el link" } as const;
export type SendChannel = keyof typeof SEND_CHANNEL_LABEL;

/** Queda «Enviada» (si era borrador) y se registra por dónde. Los precios quedan congelados desde acá. */
export async function markSent(ctx: QuoterContext, quoteId: string, channel: SendChannel, detail?: string): Promise<void> {
  const quote = await quoteForEditor(ctx, quoteId);
  if (!quote.items.length) throw new QuoterError("La cotización no tiene productos todavía.");
  const now = new Date();
  const settings = quote.validUntil && quote.validUntil > now ? null : await getCotizadorSettings();
  await prisma.cotizadorQuote.update({
    where: { id: quote.id },
    data: {
      status: quote.status === "DRAFT" ? "SENT" : undefined,
      sentAt: quote.sentAt ?? now,
      validUntil: settings ? validUntilFrom(now, settings.validityDays) : undefined,
    },
  });
  await addEvent(quote.id, "sent", `${ctx.user.name ?? "Alguien"} la mandó ${SEND_CHANNEL_LABEL[channel]}${detail ? ` (${detail})` : ""}`, ctx.user.id, { channel });
}

export async function setManualStatus(ctx: QuoterContext, quoteId: string, status: ManualStatus): Promise<void> {
  const quote = await quoteForEditor(ctx, quoteId);
  if (status === quote.status) return;
  const label = status === "ACCEPTED" ? "Aceptada" : status === "NOT_ADVANCED" ? "No avanzó" : status === "ON_HOLD" ? "En espera" : "Enviada (de nuevo abierta)";
  await prisma.cotizadorQuote.update({ where: { id: quote.id }, data: { status, decidedAt: status === "ACCEPTED" || status === "NOT_ADVANCED" ? new Date() : null } });
  await addEvent(quote.id, "status", `La marcó como «${label}»`, ctx.user.id, { status });
}

/** Una copia en borrador (sirve para «la misma para otro cliente»). Queda abierta en el panel. */
export async function duplicateQuote(ctx: QuoterContext, quoteId: string): Promise<string> {
  const source = await quoteForViewer(ctx, quoteId);
  const [number, settings] = await Promise.all([allocateCotrNumber(), getCotizadorSettings()]);
  const copy = await prisma.cotizadorQuote.create({
    data: {
      number,
      ownerId: ctx.user.id,
      createdById: ctx.user.id,
      clientId: source.clientId,
      clientOwnerId: source.client?.ownerId ?? null,
      shareToken: newShareToken(),
      validUntil: validUntilFrom(new Date(), settings.validityDays),
      notes: source.notes,
      terms: source.terms ?? settings.terms,
      items: {
        create: source.items.map((i) => ({
          productId: i.productId,
          position: i.position,
          quantity: i.quantity,
          code: i.code,
          brand: i.brand,
          name: i.name,
          imageUrl: i.imageUrl,
          note: i.note,
          listPriceUsd: i.listPriceUsd,
          unitPriceUsd: i.unitPriceUsd,
          conditionLabel: i.conditionLabel,
        })),
      },
    },
  });
  await addEvent(copy.id, "duplicated", `Copia de la ${source.number} (sin los descuentos aprobados)`, ctx.user.id, { from: source.id });
  await addEvent(source.id, "duplicated", `Se duplicó en la ${copy.number}`, ctx.user.id, { to: copy.id });
  await saveQuoterState(ctx.user.id, { isOn: true, quoteId: copy.id, collapsed: false });
  await repriceQuote(ctx, copy.id, { apply: true, silent: true });
  return copy.id;
}

/** La vuelve a abrir en el panel para seguir cargando productos. */
export async function reopenQuote(ctx: QuoterContext, quoteId: string): Promise<void> {
  const quote = await quoteForViewer(ctx, quoteId);
  assertEditable(quote);
  if (quote.ownerId !== ctx.user.id) throw new QuoterError("Solo quien armó la cotización puede seguir cargándola. Duplicala para armar la tuya.");
  await saveQuoterState(ctx.user.id, { isOn: true, quoteId: quote.id, collapsed: false });
  await addEvent(quote.id, "reopened", quote.status === "DRAFT" ? "La volvió a abrir en el Cotizador" : "Siguió con la cotización después de mandarla: si la cambia, hay que volver a enviarla", ctx.user.id);
}

// ─── Vistas del link público ────────────────────────────────────────────────

const VIEW_EVENT_GAP_MS = 30 * 60_000;

/** El cliente abrió el link: cuenta la vista y la pasa a «Vista». */
export async function recordPublicView(quoteId: string): Promise<void> {
  const quote = await prisma.cotizadorQuote.findUnique({ where: { id: quoteId }, select: { id: true, status: true, lastViewedAt: true, firstViewedAt: true, viewCount: true } });
  if (!quote) return;
  const now = new Date();
  await prisma.cotizadorQuote.update({
    where: { id: quote.id },
    data: {
      viewCount: { increment: 1 },
      firstViewedAt: quote.firstViewedAt ?? now,
      lastViewedAt: now,
      status: quote.status === "SENT" || quote.status === "DRAFT" ? "VIEWED" : undefined,
    },
  });
  if (!quote.lastViewedAt || now.getTime() - quote.lastViewedAt.getTime() > VIEW_EVENT_GAP_MS) {
    await addEvent(quote.id, "viewed", quote.viewCount === 0 ? "El cliente abrió el link por primera vez" : `El cliente volvió a abrir el link (${quote.viewCount + 1}ª vez)`, null);
  }
}

// ─── Lista ──────────────────────────────────────────────────────────────────

export interface ListFilters {
  q?: string;
  status?: EffectiveStatus | "";
  sellerId?: string;
  /** Solo las que tienen el próximo contacto hoy o vencido. */
  due?: boolean;
}

/**
 * Qué cotizaciones entran en la lista: un admin, todas (o las de un vendedor);
 * los demás, las suyas y las de quienes supervisa (con filtro por vendedor
 * solo entre ellos).
 */
function listScope(ctx: QuoterContext, sellerId: string | undefined): Prisma.CotizadorQuoteWhereInput {
  if (ctx.isAdmin) return sellerId ? { ownerId: sellerId } : {};
  const mine: Prisma.CotizadorQuoteWhereInput[] = [{ ownerId: ctx.user.id }, { createdById: ctx.user.id }];
  if (!ctx.supervisedIds.length) return { OR: mine };
  if (sellerId && ctx.supervisedIds.includes(sellerId)) return { ownerId: sellerId };
  if (sellerId === ctx.user.id) return { OR: mine };
  return { OR: [...mine, { ownerId: { in: ctx.supervisedIds } }, { createdById: { in: ctx.supervisedIds } }] };
}

export async function listQuotes(ctx: QuoterContext, filters: ListFilters) {
  const q = filters.q?.trim().slice(0, 80) ?? "";
  const where: Prisma.CotizadorQuoteWhereInput = {
    ...listScope(ctx, filters.sellerId),
    ...(filters.due ? { nextContactAt: { lte: endOfTodayBuenosAires() }, status: { notIn: ["ACCEPTED", "NOT_ADVANCED"] } } : {}),
    ...(q
      ? {
          AND: [{ OR: [
            { number: { contains: q, mode: "insensitive" } },
            { client: { name: { contains: q, mode: "insensitive" } } },
            { client: { company: { contains: q, mode: "insensitive" } } },
            { items: { some: { name: { contains: q, mode: "insensitive" } } } },
          ] }],
        }
      : {}),
    ...(filters.status && filters.status !== "EXPIRED" ? { status: filters.status } : {}),
    ...(filters.status === "EXPIRED" ? { status: { in: ["SENT", "VIEWED"] }, validUntil: { lt: new Date(new Date().setHours(0, 0, 0, 0)) } } : {}),
  };
  const rows = await prisma.cotizadorQuote.findMany({
    where,
    include: { client: { select: { name: true, ownerId: true } }, items: { select: { quantity: true, unitPriceUsd: true, approvedDiscountPercent: true } }, discountRequests: { where: { status: "PENDING" }, select: { id: true } } },
    orderBy: { updatedAt: "desc" },
    take: 200,
  });
  const names = await userNames(rows.flatMap((r) => [r.ownerId, r.client?.ownerId, r.createdById]));
  return rows
    .map((r) => {
      const status = effectiveStatus(r.status as CotizadorStatusKey, r.validUntil);
      return {
        id: r.id,
        number: r.number,
        status,
        clientName: r.client?.name ?? null,
        sellerName: names.get(r.ownerId) ?? "—",
        ownerId: r.ownerId,
        clientOwnerName: r.client?.ownerId && r.client.ownerId !== r.ownerId ? names.get(r.client.ownerId) ?? null : null,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
        sentAt: r.sentAt,
        lastViewedAt: r.lastViewedAt,
        viewCount: r.viewCount,
        validUntil: r.validUntil,
        lines: r.items.length,
        totalUsd: quoteTotals(
          r.items.map((i) => ({ quantity: i.quantity, unitPriceUsd: Number(i.unitPriceUsd), approvedDiscountPercent: num(i.approvedDiscountPercent) })),
          num(r.discountPercent)
        ).totalUsd,
        pendingDiscounts: r.discountRequests.length,
        createdById: r.createdById,
        creatorName: r.createdById && r.createdById !== r.ownerId ? names.get(r.createdById) ?? null : null,
        lastContactAt: r.lastContactAt,
        nextContactAt: r.nextContactAt,
      };
    })
    .filter((r) => !filters.status || r.status === filters.status);
}

export async function loadEvents(quoteId: string) {
  const events = await prisma.cotizadorEvent.findMany({ where: { quoteId }, orderBy: { createdAt: "desc" }, take: 200 });
  return events;
}
