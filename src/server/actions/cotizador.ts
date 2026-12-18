"use server";

/**
 * Acciones del Cotizador (portal). Todas validan del lado del servidor: el
 * permiso «Usar el Cotizador», que la cotización sea del usuario (o que sea
 * admin) y los datos con zod. Los precios los calcula siempre el servidor.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import {
  chooseClientSchema,
  discountDecisionSchema,
  discountRequestSchema,
  itemNoteSchema,
  quantitySchema,
  quickClientSchema,
  quoteDetailsSchema,
  sendMailSchema,
  settingsSchema,
  statusSchema,
  type ChooseClientInput,
  type DiscountDecisionInput,
  type QuickClientInput,
} from "@/lib/cotizador/schemas";
import { whatsappLink, whatsappMessage } from "@/lib/cotizador/core";
import { QuoterError, requireQuoter, requireQuoterAdmin, type QuoterContext } from "@/server/cotizador/access";
import { createQuickClient, findDuplicateClients, searchQuoterClients, type ClientOption, type DuplicateMatch } from "@/server/cotizador/clients";
import {
  addEvent,
  addProduct,
  createQuote,
  createQuoteSameClient,
  duplicateQuote,
  ensureOpenQuote,
  loadSnapshot,
  markSent,
  moveItem,
  quoteForEditor,
  removeItem,
  reopenQuote,
  repriceQuote,
  saveQuoterState,
  setItemNote,
  setItemQuantity,
  setManualStatus,
  setQuoteClient,

  updateQuoteDetails,
  type PriceChange,
  type QuoterSnapshot,
} from "@/server/cotizador/quotes";
import { decideDiscount, requestDiscount } from "@/server/cotizador/discounts";
import { clientQuoteDoc } from "@/server/cotizador/document";
import { sendQuoteMail } from "@/server/cotizador/mail";
import { saveCotizadorSettings } from "@/server/cotizador/settings";
import { clientRuleSummaries, quoterPrices } from "@/server/cotizador/pricing";
import { conditionWords } from "@/lib/cotizador/core";
import { permissionsHave } from "@/lib/permissions";
import { createClientFull } from "@/server/actions/clients";

export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

async function run<T extends object>(fn: (ctx: QuoterContext) => Promise<T>): Promise<Result<T>> {
  try {
    const ctx = await requireQuoter();
    return { ok: true, ...(await fn(ctx)) };
  } catch (error) {
    return failure(error);
  }
}

function failure(error: unknown): { ok: false; error: string } {
  if (error instanceof QuoterError) return { ok: false, error: error.message };
  if (error instanceof z.ZodError) return { ok: false, error: error.issues[0]?.message ?? "Revisá los datos." };
  // Las redirecciones de Next (sesión vencida) siguen su camino.
  if (error && typeof error === "object" && "digest" in error && String((error as { digest?: unknown }).digest).startsWith("NEXT_REDIRECT")) throw error;
  console.error("[cotizador]", error);
  return { ok: false, error: "No se pudo guardar. Probá de nuevo en un momento." };
}

const snap = async (ctx: QuoterContext) => ({ snapshot: await loadSnapshot(ctx) });

// ─── Prender, apagar, achicar ───────────────────────────────────────────────

export async function quoterSnapshot(): Promise<Result<{ snapshot: QuoterSnapshot }>> {
  return run(snap);
}

export async function turnQuoterOn(): Promise<Result<{ snapshot: QuoterSnapshot }>> {
  return run(async (ctx) => {
    // Arranca con la pestaña achicada: el vendedor la abre cuando quiere (no tapa el catálogo).
    await saveQuoterState(ctx.user.id, { isOn: true, collapsed: true });
    return snap(ctx);
  });
}

export async function turnQuoterOff(): Promise<Result<{ snapshot: QuoterSnapshot }>> {
  return run(async (ctx) => {
    await saveQuoterState(ctx.user.id, { isOn: false });
    return snap(ctx);
  });
}

export async function setPanelCollapsed(collapsed: boolean): Promise<Result> {
  return run(async (ctx) => {
    await saveQuoterState(ctx.user.id, { collapsed: Boolean(collapsed) });
    return {};
  });
}

/** «Nueva cotización»: la actual queda guardada en «Mis cotizaciones». */
export async function startNewQuote(): Promise<Result<{ snapshot: QuoterSnapshot }>> {
  return run(async (ctx) => {
    await createQuote(ctx);
    return snap(ctx);
  });
}

/** Después de mandar una: «Nueva cotización» para el mismo cliente. */
export async function startNewQuoteSameClient(): Promise<Result<{ snapshot: QuoterSnapshot }>> {
  return run(async (ctx) => {
    await createQuoteSameClient(ctx);
    return snap(ctx);
  });
}

