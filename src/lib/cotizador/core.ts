/**
 * Cotizador (cotizaciones desde la vitrina del portal): reglas puras, sin base
 * de datos, para poder probarlas. Numeración COTR, totales con descuentos
 * aprobados, estado efectivo (con «Vencida»), duplicados de clientes, texto de
 * WhatsApp y condición del cliente en palabras simples.
 */
import { toWhatsAppNumber } from "@/lib/expo/whatsapp";
import { normalizeCuit } from "@/lib/expo/cuit";
import { canSeeSalePrices, isAdminRole, isPanelRole, permissionsHave, type Permissions } from "@/lib/permissions";

// ─── Numeración ──────────────────────────────────────────────────────────────

export const COTR_PREFIX = "COTR";
export const COTR_PADDING = 4;

/** COTR-0001, COTR-0042, COTR-12345 (si pasa de 4 cifras no se corta). */
export function formatCotrNumber(sequence: number): string {
  const n = Math.max(1, Math.trunc(sequence));
  return `${COTR_PREFIX}-${String(n).padStart(COTR_PADDING, "0")}`;
}

/** Número de una cotización → su correlativo (null si no es COTR). */
export function cotrSequence(number: string): number | null {
  const m = /^COTR-(\d+)$/.exec(number.trim());
  return m ? Number(m[1]) : null;
}

// ─── Totales ─────────────────────────────────────────────────────────────────

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export interface LineForTotals {
  quantity: number;
  unitPriceUsd: number;
  approvedDiscountPercent?: number | null;
}

/** Precio unitario de la línea con el descuento aprobado por un admin. */
export function lineUnitFinal(line: LineForTotals): number {
  const pct = clampPercent(line.approvedDiscountPercent);
  return round2(line.unitPriceUsd * (1 - pct / 100));
}

export function lineSubtotal(line: LineForTotals): number {
  return round2(lineUnitFinal(line) * Math.max(0, line.quantity));
}

export interface QuoteTotals {
  /** Suma de las líneas (con sus descuentos aprobados). */
  subtotalUsd: number;
  /** Descuento aprobado sobre toda la cotización. */
  discountPercent: number;
  discountUsd: number;
  /** Total sin IVA. */
  totalUsd: number;
  units: number;
}

export function quoteTotals(lines: LineForTotals[], quoteDiscountPercent?: number | null): QuoteTotals {
  const subtotalUsd = round2(lines.reduce((acc, l) => acc + lineSubtotal(l), 0));
  const discountPercent = clampPercent(quoteDiscountPercent);
  const discountUsd = round2(subtotalUsd * (discountPercent / 100));
  return {
    subtotalUsd,
    discountPercent,
    discountUsd,
    totalUsd: round2(subtotalUsd - discountUsd),
    units: lines.reduce((acc, l) => acc + Math.max(0, l.quantity), 0),
  };
}

function clampPercent(value: number | null | undefined): number {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(100, n);
}

/**
 * Lo que fija el admin al aprobar un pedido de descuento: un % o un precio
 * final (unitario para una línea, total para la cotización). Se guarda como %.
 */
export function approvedPercentFrom(input: { mode: "percent"; percent: number } | { mode: "price"; price: number; basePrice: number }): number | null {
  if (input.mode === "percent") {
    if (!Number.isFinite(input.percent) || input.percent <= 0 || input.percent >= 100) return null;
    return Math.round(input.percent * 1000) / 1000;
  }
  if (!(input.basePrice > 0) || !Number.isFinite(input.price) || input.price <= 0 || input.price >= input.basePrice) return null;
  return Math.round((1 - input.price / input.basePrice) * 100_000) / 1000;
}

// ─── Estados ─────────────────────────────────────────────────────────────────

export type CotizadorStatusKey = "DRAFT" | "SENT" | "VIEWED" | "ACCEPTED" | "NOT_ADVANCED" | "ON_HOLD";
export type EffectiveStatus = CotizadorStatusKey | "EXPIRED";

/** Enviada o vista y pasó la fecha de validez sin respuesta: Vencida (se calcula, no se guarda). */
export function effectiveStatus(status: CotizadorStatusKey, validUntil: Date | null, now: Date = new Date()): EffectiveStatus {
  if ((status === "SENT" || status === "VIEWED") && validUntil && validUntil.getTime() < startOfDay(now).getTime()) return "EXPIRED";
  return status;
}

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export const STATUS_LABEL: Record<EffectiveStatus, string> = {
  DRAFT: "Borrador",
  SENT: "Enviada",
  VIEWED: "Vista",
  ACCEPTED: "Aceptada",
  NOT_ADVANCED: "No avanzó",
  ON_HOLD: "En espera",
  EXPIRED: "Vencida",
};

