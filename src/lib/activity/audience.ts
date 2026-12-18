/**
 * Actividad del portal (búsquedas y fichas vistas): quién cuenta y cómo se
 * filtra. Puro (sin base ni cookies): lo usan src/server/activity/* y los
 * rankings del inicio del panel y de Reportes, y lo prueban los tests.
 */

/** Quién hizo la búsqueda o miró la ficha. */
export type Audience = "client" | "staff" | "visitor";

/** Filtro de los rankings. «todos» es el de entrada. */
export type AudienceFilter = "todos" | "clientes" | "equipo" | "visitantes";

export const AUDIENCE_FILTERS: ReadonlyArray<{ value: AudienceFilter; label: string; audience: Audience | null }> = [
  { value: "todos", label: "Todos", audience: null },
  { value: "clientes", label: "Clientes", audience: "client" },
  { value: "equipo", label: "Equipo SOUNDTEC", audience: "staff" },
  { value: "visitantes", label: "Visitantes sin cuenta", audience: "visitor" },
];

/** Lee ?quien=…; lo que no se entiende es «todos». */
export function parseAudienceFilter(value: string | string[] | undefined | null): AudienceFilter {
  const raw = Array.isArray(value) ? value[0] : value;
  return AUDIENCE_FILTERS.some((f) => f.value === raw) ? (raw as AudienceFilter) : "todos";
}

/** La audiencia que filtra (null = todas). */
export function audienceOf(filter: AudienceFilter): Audience | null {
  return AUDIENCE_FILTERS.find((f) => f.value === filter)?.audience ?? null;
}

export function audienceFilterLabel(filter: AudienceFilter): string {
  return AUDIENCE_FILTERS.find((f) => f.value === filter)?.label ?? "Todos";
}

/**
 * Desde cuándo se registra todo el portal (todas las pantallas y todos los
 * usuarios, desde el navegador). Antes: solo clientes y visitantes en el
 * catálogo y el portal, sin el equipo, y las fichas con mucho tráfico de bots.
 * 18/12/2026 00:00 de Buenos Aires.
 */
export const TRACKING_COMPLETE_SINCE = new Date("2026-12-18T03:00:00.000Z");

/** El período arranca antes del registro completo: hay que avisarlo en el bloque. */
export function isPartialPeriod(from: Date): boolean {
  return from.getTime() < TRACKING_COMPLETE_SINCE.getTime();
}

/** Arma el link con el período y el filtro de personas (lo que queda por defecto no va en la URL). */
export function activityHref(basePath: string, period: { kind: string; fromInput?: string; toInput?: string }, audience: AudienceFilter, anchor?: string): string {
  const qs = new URLSearchParams();
  if (period.kind === "30") qs.set("periodo", "30");
  if (period.kind === "custom") {
    qs.set("periodo", "custom");
    if (period.fromInput) qs.set("desde", period.fromInput);
    if (period.toInput) qs.set("hasta", period.toInput);
  }
  if (audience !== "todos") qs.set("quien", audience);
  const query = qs.toString();
  return `${basePath}${query ? `?${query}` : ""}${anchor ? `#${anchor}` : ""}`;
}

// ── Quién es ─────────────────────────────────────────────────────────────────

/**
 * Bots de buscadores, vistas previas de links (WhatsApp, Slack, Telegram…),
 * navegadores automatizados y scripts. Une el patrón del middleware
 * (isPreviewBot) con el del catálogo (isCrawlerUserAgent) y suma los sin cabeza.
 */
const AUTOMATED_UA =
  /bot\b|bot\/|crawler|spider|crawling|slurp|bingpreview|facebookexternalhit|facebot|whatsapp|twitterbot|linkedinbot|slackbot|slack-imgproxy|telegrambot|discordbot|skypeuripreview|pinterest|redditbot|applebot|embedly|iframely|vkshare|google-inspectiontool|googlebot|bingbot|headlesschrome|phantomjs|lighthouse|pagespeed|gtmetrix|puppeteer|playwright|selenium|python-requests|python-urllib|aiohttp|httpx|curl\/|wget\/|go-http-client|node-fetch|undici|axios\/|okhttp|java\/|libwww|scrapy|preview/i;