/** Después de mandar una: «Seguir con COTR-…» (vuelve al panel; si se cambia, hay que volver a mandarla). */
export async function continueSentQuote(quoteId: string): Promise<Result<{ snapshot: QuoterSnapshot }>> {
  return run(async (ctx) => {
    await reopenQuote(ctx, z.string().min(1).max(64).parse(quoteId));
    return snap(ctx);
  });
}

// ─── Clientes ───────────────────────────────────────────────────────────────

export async function searchClients(query: string): Promise<Result<{ clients: ClientOption[] }>> {
  return run(async (ctx) => ({ clients: await searchQuoterClients(ctx, z.string().max(120).parse(query ?? "")) }));
}

/** Elige el cliente de la cotización abierta (la crea si no hay). */
export async function chooseClient(input: ChooseClientInput): Promise<Result<{ snapshot: QuoterSnapshot }>> {
  return run(async (ctx) => {
    const choice = chooseClientSchema.parse(input);
    let quote = await ensureOpenQuote(ctx);
    // La abierta ya se mandó: el cliente nuevo arranca una cotización nueva (la otra queda como estaba).
    if (quote.status !== "DRAFT") quote = await createQuote(ctx);
    await setQuoteClient(ctx, quote.id, choice);
    return snap(ctx);
  });
}

/**
 * Alta rápida. Si se parece a uno existente (CUIT, mail o teléfono) no lo
 * crea y devuelve los parecidos para «Usar ese cliente», salvo que se confirme.
 */
export async function createClientQuick(input: QuickClientInput): Promise<Result<{ duplicates: DuplicateMatch[]; snapshot: QuoterSnapshot | null }>> {
  return run(async (ctx) => {
    const data = quickClientSchema.parse(input);
    if (!data.force) {
      const duplicates = await findDuplicateClients(ctx, { email: data.email, whatsapp: data.whatsapp, taxId: data.taxId });
      if (duplicates.length) return { duplicates, snapshot: null };
    }
    const client = await createQuickClient(ctx, data);
    let quote = await ensureOpenQuote(ctx);
    if (quote.status !== "DRAFT") quote = await createQuote(ctx);
    await setQuoteClient(ctx, quote.id, { kind: "quick", quickClientId: client.id });
    return { duplicates: [], snapshot: await loadSnapshot(ctx) };
  });
}

// ─── Productos ──────────────────────────────────────────────────────────────

export async function addToQuote(productId: string): Promise<Result<{ snapshot: QuoterSnapshot; name: string; quantity: number }>> {
  return run(async (ctx) => {
    const id = z.string().min(1).max(64).parse(productId);
    const { name, quantity } = await addProduct(ctx, id);
    return { ...(await snap(ctx)), name, quantity };
  });
}

export async function changeQuantity(itemId: string, quantity: number): Promise<Result<{ snapshot: QuoterSnapshot }>> {
  return run(async (ctx) => {
    const data = quantitySchema.parse({ itemId, quantity });
    const quoteId = await setItemQuantity(ctx, data.itemId, data.quantity);
    revalidatePath(`/portal/cotizaciones/${quoteId}`);
    return snap(ctx);
  });
}

export async function removeLine(itemId: string): Promise<Result<{ snapshot: QuoterSnapshot }>> {
  return run(async (ctx) => {
    const quoteId = await removeItem(ctx, z.string().min(1).max(64).parse(itemId));
    revalidatePath(`/portal/cotizaciones/${quoteId}`);
    return snap(ctx);
  });
}

/** Reordenar: mueve la línea a la posición `toIndex` (0 = primera). */
export async function moveLine(itemId: string, toIndex: number): Promise<Result<{ snapshot: QuoterSnapshot }>> {
  return run(async (ctx) => {
    const quoteId = await moveItem(ctx, z.string().min(1).max(64).parse(itemId), z.number().int().min(0).max(999).parse(toIndex));
    revalidatePath(`/portal/cotizaciones/${quoteId}`);
    return snap(ctx);
  });
}

export async function saveLineNote(itemId: string, note: string): Promise<Result> {
  return run(async (ctx) => {
    const data = itemNoteSchema.parse({ itemId, note });
    await setItemNote(ctx, data.itemId, data.note);
    return {};
  });
}

// ─── Cotización completa ────────────────────────────────────────────────────

export async function saveQuoteDetails(input: z.input<typeof quoteDetailsSchema>): Promise<Result> {
  return run(async (ctx) => {
    const data = quoteDetailsSchema.parse(input);
    await updateQuoteDetails(ctx, data);
    revalidatePath(`/portal/cotizaciones/${data.quoteId}`);
    return {};
  });
}

export async function updatePrices(quoteId: string): Promise<Result<{ changes: PriceChange[] }>> {
  return run(async (ctx) => {
    const changes = await repriceQuote(ctx, z.string().min(1).parse(quoteId), { apply: true });
    revalidatePath(`/portal/cotizaciones/${quoteId}`);
    return { changes };
  });
}

