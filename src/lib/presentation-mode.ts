/**
 * «Ocultar precios para mostrar a tus clientes» (modo presentación): un
 * cliente del portal (un integrador) le muestra el catálogo a SU cliente sin
 * precios, sin stock, sin condiciones comerciales y sin la marca SOUNDTEC.
 *
 * Mientras está prendido, este navegador queda trabado en el catálogo público
 * (/catalogo, que nunca recibe precios del servidor) con un encabezado neutro.
 * Para salir hay que poner el PIN de 4 números elegido al activarlo (o la
 * contraseña de la cuenta, si se lo olvidó).
 *
 * Funciones puras (sin next/headers): las usa también el middleware.
 */

export const PRESENTATION_COOKIE = "st_presentacion";
/**
 * 90 días: queda puesto hasta que se sale con el PIN. Si venciera solo a las
 * pocas horas, la tablet que quedó en el showroom volvería a mostrar precios.
 */
export const PRESENTATION_MAX_AGE = 90 * 24 * 60 * 60;
/** Intentos para salir antes de esperar (PIN de 4 números: 10.000 combinaciones). */
export const PRESENTATION_EXIT_ATTEMPTS = 6;
export const PRESENTATION_EXIT_WINDOW_MS = 15 * 60 * 1000;

const PIN_RE = /^\d{4}$/;

/** El PIN son exactamente 4 números. */
export function isValidPin(pin: string): boolean {
  return PIN_RE.test(pin);
}

/** PINs que cualquiera adivina: se rechazan al elegirlo. */
export function isWeakPin(pin: string): boolean {
  if (!isValidPin(pin)) return true;
  if (/^(\d)\1{3}$/.test(pin)) return true; // 0000, 1111…
  const digits = pin.split("").map(Number);
  const up = digits.every((d, i) => i === 0 || d === digits[i - 1] + 1);
  const down = digits.every((d, i) => i === 0 || d === digits[i - 1] - 1);
  return up || down; // 1234, 4321…
}

/** Mensaje para el formulario de activar, o null si el PIN sirve. */
export function pinChoiceError(pin: string, repeat: string): string | null {
  if (!isValidPin(pin)) return "El PIN tiene que tener 4 números.";
  if (isWeakPin(pin)) return "Ese PIN es muy fácil de adivinar. Elegí otro (no 1234 ni 1111).";
  if (pin !== repeat) return "Los dos PIN no coinciden. Escribilos de nuevo.";
  return null;
}

export interface PresentationState {
  /** Quién lo prendió (para el límite de intentos y la contraseña de respaldo). */
  userId: string;
  /** PIN cifrado con bcrypt: la cookie es httpOnly, nunca se lee desde la página. */
  pinHash: string;
}

/** Valor de la cookie: JSON en base64url. */
export function encodePresentationCookie(state: PresentationState): string {
  const json = JSON.stringify({ u: state.userId, h: state.pinHash });
  return toBase64Url(json);
}

/** null si la cookie falta o no se puede leer. */
export function decodePresentationCookie(value: string | undefined | null): PresentationState | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(fromBase64Url(value)) as { u?: unknown; h?: unknown };
    if (typeof parsed.u !== "string" || typeof parsed.h !== "string" || !parsed.u || !parsed.h) return null;
    return { userId: parsed.u, pinHash: parsed.h };
  } catch {
    return null;
  }
}

/**
 * Con el modo prendido, adónde mandar una dirección que no es del catálogo
 * neutro. null = se puede ver tal cual (el catálogo /catalogo y sus fichas).
 * El portal se traduce a su equivalente sin precios; todo lo demás (inicio,
 * panel, login, Expo…) va al catálogo.
 */
export function presentationRedirect(pathname: string, search: string): string | null {
  if (pathname === "/catalogo" || pathname.startsWith("/catalogo/")) return null;
  const product = pathname.match(/^\/portal\/products\/([^/]+)\/?$/);
  if (product) return `/catalogo/${product[1]}`;
  if (/^\/portal\/products\/?$/.test(pathname)) return `/catalogo${search}`;
  if (/^\/portal\/comparar\/?$/.test(pathname)) return `/catalogo/comparar${search}`;
  return "/catalogo";
}

// btoa/atob existen en Node 16+ y en el Edge runtime del middleware.
function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(value: string): string {
  const b64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/** Al salir: la misma pantalla, pero en el portal con precios. */
export function portalPathAfterExit(pathname: string, search: string): string {
  if (/^\/catalogo\/comparar\/?$/.test(pathname)) return `/portal/comparar${search}`;
  const product = pathname.match(/^\/catalogo\/([^/]+)\/?$/);
  if (product) return `/portal/products/${product[1]}`;
  if (/^\/catalogo\/?$/.test(pathname)) return `/portal/products${search}`;
  return "/portal/products";
}

/** Filtros del portal que delatan condiciones comerciales (etiquetas, descuento, precio, favoritos). */
const COMMERCIAL_PARAMS = ["label", "tag", "discount", "fav", "minPrice", "maxPrice"];

/**
 * Al pasar del portal al catálogo neutro la URL puede traer filtros
 * comerciales (?tag=liquidacion, ?discount=1, ?sort=price_asc…): se sacan.
 * Devuelve la dirección limpia, o null si no había nada que sacar.
 */
export function withoutCommercialParams(basePath: string, params: Record<string, string | string[] | undefined>): string | null {
  const next = new URLSearchParams();
  let changed = false;
  for (const [key, value] of Object.entries(params)) {
    if (value == null) continue;
    const values = Array.isArray(value) ? value : [value];
    if (COMMERCIAL_PARAMS.includes(key) || (key === "sort" && values.some((v) => v.startsWith("price")))) {
      changed = true;
      continue;
    }
    for (const v of values) next.append(key, v);
  }
  if (!changed) return null;
  const query = next.toString();
  return query ? `${basePath}?${query}` : basePath;
}
