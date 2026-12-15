/**
 * Productos que la web del fabricante publica y que no están en el sistema
 * (puro, con tests). La sincronización de enriquecimiento solo completa
 * productos existentes: lo que aparece en la web y no tenemos queda como
 * «nuevos detectados», para que el admin los apruebe (o los descarte) con un
 * clic. No se crea nada solo.
 */

export interface CatalogCandidate {
  sku: string;
  /** Códigos anteriores o alternativos («formerly», «aka»). */
  aliases?: string[];
  name?: string;
  brand?: string;
  category?: string;
  url?: string;
  imageUrl?: string;
  /** El fabricante lo tiene oculto en su web. */
  hidden?: boolean;
}

export type DetectedStatus = "pending" | "created" | "ignored";

export interface DetectedNewItem {
  sku: string;
  name?: string;
  brand?: string;
  category?: string;
  url?: string;
  imageUrl?: string;
  status: DetectedStatus;
  productId?: string;
}

export interface DetectionResult {
  /** Nuevos de verdad: no hay ningún producto con ese código. */
  items: DetectedNewItem[];
  /** Páginas de una serie cuyos modelos ya están cargados con sufijo (AT-LC-H2H → AT-LC-H2H-1M). */
  variants: Array<{ sku: string; existing: string[] }>;
  /** Ocultos en la web del fabricante (no se ofrecen). */
  hidden: number;
  /** Páginas de familia sin un modelo concreto (OmniStream, CHD-SFXX…). */
  families: number;
  /** Descartados antes por el admin. */
  ignored: number;
  /** Resumen por marca (fuentes con varias marcas, como los catálogos web). */
  brands?: BrandDetectionSummary[];
}

/** Cómo le fue a una marca: cuántos códigos publica, cuántos tenemos y qué se dejó afuera (con el motivo). */
export interface BrandDetectionSummary {
  brand: string;
  site: string;
  /** Códigos publicados en la web (después de sacar familias, accesorios y discontinuados). */
  inWeb: number;
  /** Productos de la marca en el sistema. */
  inSystem: number;
  /** Nuevos pendientes de aprobar. */
  detected: number;
  /** Lo que se dejó afuera, con el motivo («3 páginas de familia», «2 discontinuados»…). */
  excluded: Array<{ reason: string; count: number }>;
  /** Si la web no respondió o la bloquea robots.txt. */
  error?: string;
}

/** Tope de ítems guardados por corrida (el registro va en el JSON de la corrida). */
export const MAX_DETECTED_ITEMS = 300;

export function normalizeCode(value: string | null | undefined): string {
  return (value ?? "").trim().replace(/\s+/g, " ").toUpperCase();
}

/** Código sin separadores: «HT-EUROPA-4-2» y «HT-EUROPA4-2» son el mismo. */
export function compactCode(value: string | null | undefined): string {
  return normalizeCode(value).replace(/[^A-Z0-9]/g, "");
}

/** Página de familia: sin código, con comodines (*, XX) o con varios códigos («A / B»). */
export function isFamilyPage(sku: string): boolean {
  const code = normalizeCode(sku);
  if (!code) return true;
  if (/[*]/.test(code) || code.includes(" / ")) return true;
  if (/XX(?:-|$)/.test(code)) return true;
  return false;
}

/**
 * «AT-LC-H2H-1M» es un modelo de la serie «AT-LC-H2H»; «CHD-JAV4K-DE10», de «CHD-JAV4K-DE» (largo en metros/pies);
 * «BSP125 BLK», de «BSP125» (color separado por espacio).
 */
export function isVariantOf(code: string, series: string): boolean {
  if (!code.startsWith(series) || code === series) return false;
  const rest = code.slice(series.length);
  return rest.startsWith("-") || rest.startsWith(" ") || (/[A-Z]$/.test(series) && /^\d+(M|FT)?$/.test(rest));
}