/** Mail al cliente con el detalle, el link y el PDF. */
export async function sendQuoteByMail(input: z.input<typeof sendMailSchema>): Promise<Result<{ queued: boolean }>> {
  return run(async (ctx) => {
    const data = sendMailSchema.parse(input);
    const quote = await quoteForEditor(ctx, data.quoteId);
    if (!quote.items.length) throw new QuoterError("La cotización no tiene productos todavía.");
    const result = await sendQuoteMail(await clientQuoteDoc(quote), data.to, data.message);
    if (!result.sent && !result.queued) throw new QuoterError(`No se pudo mandar el mail${result.error ? ` (${result.error})` : ""}. Probá por WhatsApp o copiando el link.`);
    await markSent(ctx, quote.id, "mail", data.to);
    revalidatePath(`/portal/cotizaciones/${quote.id}`);
    return { queued: result.queued };
  });
}

/** Arma el link de WhatsApp (texto con total + IVA y el link) y la marca enviada. */
export async function sendQuoteByWhatsapp(quoteId: string): Promise<Result<{ url: string }>> {
  return run(async (ctx) => {
    const quote = await quoteForEditor(ctx, z.string().min(1).parse(quoteId));
    const doc = await clientQuoteDoc(quote);
    const text = whatsappMessage({ number: doc.number, contactName: doc.contactName, totalUsd: doc.totals.totalUsd, validUntil: doc.validUntil, url: doc.publicUrl, sellerName: ctx.user.name });
    await markSent(ctx, quote.id, "whatsapp", quote.client?.whatsapp ?? undefined);
    revalidatePath(`/portal/cotizaciones/${quote.id}`);
    return { url: whatsappLink(quote.client?.whatsapp, text) };
  });
}

export async function quoteLinkCopied(quoteId: string): Promise<Result<{ url: string }>> {
  return run(async (ctx) => {
    const quote = await quoteForEditor(ctx, z.string().min(1).parse(quoteId));
    await markSent(ctx, quote.id, "link");
    revalidatePath(`/portal/cotizaciones/${quote.id}`);
    return { url: (await clientQuoteDoc(quote)).publicUrl };
  });
}

export async function changeStatus(quoteId: string, status: "ACCEPTED" | "NOT_ADVANCED" | "ON_HOLD" | "SENT"): Promise<Result> {
  return run(async (ctx) => {
    const data = statusSchema.parse({ quoteId, status });
    await setManualStatus(ctx, data.quoteId, data.status);
    revalidatePath("/portal/cotizaciones");
    revalidatePath(`/portal/cotizaciones/${data.quoteId}`);
    return {};
  });
}

export async function duplicate(quoteId: string): Promise<Result<{ id: string }>> {
  return run(async (ctx) => ({ id: await duplicateQuote(ctx, z.string().min(1).parse(quoteId)) }));
}

export async function reopen(quoteId: string): Promise<Result> {
  return run(async (ctx) => {
    await reopenQuote(ctx, z.string().min(1).parse(quoteId));
    return {};
  });
}

// ─── Descuentos ─────────────────────────────────────────────────────────────

export async function askForDiscount(input: z.input<typeof discountRequestSchema>): Promise<Result<{ snapshot: QuoterSnapshot }>> {
  return run(async (ctx) => {
    const data = discountRequestSchema.parse(input);
    await requestDiscount(ctx, data);
    revalidatePath(`/portal/cotizaciones/${data.quoteId}`);
    revalidatePath("/admin/cotizador");
    return snap(ctx);
  });
}

export async function resolveDiscount(input: DiscountDecisionInput): Promise<Result> {
  try {
    // Admins y la persona a quien se le pidió (con «Aprobar descuentos del Cotizador»): lo decide decideDiscount.
    const ctx = await requireQuoter();
    const data = discountDecisionSchema.parse(input);
    const { quoteId } = await decideDiscount(ctx, data);
    revalidatePath("/admin/cotizador");
    revalidatePath("/portal/cotizaciones");
    revalidatePath(`/portal/cotizaciones/${quoteId}`);
    return { ok: true };
  } catch (error) {
    return failure(error);
  }
}

export async function saveSettings(input: z.input<typeof settingsSchema>): Promise<Result> {
  try {
    await requireQuoterAdmin();
    const data = settingsSchema.parse(input);
    const saved = await saveCotizadorSettings(data);
    if (!saved.ok) return saved;
    revalidatePath("/admin/cotizador");
    return { ok: true };
  } catch (error) {
    return failure(error);
  }
}

// ─── Ficha: «Precio por cliente» ────────────────────────────────────────────

