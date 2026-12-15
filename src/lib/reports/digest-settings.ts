/**
 * Configuración del resumen por mail de Reportes y del aviso de productos
 * nuevos (AdminSetting «reports.digest», un JSON). Puro: lectura tolerante,
 * valores por defecto, cuándo toca mandar y a quién.
 */
import { DAY_MS } from "@/lib/dashboard/periods";
import { parseRecipientList } from "@/lib/mail/transactional/envelope";

export type DigestFrequency = "weekly" | "daily" | "off";

export const DIGEST_SECTIONS = [
  { key: "new_detected", label: "Nuevos detectados para aprobar", hint: "Productos que publica el fabricante y no están en el sistema, por marca.", defaultOn: true },
  { key: "price_changes", label: "Cambios de costo de proveedores", hint: "Subas y bajas que aplicaron las sincronizaciones, con las más grandes.", defaultOn: true },
  { key: "no_results", label: "Búsquedas sin resultados", hint: "Lo que buscaron en el catálogo y no encontraron: qué falta cargar.", defaultOn: true },
  { key: "account_requests", label: "Solicitudes de cuenta pendientes", hint: "Con cuántos días llevan esperando.", defaultOn: true },
  { key: "stock", label: "Cambios de stock", hint: "Productos que quedaron sin stock o volvieron.", defaultOn: false },
  { key: "sync_problems", label: "Sincronizaciones con problemas", hint: "Corridas que fallaron y fuentes atrasadas.", defaultOn: false },
  { key: "price_reviews", label: "Revisiones de precio y costos en cero", hint: "Cambios de precio esperando «Aplicar» y productos activos con costo 0.", defaultOn: false },
  { key: "clients", label: "Clientes más activos y lo más visto", hint: "Empresas con más movimiento en el portal y productos más vistos.", defaultOn: false },
  { key: "sales", label: "Cotizaciones por vendedor y pedidos", hint: "Creadas y emitidas por vendedor, pedidos y consultas del portal.", defaultOn: false },
  { key: "mail_health", label: "Mails que no salieron", hint: "Envíos del portal que fallaron en el período.", defaultOn: false },
] as const;

export type DigestSection = (typeof DIGEST_SECTIONS)[number]["key"];

export type DigestSettings = {
  frequency: DigestFrequency;
  sections: DigestSection[];
  /** Usuarios del equipo que lo reciben. null = los SUPER_ADMIN activos (por defecto). */
  userIds: string[] | null;
  /** Mails sueltos además de los usuarios. */
  extraEmails: string[];
  /** Mail apenas una sincronización detecta productos nuevos. */
  instantNew: boolean;
};

export const DIGEST_SETTING_KEY = "reports.digest";
/** Período ya mandado («semanal:2026-12-14»): reserva para no mandar dos veces. */
export const DIGEST_SENT_KEY = "reports.digest.sent";
/** Estado del aviso de productos nuevos: último envío y códigos ya avisados. */
export const NOTICE_STATE_KEY = "reports.notice.state";

const SECTION_KEYS = new Set<string>(DIGEST_SECTIONS.map((s) => s.key));

export const DEFAULT_DIGEST_SETTINGS: DigestSettings = {
  frequency: "weekly",
  sections: DIGEST_SECTIONS.filter((s) => s.defaultOn).map((s) => s.key),
  userIds: null,
  extraEmails: [],
  instantNew: true,
};

export function parseDigestSettings(raw: string | null | undefined): DigestSettings {
  if (!raw?.trim()) return { ...DEFAULT_DIGEST_SETTINGS };
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return { ...DEFAULT_DIGEST_SETTINGS };
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return { ...DEFAULT_DIGEST_SETTINGS };
  const obj = value as Record<string, unknown>;
  const frequency: DigestFrequency = obj.frequency === "daily" || obj.frequency === "off" || obj.frequency === "weekly" ? obj.frequency : DEFAULT_DIGEST_SETTINGS.frequency;
  const sections = Array.isArray(obj.sections)
    ? (obj.sections.filter((s): s is DigestSection => typeof s === "string" && SECTION_KEYS.has(s)))
    : DEFAULT_DIGEST_SETTINGS.sections;
  const userIds = Array.isArray(obj.userIds) ? obj.userIds.filter((id): id is string => typeof id === "string" && id.length > 0).slice(0, 50) : null;
  const extraEmails = parseRecipientList(Array.isArray(obj.extraEmails) ? obj.extraEmails.join(",") : typeof obj.extraEmails === "string" ? obj.extraEmails : "");
  return {
    frequency,
    sections: Array.from(new Set(sections)),
    userIds,
    extraEmails,
    instantNew: typeof obj.instantNew === "boolean" ? obj.instantNew : DEFAULT_DIGEST_SETTINGS.instantNew,
  };
}

export function serializeDigestSettings(settings: DigestSettings): string {
  return JSON.stringify(settings);
}

export type StaffRecipient = { id: string; email: string | null; role: string; isActive: boolean };

/** Mails de destino: los usuarios elegidos (o los SUPER_ADMIN) activos, más los sueltos. Sin repetidos. */
export function resolveRecipients(settings: Pick<DigestSettings, "userIds" | "extraEmails">, staff: StaffRecipient[]): string[] {
  const chosen = settings.userIds === null ? staff.filter((u) => u.role === "SUPER_ADMIN") : staff.filter((u) => settings.userIds!.includes(u.id));
  const emails = chosen.filter((u) => u.isActive && u.email).map((u) => u.email!);
  return parseRecipientList([...emails, ...settings.extraEmails].join(","));
}

// ── Cuándo toca ──────────────────────────────────────────────────────────────

const ART_OFFSET_MS = 3 * 3_600_000;
/** Hora (Buenos Aires) desde la que sale el resumen. */
export const DIGEST_HOUR = 9;

export type DigestDue = { periodKey: string; from: Date; to: Date; label: string };

/**
 * Si a esta hora corresponde mandar el resumen: semanal los lunes desde las
 * 9 h, diario de lunes a viernes desde las 9 h (el del lunes cubre el fin de
 * semana). `periodKey` identifica el envío para no repetirlo.
 */
export function digestDue(frequency: DigestFrequency, now: Date): DigestDue | null {
  if (frequency === "off") return null;
  const art = new Date(now.getTime() - ART_OFFSET_MS);
  const weekday = art.getUTCDay(); // 0 = domingo
  if (art.getUTCHours() < DIGEST_HOUR) return null;
  const day = art.toISOString().slice(0, 10);
  const nineAm = new Date(Date.UTC(art.getUTCFullYear(), art.getUTCMonth(), art.getUTCDate(), DIGEST_HOUR) + ART_OFFSET_MS);
  if (frequency === "weekly") {
    if (weekday !== 1) return null;
    return { periodKey: `semanal:${day}`, from: new Date(nineAm.getTime() - 7 * DAY_MS), to: now, label: "la semana" };
  }
  if (weekday === 0 || weekday === 6) return null;
  const days = weekday === 1 ? 3 : 1;
  return { periodKey: `diario:${day}`, from: new Date(nineAm.getTime() - days * DAY_MS), to: now, label: weekday === 1 ? "desde el viernes" : "las últimas 24 horas" };
}