export const STATUS_TONE: Record<EffectiveStatus, "muted" | "neutral" | "primary" | "accent" | "success" | "destructive" | "warning"> = {
  DRAFT: "muted",
  SENT: "primary",
  VIEWED: "accent",
  ACCEPTED: "success",
  NOT_ADVANCED: "destructive",
  ON_HOLD: "neutral",
  EXPIRED: "warning",
};

/** Estados que el vendedor marca a mano. */
export const MANUAL_STATUSES = ["ACCEPTED", "NOT_ADVANCED", "ON_HOLD", "SENT"] as const;
export type ManualStatus = (typeof MANUAL_STATUSES)[number];

// ─── Vencimiento ─────────────────────────────────────────────────────────────

export const DEFAULT_VALIDITY_DAYS = 7;

/** Validez de la cotización: el final del día, N días después. */
export function validUntilFrom(from: Date, days: number): Date {
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() + Math.max(1, Math.trunc(days)), 23, 59, 0);
  return d;
}

/** Fecha corta del cliente (dd/mm/aaaa, hora de Buenos Aires). */
export function quoteDate(d: Date): string {
  return d.toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Argentina/Buenos_Aires" });
}

/** Rótulo único de la validez (link, PDF, mail, WhatsApp y pantalla interna). */
export const VALIDITY_LABEL = "Validez de la cotización";

/** «Validez de la cotización: hasta el 25/12/2026». */
export function validityText(validUntil: Date): string {
  return `${VALIDITY_LABEL}: hasta el ${quoteDate(validUntil)}`;
}

/** Aviso cuando ya pasó la fecha. */
export function expiredText(validUntil: Date): string {
  return `Esta cotización venció el ${quoteDate(validUntil)}. Consultá los precios actualizados con tu vendedor.`;
}

/** En «Mis cotizaciones» y en la cotización completa el panel flotante sobra: ahí está todo. */
export function quoterPanelHiddenOn(pathname: string): boolean {
  return pathname === "/portal/cotizaciones" || pathname.startsWith("/portal/cotizaciones/");
}

// ─── Clientes: datos de contacto y duplicados ───────────────────────────────

export function normalizeEmail(raw: string | null | undefined): string | null {
  const v = (raw ?? "").trim().toLowerCase();
  return v || null;
}

/** Teléfono para comparar: el número de WhatsApp (549…) sin nada más. Menos de 8 dígitos no cuenta. */
export function phoneDigits(raw: string | null | undefined): string | null {
  const v = (raw ?? "").trim();
  if (!v) return null;
  const digits = toWhatsAppNumber(v);
  return digits.length >= 8 ? digits : null;
}

export function cuitDigits(raw: string | null | undefined): string | null {
  const d = normalizeCuit(raw ?? "");
  return d.length === 11 ? d : null;
}

export interface ContactCandidate {
  email?: string | null;
  whatsapp?: string | null;
  taxId?: string | null;
}

export interface ContactRow {
  id: string;
  email?: string | null;
  phone?: string | null;
  taxId?: string | null;
}

export type DuplicateReason = "cuit" | "email" | "phone";

/** Qué filas coinciden con el cliente nuevo y por qué (CUIT, mail o teléfono normalizados). */
export function matchDuplicates<T extends ContactRow>(candidate: ContactCandidate, rows: T[]): Array<{ row: T; reasons: DuplicateReason[] }> {
  const email = normalizeEmail(candidate.email);
  const phone = phoneDigits(candidate.whatsapp);
  const cuit = cuitDigits(candidate.taxId);
  const out: Array<{ row: T; reasons: DuplicateReason[] }> = [];
  for (const row of rows) {
    const reasons: DuplicateReason[] = [];
    if (cuit && cuitDigits(row.taxId) === cuit) reasons.push("cuit");
    if (email && normalizeEmail(row.email) === email) reasons.push("email");
    if (phone && phoneDigits(row.phone) === phone) reasons.push("phone");
    if (reasons.length) out.push({ row, reasons });
  }
  return out;
}

export const DUPLICATE_REASON_LABEL: Record<DuplicateReason, string> = {
  cuit: "el mismo CUIT",
  email: "el mismo mail",
  phone: "el mismo teléfono",
};

// ─── Condición del cliente en palabras simples ───────────────────────────────

export interface ClientRuleSummary {
  kind: "DISCOUNT" | "MARGIN";
  percent: number;
  /** GLOBAL/CLIENT = todo el catálogo; si no, el nombre de la marca o rubro. */
  target: string | null;
}

