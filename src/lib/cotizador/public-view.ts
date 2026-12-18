/**
 * Lo que ve el cliente desde el link de la cotización (y la ficha de cada
 * producto dentro del link). Funciones puras: arman el contacto del vendedor,
 * la ficha pública del producto con una lista cerrada de campos y el control
 * de que nada interno (costos, márgenes, reglas, stock, proveedores) se cuele.
 */
import { toWhatsAppNumber } from "@/lib/expo/whatsapp";

/** El teléfono fijo de SOUNDTEC: no tiene WhatsApp. */
const SOUNDTEC_LANDLINE_DIGITS = "1145860400";

/** Celular del vendedor en el formato de wa.me (549…, sin + ni espacios); null si no tiene o es el fijo de SOUNDTEC. */
export function sellerWhatsAppNumber(phone: string | null | undefined): string | null {
  const raw = (phone ?? "").trim();
  if (!raw) return null;
  const digits = toWhatsAppNumber(raw);
  if (digits.length < 11 || digits.endsWith(SOUNDTEC_LANDLINE_DIGITS)) return null;
  return digits;
}

/** WhatsApp del vendedor con el mensaje armado («Hola Ana, te escribo por la cotización COTR-0010»); null si no tiene celular. */
export function sellerWhatsAppHref(phone: string | null | undefined, quoteNumber: string, sellerName?: string | null): string | null {
  const digits = sellerWhatsAppNumber(phone);
  if (!digits) return null;
  const first = (sellerName ?? "").trim().split(/\s+/)[0];
  const text = `Hola${first ? ` ${first}` : ""}, te escribo por la cotización ${quoteNumber}`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

/** «+54 9 11 5555-0101» para mostrar (celulares de Argentina); otro número, «+» y los dígitos. */
export function whatsAppDisplay(digits: string | null): string | null {
  if (!digits) return null;
  if (digits.startsWith("549") && digits.length === 13) {
    const rest = digits.slice(3);
    // Buenos Aires (11) tiene 2 dígitos de área; el resto se muestra con 3 (los más comunes).
    const area = rest.startsWith("11") ? 2 : 3;
    const local = rest.slice(area);
    return `+54 9 ${rest.slice(0, area)} ${local.slice(0, local.length - 4)}-${local.slice(-4)}`;
  }
  return `+${digits}`;
}

/** Mail al vendedor con el asunto de la cotización. */
export function sellerMailHref(email: string, quoteNumber: string): string {
  return `mailto:${email}?subject=${encodeURIComponent(`Cotización ${quoteNumber}`)}`;
}

/** Texto corto para la tabla: corta en la última palabra entera. */
export function briefText(text: string | null | undefined, max = 140): string | null {
  const clean = (text ?? "").replace(/\s+/g, " ").trim();
  if (!clean) return null;
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[\s,.;:–-]+$/, "")}…`;
}

/** Fotos del producto sin repetir, con la de la cotización primero. */
export function lineImages(cover: string | null | undefined, gallery: Array<string | null | undefined>, max = 20): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const url of [cover, ...gallery]) {
    const value = (url ?? "").trim();
    if (!value || seen.has(value)) continue;
    seen.add(value);
    out.push(value);
    if (out.length >= max) break;
  }
  return out;
}

// ─── Ficha pública dentro del link ──────────────────────────────────────────

/** Campos del producto que puede leer la ficha del link (nada más sale de la base). */
export const PUBLIC_SHEET_SELECT = {
  id: true,
  isActive: true,
  categoryId: true,
  normalizedName: true,
  modelNumber: true,
  originalName: true,
  shortDescription: true,
  longDescription: true,
  keyFeatures: true,
  translatedAt: true,
  specifications: true,
  documents: true,
  badges: true,
  videoUrl: true,
  widthCm: true,
  heightCm: true,
  depthCm: true,
  weight: true,
  manufacturerItem: true,
  productLine: true,
  isCrestronHomeCompatible: true,
} as const;

type Num = number | { toString(): string } | null;

export interface PublicSheetSource {
  id: string;
  normalizedName: string | null;
  modelNumber: string | null;
  originalName: string | null;
  shortDescription: string | null;
  longDescription: string | null;
  keyFeatures: unknown;
  translatedAt: Date | null;
  specifications: unknown;
  documents: unknown;
  badges: unknown;
  videoUrl: string | null;
  widthCm: Num;
  heightCm: Num;
  depthCm: Num;
  weight: Num;
  manufacturerItem: string | null;
  productLine: string | null;
  isCrestronHomeCompatible: boolean;
  brand: { name: string } | null;
  category: { name: string } | null;
  images: Array<{ url: string; alt: string | null }>;
}

export interface PublicSheet {
  id: string;
  title: string;
  subtitle: string | null;
  brand: string | null;
  category: string | null;
  model: string | null;
  images: Array<{ url: string; alt: string }>;
  longDescription: string | null;
  keyFeatures: string[];
  translated: boolean;
  specifications: unknown;
  documents: unknown;
  badges: unknown;
  videoUrl: string | null;
  widthCm: number | null;
  heightCm: number | null;
  depthCm: number | null;
  weight: number | null;
  manufacturerItem: string | null;
  productLine: string | null;
  isCrestronHomeCompatible: boolean;
}

const text = (v: string | null | undefined) => (v ?? "").trim() || null;
const num = (v: Num) => (v == null ? null : Number(v.toString()));

/** Arma la ficha con una lista cerrada de campos: si mañana el producto suma un costo, acá no aparece. */
export function toPublicSheet(p: PublicSheetSource): PublicSheet {
  const title = text(p.normalizedName) ?? text(p.modelNumber) ?? text(p.originalName) ?? "Producto";
  const subtitle = [p.shortDescription, p.originalName].map(text).find((t) => t && t.toLowerCase() !== title.toLowerCase()) ?? null;
  const model = text(p.modelNumber);
  return {
    id: p.id,
    title,
    subtitle,
    brand: p.brand?.name ?? null,
    category: p.category?.name ?? null,
    model: model && model.toLowerCase() !== title.toLowerCase() ? model : null,
    images: p.images.filter((i) => text(i.url)).map((i) => ({ url: i.url, alt: text(i.alt) ?? title })),
    longDescription: text(p.longDescription),
    keyFeatures: Array.isArray(p.keyFeatures) ? p.keyFeatures.filter((f): f is string => typeof f === "string" && f.trim().length > 0) : [],
    translated: Boolean(p.translatedAt),
    specifications: p.specifications ?? null,
    documents: p.documents ?? null,
    badges: p.badges ?? null,
    videoUrl: text(p.videoUrl),
    widthCm: num(p.widthCm),
    heightCm: num(p.heightCm),
    depthCm: num(p.depthCm),
    weight: num(p.weight),
    manufacturerItem: text(p.manufacturerItem),
    productLine: text(p.productLine),
    isCrestronHomeCompatible: p.isCrestronHomeCompatible,
  };
}

// ─── Control: nada interno en lo que ve el cliente ──────────────────────────

/** Nombres de campo que nunca pueden llegar al cliente. */
const INTERNAL_KEY = /cost|margin|markup|supplier|provider|stock|sku|rule|listprice|condition|approved|owner|event|discountrequest|internal|tango|linkedclient|viewcount|pricedat/i;

/** Devuelve las rutas de los campos internos que aparezcan en un objeto (vacío = limpio). */
export function internalKeysIn(value: unknown, path = ""): string[] {
  if (Array.isArray(value)) return value.flatMap((v, i) => internalKeysIn(v, `${path}[${i}]`));
  if (!value || typeof value !== "object" || value instanceof Date) return [];
  return Object.entries(value as Record<string, unknown>).flatMap(([key, v]) => {
    const here = path ? `${path}.${key}` : key;
    // Especificaciones y documentos son texto del fabricante: se revisan aparte, no por nombre de campo.
    if (key === "specifications" || key === "documents" || key === "badges") return [];
    return [...(INTERNAL_KEY.test(key) ? [here] : []), ...internalKeysIn(v, here)];
  });
}
