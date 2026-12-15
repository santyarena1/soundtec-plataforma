/**
 * Detalle de cambios de una sincronización (puro, con tests). Cada producto
 * tocado guarda una lista de { campo, antes, después } que se ve en el detalle
 * de la corrida. Los textos largos se recortan para que el registro no crezca
 * sin límite (el snapshot completo para revertir va aparte, en beforeJson).
 */

export type FieldChange = {
  field: string;
  from: unknown;
  to: unknown;
};

/** Largo máximo de un texto guardado en el detalle (antes / después). */
export const MAX_CHANGE_TEXT = 300;

export function compactValue(value: unknown): unknown {
  if (typeof value === "string") {
    return value.length > MAX_CHANGE_TEXT ? `${value.slice(0, MAX_CHANGE_TEXT)}…` : value;
  }
  if (value !== null && typeof value === "object") {
    const raw = JSON.stringify(value);
    return raw.length > MAX_CHANGE_TEXT ? `${raw.slice(0, MAX_CHANGE_TEXT)}…` : value;
  }
  return value;
}

export function compactChanges(changes: FieldChange[]): FieldChange[] {
  return changes.map((change) => ({ field: change.field, from: compactValue(change.from), to: compactValue(change.to) }));
}

export interface ImageRef {
  url: string;
  isPrimary?: boolean;
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * Fotos de una fuente: cambio solo si cambia el conjunto de URLs o cuál es la
 * principal. Mismas fotos en otro orden = sin cambios.
 */
export function imageSetChange(before: ImageRef[], after: ImageRef[]): FieldChange | null {
  const clean = (list: ImageRef[]) => list.map((image) => ({ url: image.url.trim(), isPrimary: !!image.isPrimary })).filter((image) => image.url);
  const a = clean(before);
  const b = clean(after);
  const urlsA = new Set(a.map((image) => image.url));
  const urlsB = new Set(b.map((image) => image.url));
  const primaryA = a.find((image) => image.isPrimary)?.url ?? null;
  const primaryB = b.find((image) => image.isPrimary)?.url ?? null;
  const sameSet = urlsA.size === urlsB.size && Array.from(urlsA).every((url) => urlsB.has(url));
  if (sameSet && primaryA === primaryB) return null;
  const added = Array.from(urlsB).filter((url) => !urlsA.has(url)).length;
  const removed = Array.from(urlsA).filter((url) => !urlsB.has(url)).length;
  const detail = [added ? plural(added, "nueva", "nuevas") : "", removed ? plural(removed, "sacada", "sacadas") : "", sameSet ? "cambia la principal" : ""]
    .filter(Boolean)
    .join(", ");
  return {
    field: "images",
    from: plural(urlsA.size, "foto", "fotos"),
    to: `${plural(urlsB.size, "foto", "fotos")}${detail ? ` (${detail})` : ""}`,
  };
}

function countOf(value: unknown): number {
  if (Array.isArray(value)) return value.length;
  if (value && typeof value === "object") return Object.keys(value).length;
  return value == null ? 0 : 1;
}

function sameJson(a: unknown, b: unknown): boolean {
  try {
    return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  } catch {
    return false;
  }
}

/**
 * Listas guardadas como JSON (especificaciones, características, documentos):
 * cambio con la cantidad antes y después. `next === undefined` = la fuente no
 * la tocó.
 */
export function listChange(field: string, current: unknown, next: unknown, unit: { one: string; many: string }): FieldChange | null {
  if (next === undefined || sameJson(current, next)) return null;
  const before = countOf(current);
  const after = countOf(next);
  return {
    field,
    from: before ? plural(before, unit.one, unit.many) : null,
    to: `${plural(after, unit.one, unit.many)}${before === after && before > 0 ? " (con cambios)" : ""}`,
  };
}

/** Relaciones de un tipo (accesorios, variantes…): cambio si cambia el conjunto de productos. */
export function relationChange(field: string, beforeIds: string[], afterIds: string[]): FieldChange | null {
  const a = new Set(beforeIds);
  const b = new Set(afterIds);
  if (a.size === b.size && Array.from(a).every((id) => b.has(id))) return null;
  return { field, from: plural(a.size, "producto", "productos"), to: plural(b.size, "producto", "productos") };
}

/** Etiquetas en castellano de los campos que aparecen en el detalle. */
export const FIELD_LABELS: Record<string, string> = {
  baseCostUsd: "Costo USD",
  listPriceUsd: "Precio de lista (MSRP)",
  salePriceUsd: "Precio de oferta",
  stockStatus: "Stock",
  stockQuantity: "Cantidad en stock",
  normalizedName: "Nombre",
  originalName: "Nombre del proveedor",
  shortDescription: "Descripción corta",
  longDescription: "Descripción larga",
  htmlContent: "Descripción (formato)",
  brandId: "Marca",
  categoryId: "Rubro",
  familyId: "Familia",
  familia: "Familia (texto)",
  tipo: "Tipo",
  discountPercent: "Descuento %",
  isActive: "Visible",
  isDiscontinued: "Discontinuado",
  requiresQuote: "Consultar precio",
  availabilityType: "Disponibilidad",
  availabilityMessage: "Mensaje de disponibilidad",
  modelNumber: "Modelo",
  vendorProductUrl: "Link del fabricante",
  sourceCategoryPath: "Categoría del proveedor",
  metaKeywords: "Palabras clave",
  metaTitle: "Título SEO",
  metaDescription: "Descripción SEO",
  weight: "Peso",
  widthCm: "Ancho",
  heightCm: "Alto",
  depthCm: "Profundidad",
  images: "Fotos",
  specifications: "Especificaciones",
  keyFeatures: "Características",
  documents: "Documentos",
  badges: "Insignias",
  relAccessory: "Accesorios",
  relCrossSell: "Venta cruzada",
  relAlsoPurchased: "También compran",
  relIncluded: "Incluido en la caja",
  relModelVariant: "Variantes",
  relRelated: "Relacionados",
  relCompatible: "Compatibles",
};

export function fieldLabel(field: string): string {
  return FIELD_LABELS[field] ?? field;
}

const MONEY_FIELDS = new Set(["baseCostUsd", "listPriceUsd", "salePriceUsd"]);
const STOCK_LABELS: Record<string, string> = {
  IN_STOCK: "En stock",
  LOW_STOCK: "Poco stock",
  OUT_OF_STOCK: "Sin stock",
  ON_REQUEST: "A pedido",
  UNKNOWN: "Sin dato",
};

/** Valor de un cambio listo para leer: plata en USD, stock en castellano, sí/no, textos recortados. */
export function formatChangeValue(field: string, value: unknown, maxLength = 140): string {
  if (value == null || value === "") return "—";
  if (MONEY_FIELDS.has(field)) {
    const n = Number(value);
    if (Number.isFinite(n)) return `USD ${n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  if (field === "stockStatus" && typeof value === "string") return STOCK_LABELS[value] ?? value;
  if (typeof value === "boolean") return value ? "sí" : "no";
  if (typeof value === "number") return value.toLocaleString("es-AR");
  const raw = typeof value === "string" ? value : JSON.stringify(value);
  // El HTML de las descripciones se muestra como texto.
  const text = field === "htmlContent" ? raw.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() : raw;
  return text.length > maxLength ? `${text.slice(0, maxLength)}…` : text;
}