export interface ClientPriceRow {
  clientId: string;
  name: string;
  conditions: string;
  finalPriceUsd: number;
  listPriceUsd: number;
  label: string;
  hiddenForClient: boolean;
  priceHiddenForClient: boolean;
  ownerName: string | null;
  mine: boolean;
}

/** Precio de un producto para los clientes del vendedor (o los que busque). Se pide al abrir la caja. */
export async function pricesByClient(productId: string, query: string): Promise<Result<{ rows: ClientPriceRow[]; listPriceUsd: number; noPrice: boolean }>> {
  return run(async (ctx) => {
    const id = z.string().min(1).max(64).parse(productId);
    const options = (await searchQuoterClients(ctx, z.string().max(120).parse(query ?? ""))).filter((c) => c.kind === "portal").slice(0, 15);
    const rules = await clientRuleSummaries(options.map((o) => o.id));
    const rows: ClientPriceRow[] = [];
    for (const option of options) {
      const price = (await quoterPrices([id], option.id, option.name)).get(id);
      if (!price) continue;
      rows.push({
        clientId: option.id,
        name: option.name,
        conditions: conditionWords(rules.get(option.id) ?? []),
        finalPriceUsd: price.finalPriceUsd,
        listPriceUsd: price.listPriceUsd,
        label: price.label,
        hiddenForClient: price.hiddenForClient,
        priceHiddenForClient: price.priceHiddenForClient,
        ownerName: option.ownerName,
        mine: option.mine,
      });
    }
    // Primero los que tienen condiciones propias.
    rows.sort((a, b) => Number(b.mine) - Number(a.mine) || Number(b.conditions !== "Precio de lista") - Number(a.conditions !== "Precio de lista"));
    const list = (await quoterPrices([id], null, null)).get(id);
    return { rows, listPriceUsd: list?.listPriceUsd ?? 0, noPrice: list?.noPrice ?? true };
  });
}

/** «Cotizar» desde «Precio por cliente»: prende el Cotizador con ese cliente y agrega el producto. */
export async function quoteForClient(clientId: string, productId: string): Promise<Result<{ snapshot: QuoterSnapshot; name: string }>> {
  return run(async (ctx) => {
    const cid = z.string().min(1).max(64).parse(clientId);
    const pid = z.string().min(1).max(64).parse(productId);
    let quote = await ensureOpenQuote(ctx);
    // Si la abierta ya tiene productos para otro cliente, arranca una nueva (la otra queda guardada).
    if ((quote.items.length && quote.client?.linkedClientId !== cid) || quote.status !== "DRAFT") quote = await createQuote(ctx);
    await setQuoteClient(ctx, quote.id, { kind: "portal", clientId: cid });
    const { name } = await addProduct(ctx, pid);
    return { ...(await snap(ctx)), name };
  });
}

/**
 * «Darle cuenta en el portal»: crea el cliente con el alta de siempre
 * (createClientFull: misma validación de CUIT y, si tiene mail, invitación al
 * portal) y lo enlaza. Sus cotizaciones quedan unidas y pasan a sus precios.
 */
export async function giveAccount(quoteId: string): Promise<Result<{ clientId: string; invited: boolean }>> {
  return run(async (ctx) => {
    if (!permissionsHave(ctx.permissions, "clients.create")) throw new QuoterError("Tu usuario no puede dar de alta clientes. Pedíselo a un administrador.");
    const quote = await quoteForEditor(ctx, z.string().min(1).parse(quoteId));
    const client = quote.client;
    if (!client) throw new QuoterError("La cotización no tiene cliente.");
    if (client.linkedClientId) throw new QuoterError("Este cliente ya tiene cuenta en el portal.");
    const canInvite = Boolean(client.email) && permissionsHave(ctx.permissions, "clients.portal_users");
    const created = await createClientFull({
      company: { companyName: client.company || client.name, taxId: client.taxId, notes: client.notes ? `Desde el Cotizador: ${client.notes}` : "Alta desde el Cotizador.", tags: [] },
      contacts: [{ name: client.contactName || client.name, email: client.email, whatsapp: client.whatsapp, phone: client.whatsapp, isPrimary: true, portalAccess: canInvite }],
      accessMode: "invite",
    });
    if (!created.ok) throw new QuoterError(created.error);
    await prisma.cotizadorClient.update({ where: { id: client.id }, data: { linkedClientId: created.id, ownerId: client.ownerId ?? ctx.user.id } });
    await addEvent(quote.id, "account", `Le dio cuenta en el portal a ${client.name}${canInvite ? " (le llegó la invitación por mail)" : ""}`, ctx.user.id, { clientId: created.id });
    await repriceQuote(ctx, quote.id, { apply: true, silent: true });
    revalidatePath(`/portal/cotizaciones/${quote.id}`);
    return { clientId: created.id, invited: canInvite };
  });
}
