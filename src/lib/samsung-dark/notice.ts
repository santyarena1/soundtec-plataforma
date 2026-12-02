/**
 * Aviso para quien ve el sitio con el modo oscuro de Samsung Internet.
 * Ese navegador oscurece la página aunque el sitio pida «solo claro» y no hay CSS que lo evite
 * (oscurece después de aplicar los filtros). Lo único que queda es avisarle al usuario.
 * Acá va la lógica pura; el componente solo junta los datos del navegador.
 */

export const SAMSUNG_NOTICE_STORAGE_KEY = "st-samsung-aviso-cerrado";
/** Días que el aviso queda cerrado después de tocar «Entendido». */
export const SAMSUNG_NOTICE_SNOOZE_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/** SVG blanco de 1×1: si al dibujarlo en un canvas no sale blanco, el navegador está oscureciendo. */
export const WHITE_PIXEL_SVG =
  "data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMSIgaGVpZ2h0PSIxIiB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciPjxyZWN0IHdpZHRoPSIxIiBoZWlnaHQ9IjEiIGZpbGw9IndoaXRlIi8+PC9zdmc+";

export function isSamsungInternet(userAgent: string | null | undefined): boolean {
  return /SamsungBrowser/i.test(userAgent ?? "");
}

/** El píxel blanco salió más oscuro: algún canal por debajo de 250. */
export function isDarkenedPixel(rgb: ArrayLike<number> | null | undefined): boolean {
  if (!rgb || rgb.length < 3) return false;
  for (let i = 0; i < 3; i++) {
    const v = Number(rgb[i]);
    if (!Number.isFinite(v)) return false;
    if (v < 250) return true;
  }
  return false;
}

/** Lee la fecha de cierre guardada (ISO). Cualquier cosa rara cuenta como «nunca se cerró». */
export function parseDismissedAt(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const t = Date.parse(raw);
  return Number.isFinite(t) ? t : null;
}

export function isSnoozed(dismissedAt: number | null, now: number): boolean {
  if (dismissedAt === null) return false;
  // Fecha en el futuro (reloj cambiado): no la respetamos para no esconder el aviso para siempre.
  if (dismissedAt > now) return false;
  return now - dismissedAt < SAMSUNG_NOTICE_SNOOZE_DAYS * DAY_MS;
}

export function shouldShowSamsungNotice(input: {
  userAgent: string | null | undefined;
  darkened: boolean;
  dismissedAtRaw: string | null | undefined;
  now: number;
}): boolean {
  if (!isSamsungInternet(input.userAgent)) return false;
  if (!input.darkened) return false;
  return !isSnoozed(parseDismissedAt(input.dismissedAtRaw), input.now);
}

/** Desde la franja (o los bordes del celular) hasta lo que haya fijo abajo, en px. */
export const NOTICE_GAP_PX = 8;

/** Hasta cuántos px del borde de abajo una barra cuenta como «pegada abajo». */
const BOTTOM_ANCHOR_TOLERANCE_PX = 32;

/**
 * Cuánto ocupan desde abajo las barras fijas visibles (alto de ventana menos su borde de arriba).
 * Solo cuentan las que terminan pegadas al borde de abajo: una barra de arriba no empuja la franja.
 */
export function bottomOffsetFrom(viewportHeight: number, bars: Array<{ top: number; bottom: number }>): number {
  let max = 0;
  for (const { top, bottom } of bars) {
    if (!Number.isFinite(top) || !Number.isFinite(bottom)) continue;
    if (bottom < viewportHeight - BOTTOM_ANCHOR_TOLERANCE_PX || top >= viewportHeight) continue;
    max = Math.max(max, viewportHeight - top);
  }
  return Math.round(max) + NOTICE_GAP_PX;
}