/** Sin user agent también es automático: un navegador siempre manda uno. */
export function isAutomatedUserAgent(userAgent: string | null | undefined): boolean {
  if (!userAgent || !userAgent.trim()) return true;
  return AUTOMATED_UA.test(userAgent);
}

/** Usuarios de prueba (E2E / QA): dominio .test o los mails QA_* del entorno. */
export function isQaEmail(email: string | null | undefined, extra: ReadonlyArray<string | undefined> = []): boolean {
  const e = (email ?? "").trim().toLowerCase();
  if (!e) return false;
  if (e.endsWith(".test") || e.endsWith(".invalid") || e.endsWith(".example")) return true;
  return extra.some((x) => !!x && x.trim().toLowerCase() === e);
}

/**
 * Clasifica a quien mira. null = no se registra (usuario de prueba).
 * - Modo catálogo (un vendedor mostrándole el catálogo a alguien): visitante.
 * - CLIENT: cliente. ADMIN, SUPER_ADMIN y STAFF: equipo. Sin sesión: visitante.
 */
export function classifyAudience(input: { role?: string | null; email?: string | null; catalogMode?: boolean; qaEmails?: ReadonlyArray<string | undefined> }): Audience | null {
  if (input.role && isQaEmail(input.email, input.qaEmails)) return null;
  if (input.catalogMode) return "visitor";
  if (!input.role) return "visitor";
  return input.role === "CLIENT" ? "client" : "staff";
}

// ── Deduplicación ────────────────────────────────────────────────────────────

/** Misma persona abriendo la misma ficha dentro de esta ventana: una sola vista. */
export const VIEW_DEDUPE_MS = 30 * 60_000;
/** Tope de fichas por persona por hora: más que esto es un script recorriendo el catálogo. */
export const VIEWS_MAX_PER_HOUR = 120;

/** ¿Cuenta como vista nueva? previousAt = la última vista de esa persona a esa ficha. */
export function shouldCountView(previousAt: Date | null, now: Date, viewsLastHour = 0): boolean {
  if (viewsLastHour >= VIEWS_MAX_PER_HOUR) return false;
  if (!previousAt) return true;
  const elapsed = now.getTime() - previousAt.getTime();
  return elapsed < 0 || elapsed >= VIEW_DEDUPE_MS;
}

/**
 * Respuestas de charla al asistente («mostrame más», «todas», «gracias»): no
 * son una búsqueda de producto. Recibe el texto ya normalizado.
 */
const ASSISTANT_FILLER =
  /^(si|no|ok|okey|dale|listo|bueno|gracias|muchas gracias|hola|buenas|buen dia|buenas tardes|chau|todas?|todos?|mas|ver mas|mostrame mas|mostra mas|algo mas|otra|otro|otras|otros|cual|cuales|cuanto|y|perfecto|genial|ninguna|ninguno)$/;

export function isAssistantFiller(normalizedQuery: string): boolean {
  return ASSISTANT_FILLER.test(normalizedQuery.trim());
}

// ── Dónde ────────────────────────────────────────────────────────────────────

export const VIEW_SURFACES = ["catalogo", "portal", "cotizacion"] as const;
export type ViewSurface = (typeof VIEW_SURFACES)[number];
export const SEARCH_SURFACES = ["catalogo", "portal", "asistente", "lista"] as const;
export type SearchSurface = (typeof SEARCH_SURFACES)[number];

const SURFACE_LABELS: Record<string, string> = {
  catalogo: "catálogo público",
  portal: "portal",
  asistente: "Soundtec AI",
  lista: "lista compartida",
  cotizacion: "link de cotización",
};

export function surfaceLabel(surface: string): string {
  return SURFACE_LABELS[surface] ?? surface;
}