const pct = (n: number) => `${Number(n.toFixed(2)).toLocaleString("es-AR")} %`;

/** «10 % en Shure · 5 % general», «Precio especial» o «Precio de lista». */
export function conditionWords(rules: ClientRuleSummary[]): string {
  const discounts = rules.filter((r) => r.kind === "DISCOUNT" && r.percent > 0);
  if (discounts.length) {
    const sorted = [...discounts].sort((a, b) => (a.target === null ? 1 : 0) - (b.target === null ? 1 : 0) || b.percent - a.percent);
    const parts = sorted.slice(0, 3).map((r) => (r.target ? `${pct(r.percent)} en ${r.target}` : `${pct(r.percent)} general`));
    return sorted.length > 3 ? `${parts.join(" · ")} y más` : parts.join(" · ");
  }
  if (rules.some((r) => r.kind === "MARGIN")) return "Precio especial";
  return "Precio de lista";
}

/** Debajo del precio de una línea o tarjeta: de dónde sale ese precio. */
export function lineConditionLabel(input: { listPriceUsd: number; finalPriceUsd: number; discountPercent: number; clientName: string | null; clientRule: boolean }): string {
  if (!input.clientName) return "Precio de lista";
  if (input.clientRule && input.discountPercent > 0) return `Con ${pct(input.discountPercent)} de ${input.clientName}`;
  if (input.finalPriceUsd + 0.005 < input.listPriceUsd) return `Precio especial de ${input.clientName}`;
  if (input.discountPercent > 0) return `Con ${pct(input.discountPercent)} de descuento`;
  return "Precio de lista (sin descuento)";
}

/**
 * Línea discreta debajo del precio (tarjetas y ficha) con el Cotizador
 * prendido: «Precio de QA Hotel · 10 % en Crestron».
 */
export function cardConditionLabel(input: { listPriceUsd: number; finalPriceUsd: number; discountPercent: number; clientName: string | null; clientRule: boolean; brandName: string | null }): string {
  if (!input.clientName) return "Precio de lista";
  const of = `Precio de ${input.clientName}`;
  if (input.clientRule && input.discountPercent > 0) return `${of} · ${pct(input.discountPercent)} ${input.brandName ? `en ${input.brandName}` : "de descuento"}`;
  if (input.finalPriceUsd + 0.005 < input.listPriceUsd) return `Precio especial de ${input.clientName}`;
  return `${of} · sin descuento`;
}

// ─── WhatsApp ────────────────────────────────────────────────────────────────