export function detectNewItems(
  candidates: CatalogCandidate[],
  existingCodes: Iterable<string>,
  ignoredCodes: Iterable<string> = []
): DetectionResult {
  const exact = new Set<string>();
  const compact = new Set<string>();
  const all = new Set<string>();
  for (const code of Array.from(existingCodes)) {
    const normalized = normalizeCode(code);
    if (!normalized) continue;
    exact.add(normalized);
    compact.add(compactCode(normalized));
    all.add(normalized);
  }
  const ignored = new Set(Array.from(ignoredCodes).map(normalizeCode));

  const result: DetectionResult = { items: [], variants: [], hidden: 0, families: 0, ignored: 0 };
  const seen = new Set<string>();
  for (const candidate of candidates) {
    const sku = normalizeCode(candidate.sku);
    const codes = [sku, ...(candidate.aliases ?? []).map(normalizeCode)].filter(Boolean);
    const dedupeKey = sku || codes[0] || "";
    if (!dedupeKey) {
      result.families++;
      continue;
    }
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    if (codes.some((code) => exact.has(code) || compact.has(compactCode(code)))) continue;
    if (ignored.has(sku)) {
      result.ignored++;
      continue;
    }
    if (candidate.hidden) {
      result.hidden++;
      continue;
    }
    if (isFamilyPage(sku)) {
      result.families++;
      continue;
    }
    const variantsOf = Array.from(all).filter((code) => isVariantOf(code, sku));
    if (variantsOf.length > 0) {
      result.variants.push({ sku, existing: variantsOf.slice(0, 6) });
      continue;
    }
    if (result.items.length >= MAX_DETECTED_ITEMS) continue;
    result.items.push({
      sku,
      name: candidate.name,
      brand: candidate.brand,
      category: candidate.category,
      url: candidate.url,
      imageUrl: candidate.imageUrl,
      status: "pending",
    });
  }
  result.items.sort((a, b) => (a.brand ?? "").localeCompare(b.brand ?? "") || a.sku.localeCompare(b.sku));
  return result;
}

export interface StoredDetection {
  checkedAt: string;
  items: DetectedNewItem[];
  variants: DetectionResult["variants"];
  hidden: number;
  families: number;
  ignored: number;
  brands?: BrandDetectionSummary[];
}

function readBrandSummaries(value: unknown): BrandDetectionSummary[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.filter((entry): entry is BrandDetectionSummary => {
    if (!entry || typeof entry !== "object") return false;
    const row = entry as Record<string, unknown>;
    return typeof row.brand === "string" && typeof row.inWeb === "number" && typeof row.inSystem === "number" && Array.isArray(row.excluded);
  });
}

/** Lee lo guardado en stats.newDetected de una corrida (tolerante a datos viejos o rotos). */
export function readStoredDetection(stats: unknown): StoredDetection | null {
  if (!stats || typeof stats !== "object" || Array.isArray(stats)) return null;
  const raw = (stats as Record<string, unknown>).newDetected;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  const items = Array.isArray(value.items)
    ? (value.items as unknown[]).filter((item): item is DetectedNewItem => {
        if (!item || typeof item !== "object") return false;
        const entry = item as Record<string, unknown>;
        return typeof entry.sku === "string" && (entry.status === "pending" || entry.status === "created" || entry.status === "ignored");
      })
    : [];
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  return {
    checkedAt: typeof value.checkedAt === "string" ? value.checkedAt : "",
    items,
    variants: Array.isArray(value.variants) ? (value.variants as DetectionResult["variants"]) : [],
    hidden: num(value.hidden),
    families: num(value.families),
    ignored: num(value.ignored),
    brands: readBrandSummaries(value.brands),
  };
}

/** Marca ítems como creados o descartados (devuelve una copia). */
export function markDetected(
  detection: StoredDetection,
  updates: Array<{ sku: string; status: DetectedStatus; productId?: string }>
): StoredDetection {
  const bySku = new Map(updates.map((update) => [normalizeCode(update.sku), update]));
  return {
    ...detection,
    items: detection.items.map((item) => {
      const update = bySku.get(normalizeCode(item.sku));
      return update ? { ...item, status: update.status, productId: update.productId ?? item.productId } : item;
    }),
  };
}

export function pendingCount(detection: StoredDetection | null): number {
  return detection ? detection.items.filter((item) => item.status === "pending").length : 0;
}