export function formatUsdPlain(n: number): string {
  return `USD ${n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Texto que se manda por WhatsApp: corto, con el total + IVA y el link. */
export function whatsappMessage(input: { number: string; contactName?: string | null; totalUsd: number; validUntil: Date | null; url: string; sellerName?: string | null }): string {
  const hello = input.contactName?.trim() ? `Hola ${input.contactName.trim().split(/\s+/)[0]}` : "Hola";
  const until = input.validUntil ? ` ${validityText(input.validUntil)}.` : "";
  const sign = input.sellerName?.trim() ? `\n\n${input.sellerName.trim()} · SOUNDTEC` : "\n\nSOUNDTEC";
  return `${hello}, te paso la cotización ${input.number} de SOUNDTEC: ${formatUsdPlain(input.totalUsd)} + IVA.${until}\n\nLa ves acá: ${input.url}${sign}`;
}

export function whatsappLink(phone: string | null | undefined, text: string): string {
  const digits = phone ? toWhatsAppNumber(phone) : "";
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

// ─── Permisos ────────────────────────────────────────────────────────────────

export interface QuoterViewer {
  id: string;
  isAdmin: boolean;
  /** Usuarios que supervisa por su rol («Supervisa a»). */
  supervisedIds?: readonly string[];
}

const supervises = (viewer: QuoterViewer, userId: string | null | undefined): boolean => Boolean(userId && viewer.supervisedIds?.includes(userId));

/**
 * La ve un admin, quien la tiene (ownerId), quien la armó (aunque la haya
 * asignado a otro), quien participa (revisor o a quien se le pidió un
 * descuento) y quien supervisa a quien la tiene o la armó.
 */
export function canAccessQuote(viewer: QuoterViewer, quote: { ownerId: string; createdById?: string | null }, participantIds: ReadonlyArray<string | null | undefined> = []): boolean {
  return (
    viewer.isAdmin ||
    quote.ownerId === viewer.id ||
    quote.createdById === viewer.id ||
    participantIds.includes(viewer.id) ||
    supervises(viewer, quote.ownerId) ||
    supervises(viewer, quote.createdById)
  );
}

/** La gestiona (seguimiento, asignar, estado): un admin, quien la tiene o quien supervisa a quien la tiene. */
export function canManageQuote(viewer: QuoterViewer, quote: { ownerId: string }): boolean {
  return viewer.isAdmin || quote.ownerId === viewer.id || supervises(viewer, quote.ownerId);
}

/**
 * ¿Puede resolver este pedido de descuento? Un admin cualquiera; si no, con
 * «Aprobar descuentos»: el pedido que le hicieron a él, o uno «a cualquier
 * administrador» de alguien que supervisa. Nunca uno que le pidieron a otra persona.
 */
export function canDecideDiscountRequest(viewer: QuoterViewer & { approver: boolean }, request: { assigneeId: string | null; requestedById: string }): boolean {
  if (viewer.isAdmin) return true;
  if (!viewer.approver) return false;
  if (request.assigneeId === viewer.id) return true;
  return request.assigneeId === null && supervises(viewer, request.requestedById);
}

/** Se puede editar mientras no esté aceptada. */
export function isEditable(status: CotizadorStatusKey): boolean {
  return status !== "ACCEPTED";
}

// ─── Tiempo relativo ─────────────────────────────────────────────────────────

/** «hace 5 min», «hace 2 h», «ayer», «hace 3 días», o la fecha. */
export function timeAgo(when: Date, now: Date = new Date()): string {
  const ms = now.getTime() - when.getTime();
  const min = Math.floor(ms / 60_000);
  if (min < 1) return "recién";
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.floor(h / 24);
  if (d === 1) return "ayer";
  if (d < 7) return `hace ${d} días`;
  return when.toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "2-digit", timeZone: "America/Argentina/Buenos_Aires" });
}

/** Usa el Cotizador: equipo SOUNDTEC (no clientes) con «Usar el Cotizador» y precios de venta. */
export function quoterAllowed(user: { role: string }, permissions: Permissions): boolean {
  return isPanelRole(user.role) && permissionsHave(permissions, "quick_quotes.use") && canSeeSalePrices(permissions);
}

// ─── Seguimiento ─────────────────────────────────────────────────────────────

export const FOLLOW_UP_CHANNELS = { call: "Llamada", whatsapp: "WhatsApp", mail: "Mail", visit: "Visita", other: "Otro" } as const;
export type FollowUpChannel = keyof typeof FOLLOW_UP_CHANNELS;

/** ¿Toca recontactar? «overdue» si la fecha ya pasó, «today» si es hoy (hora de Buenos Aires). */
export function contactDue(nextContactAt: Date | null | undefined, now: Date = new Date()): "overdue" | "today" | null {
  if (!nextContactAt) return null;
  const day = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });
  const next = day(nextContactAt);
  const today = day(now);
  if (next < today) return "overdue";
  if (next === today) return "today";
  return null;
}

/** Final del día de hoy en Buenos Aires (para «Para recontactar»: próximo contacto hoy o antes). */
export function endOfTodayBuenosAires(now: Date = new Date()): Date {
  const today = now.toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });
  return new Date(`${today}T23:59:59.999-03:00`);
}

/** «2026-12-20» (input date) → fin de ese día en Buenos Aires; vacío → null. */
export function dateInputToDate(value: string | null | undefined, time: "start" | "end" = "end"): Date | null {
  const v = (value ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  return new Date(`${v}T${time === "end" ? "23:59:00" : "09:00:00"}-03:00`);
}

/** Aprueba descuentos del Cotizador: un admin, o quien usa el Cotizador con «Aprobar descuentos del Cotizador». */
export function canApproveDiscounts(user: { role: string }, permissions: Permissions): boolean {
  if (isAdminRole(user.role)) return true;
  return quoterAllowed(user, permissions) && permissionsHave(permissions, "quick_quotes.approve_discounts");
}

// ─── Orden de las líneas ─────────────────────────────────────────────────────

/** Nuevo orden de las líneas al mover una a la posición `toIndex` (0 = primera). Devuelve una lista nueva. */
export function moveInOrder(ids: readonly string[], id: string, toIndex: number): string[] {
  const from = ids.indexOf(id);
  if (from < 0) return [...ids];
  const target = Math.max(0, Math.min(ids.length - 1, Math.trunc(toIndex)));
  const rest = ids.filter((x) => x !== id);
  return [...rest.slice(0, target), id, ...rest.slice(target)];
}
