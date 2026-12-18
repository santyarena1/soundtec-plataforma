/**
 * Qué puede ver y usar una empresa cliente en el portal: marcas, rubros y
 * funciones. Se guarda en Client.portalAccessJson y lo heredan todos los
 * usuarios del portal de esa empresa. Sin dato (o roto) = sin restricciones,
 * como siempre.
 *
 * Cada marca o rubro restringido tiene un modo:
 * - «Oculta»: no aparece en ningún lado.
 * - «Próximamente»: la marca (o el rubro) se ve en el menú como las marcas por
 *   llegar, sin poder entrar; sus productos no aparecen en ningún lado.
 * - «Sin precios»: se ve todo normal, pero sus productos salen «Consultá precio».
 * Si un producto cae en dos reglas (marca y rubro) gana la más restrictiva:
 * Oculta > Próximamente > Sin precios.
 *
 * Se suma a lo que ya existía (no lo reemplaza): Visibilidad por cliente
 * (VisibilityRule), marcas ocultas (Brand.hiddenFromCatalog) y rubros solo del
 * equipo (Category.hiddenFromCustomers).
 *
 * Este módulo no toca la base: así se prueba sin datos.
 */
import type { Prisma } from "@prisma/client";
import { z } from "zod";

export type ScopeMode = "all" | "only" | "except";
export type RestrictionMode = "hidden" | "soon" | "noPrice";

export const RESTRICTION_MODES: Array<{ value: RestrictionMode; label: string; brand: string; category: string }> = [
  { value: "hidden", label: "Oculta", brand: "oculta", category: "oculto" },
  { value: "soon", label: "Próximamente", brand: "próximamente", category: "próximamente" },
  { value: "noPrice", label: "Sin precios", brand: "sin precios", category: "sin precios" },
];

const SEVERITY: Record<RestrictionMode, number> = { noPrice: 1, soon: 2, hidden: 3 };

/** La regla más restrictiva de dos (null = sin restricción). */
export function mostRestrictive(a: RestrictionMode | null, b: RestrictionMode | null): RestrictionMode | null {
  if (!a) return b;
  if (!b) return a;
  return SEVERITY[a] >= SEVERITY[b] ? a : b;
}

/** Oculta y Próximamente sacan el producto de todos lados; Sin precios lo deja ver. */
export function blocksProduct(mode: RestrictionMode | null): boolean {
  return mode === "hidden" || mode === "soon";
}

export interface ScopePolicy {
  /** all = sin restricción · only = solo `ids` (el resto, con `rest`) · except = `ids` con su modo. */
  mode: ScopeMode;
  ids: string[];
  /** Modo de cada id con «except» (sin dato = oculta). */
  modes: Record<string, RestrictionMode>;
  /** Con «only»: qué pasa con todo lo que no está en la lista. */
  rest: RestrictionMode;
}

export const PORTAL_FEATURES = [
  { key: "prices", label: "Ver precios", short: "precios", help: "Sin esto ve «Consultá precio» en todo el portal: catálogo, ficha, favoritos, comparar y listas compartidas." },
  { key: "assistant", label: "SOUNDTEC AI", short: "SOUNDTEC AI", help: "El asistente que recomienda productos del catálogo." },
  { key: "compare", label: "Comparar productos", short: "comparar", help: "La tabla para comparar productos lado a lado." },
  { key: "favorites", label: "Favoritos y listas", short: "favoritos", help: "Guardar productos en Mis favoritos y armar listas propias." },
  { key: "downloads", label: "Fichas técnicas y manuales", short: "fichas para descargar", help: "Los documentos del fabricante (fichas, manuales, planos) en la ficha del producto y en comparar." },
  { key: "orders", label: "Hacer pedidos", short: "pedidos", help: "Pedidos desde el portal (todavía apagados para todos: vale cuando se habiliten)." },
] as const;

export type PortalFeature = (typeof PORTAL_FEATURES)[number]["key"];
export type PortalFeatures = Record<PortalFeature, boolean>;

export interface PortalAccess {
  brands: ScopePolicy;
  categories: ScopePolicy;
  features: PortalFeatures;
}

const ALL_FEATURES: PortalFeatures = Object.fromEntries(PORTAL_FEATURES.map((f) => [f.key, true])) as PortalFeatures;
const OPEN_SCOPE: ScopePolicy = { mode: "all", ids: [], modes: {}, rest: "hidden" };

export const FULL_PORTAL_ACCESS: PortalAccess = { brands: OPEN_SCOPE, categories: OPEN_SCOPE, features: ALL_FEATURES };

const MAX_IDS = 500;
const restrictionSchema = z.enum(["hidden", "soon", "noPrice"]);
const scopeSchema = z.object({
  mode: z.enum(["all", "only", "except"]),
  ids: z.array(z.string().trim().min(1).max(64)).max(MAX_IDS),
  modes: z.record(restrictionSchema).optional(),
  rest: restrictionSchema.optional(),
});

export const portalAccessSchema = z.object({
  brands: scopeSchema,
  categories: scopeSchema,
  features: z.record(z.boolean()),
});

function cleanScope(scope: z.infer<typeof scopeSchema>): ScopePolicy {
  const ids = [...new Set(scope.ids)];
  // «Solo estas» o «todas menos estas» sin nada elegido no restringe nada: queda en «todas».
  if (scope.mode === "all" || ids.length === 0) return OPEN_SCOPE;
  const modes: Record<string, RestrictionMode> = {};
  if (scope.mode === "except") for (const id of ids) modes[id] = scope.modes?.[id] ?? "hidden";
  return { mode: scope.mode, ids, modes, rest: scope.mode === "only" ? scope.rest ?? "hidden" : "hidden" };
}

function cleanFeatures(raw: Record<string, boolean> | undefined): PortalFeatures {
  const out = { ...ALL_FEATURES };
  for (const f of PORTAL_FEATURES) if (raw && raw[f.key] === false) out[f.key] = false;
  return out;
}

/** Normaliza lo que manda el admin (o lo guardado). Error legible si viene mal. */
export function validatePortalAccess(input: unknown): { ok: true; access: PortalAccess } | { ok: false; error: string } {
  const parsed = portalAccessSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Revisá las restricciones: algo vino mal armado." };
  return {
    ok: true,
    access: { brands: cleanScope(parsed.data.brands), categories: cleanScope(parsed.data.categories), features: cleanFeatures(parsed.data.features) },
  };
}

/** Lo guardado en la empresa. Vacío o roto = sin restricciones (nunca deja a nadie afuera por un dato mal guardado). */
export function parsePortalAccess(raw: unknown): PortalAccess {
  if (raw == null) return FULL_PORTAL_ACCESS;
  const result = validatePortalAccess(raw);
  return result.ok ? result.access : FULL_PORTAL_ACCESS;
}

export function isUnrestricted(access: PortalAccess): boolean {
  return access.brands.mode === "all" && access.categories.mode === "all" && PORTAL_FEATURES.every((f) => access.features[f.key]);
}

/** Lo que se guarda: null si no restringe nada (así «sin restricciones» no deja rastro). */
export function portalAccessToJson(access: PortalAccess): Prisma.InputJsonValue | null {
  if (isUnrestricted(access)) return null;
  return { brands: access.brands, categories: access.categories, features: access.features } as unknown as Prisma.InputJsonValue;
}

export function canUseFeature(access: PortalAccess, feature: PortalFeature): boolean {
  return access.features[feature] !== false;
}

/* ───────────── Aplicar a productos ───────────── */

/**
 * Una política con los ids ya expandidos (rubros: con todo lo que cuelga de
 * ellos). `allowed` vale para «only»; `byId`, para «except».
 */
export interface ExpandedScope {
  mode: ScopeMode;
  allowed: ReadonlySet<string>;
  byId: ReadonlyMap<string, RestrictionMode>;
  rest: RestrictionMode;
}

/** Expande cada id con `descendants` (marcas: el propio id). Si dos rubros se pisan, gana el más restrictivo. */
export function expandScope(policy: ScopePolicy, descendants: (id: string) => string[] = (id) => [id]): ExpandedScope {
  if (policy.mode === "only") {
    return { mode: "only", allowed: new Set(policy.ids.flatMap((id) => descendants(id))), byId: new Map(), rest: policy.rest };
  }
  const byId = new Map<string, RestrictionMode>();
  if (policy.mode === "except") {
    for (const id of policy.ids) {
      const mode = policy.modes[id] ?? "hidden";
      for (const child of descendants(id)) byId.set(child, mostRestrictive(byId.get(child) ?? null, mode)!);
    }
  }
  return { mode: policy.mode, allowed: new Set(), byId, rest: policy.rest };
}

/** Restricción que le toca a una marca o rubro (null = sin restricción). Sin marca / sin rubro: solo cuenta con «only». */
export function restrictionFor(scope: ExpandedScope, id: string | null | undefined): RestrictionMode | null {
  if (scope.mode === "all") return null;
  if (scope.mode === "only") return id && scope.allowed.has(id) ? null : scope.rest;
  return id ? scope.byId.get(id) ?? null : null;
}

export interface ResolvedScopes {
  brands: ExpandedScope;
  categories: ExpandedScope;
}

/** Lo que le toca a un producto: lo más restrictivo entre su marca y su rubro. */
export function productRestriction(scopes: ResolvedScopes, product: { brandId: string | null; categoryId: string | null }): RestrictionMode | null {
  return mostRestrictive(restrictionFor(scopes.brands, product.brandId), restrictionFor(scopes.categories, product.categoryId));
}

/** ¿El producto se ve? (Sin precios sí se ve.) */
export function productVisible(scopes: ResolvedScopes, product: { brandId: string | null; categoryId: string | null }): boolean {
  return !blocksProduct(productRestriction(scopes, product));
}

/** ¿Se le oculta el precio de este producto? (función «Ver precios» apagada o marca/rubro «Sin precios»). */
export function productPriceHidden(access: PortalAccess, scopes: ResolvedScopes, product: { brandId: string | null; categoryId: string | null }): boolean {
  if (!canUseFeature(access, "prices")) return true;
  return productRestriction(scopes, product) === "noPrice";
}

/** ¿Hay algún «Sin precios» por marca o rubro? (así se sabe si hay que mirar producto por producto). */
export function hasNoPriceRules(scopes: ResolvedScopes): boolean {
  const has = (s: ExpandedScope) => (s.mode === "only" ? s.rest === "noPrice" : [...s.byId.values()].includes("noPrice"));
  return has(scopes.brands) || has(scopes.categories);
}

function blockingWhere(scope: ExpandedScope, field: "brandId" | "categoryId"): Prisma.ProductWhereInput | null {
  if (scope.mode === "only") return blocksProduct(scope.rest) ? { [field]: { in: [...scope.allowed] } } : null;
  if (scope.mode === "except") {
    const blocked = [...scope.byId].filter(([, mode]) => blocksProduct(mode)).map(([id]) => id);
    // `notIn` en SQL descarta los NULL: se vuelven a sumar los productos sin marca / sin rubro.
    return blocked.length ? { OR: [{ [field]: null }, { [field]: { notIn: blocked } }] } : null;
  }
  return null;
}

/** Condición de Prisma para los productos que se ven (sin los ocultos ni los «Próximamente»). `{}` si no restringe. */
export function portalAccessProductWhere(scopes: ResolvedScopes): Prisma.ProductWhereInput {
  const and = [blockingWhere(scopes.brands, "brandId"), blockingWhere(scopes.categories, "categoryId")].filter((w): w is Prisma.ProductWhereInput => !!w);
  if (!and.length) return {};
  return and.length === 1 ? and[0] : { AND: and };
}

/** De `candidates`, las que quedan «Próximamente» (las de la lista con «except»; las que no están, con «only» + resto «Próximamente»). */
export function soonIds(scope: ExpandedScope, candidates: string[]): string[] {
  return candidates.filter((id) => restrictionFor(scope, id) === "soon");
}

/* ───────────── Resumen legible ───────────── */

function joinNames(names: string[], max = 3): string {
  if (names.length <= max) return names.length > 1 ? `${names.slice(0, -1).join(", ")} y ${names[names.length - 1]}` : names[0] ?? "";
  return `${names.slice(0, max).join(", ")} y ${names.length - max} más`;
}

const plural = (word: string, n: number) => (n > 1 && /[ao]$/.test(word) ? `${word}s` : word);

function scopeSummary(policy: ScopePolicy, map: Map<string, string>, kind: "brand" | "category"): string[] {
  if (policy.mode === "all") return [];
  const nameOf = (id: string) => map.get(id) ?? (kind === "brand" ? "una marca" : "un rubro");
  const word = (mode: RestrictionMode) => RESTRICTION_MODES.find((m) => m.value === mode)![kind];
  if (policy.mode === "only") {
    const label = joinNames(policy.ids.map(nameOf));
    const head = kind === "brand" ? `Ve solo ${label}` : `Rubros: solo ${label}`;
    if (policy.rest === "hidden") return [head];
    const others = kind === "brand" ? "las demás marcas" : "los demás rubros";
    return [`${head} (${others}: ${plural(word(policy.rest), 2)})`];
  }
  return RESTRICTION_MODES.flatMap(({ value }) => {
    const ids = policy.ids.filter((id) => (policy.modes[id] ?? "hidden") === value);
    if (!ids.length) return [];
    const prefix = kind === "category" ? (ids.length > 1 ? "Rubros " : "Rubro ") : "";
    return [`${prefix}${joinNames(ids.map(nameOf))}: ${plural(word(value), ids.length)}`];
  });
}

/**
 * Resumen para el panel: «Ve solo Crestron y Sonance · sin precios» o
 * «Atlona: próximamente · Crestron: sin precios». `names` traduce ids a nombres.
 */
export function summarizePortalAccess(access: PortalAccess, names: { brands: Map<string, string>; categories: Map<string, string> }): string {
  if (isUnrestricted(access)) return "Ve todo el catálogo y usa todas las funciones";
  const parts = [...scopeSummary(access.brands, names.brands, "brand"), ...scopeSummary(access.categories, names.categories, "category")];
  if (!parts.length) parts.push("Ve todo el catálogo");
  const off = PORTAL_FEATURES.filter((f) => !access.features[f.key]).map((f) => f.short);
  if (off.length) parts.push(`sin ${joinNames(off, 4).replace(/ y (?=[^,]*$)/, " ni ")}`);
  return parts.join(" · ");
}

/** Qué cambió entre dos configuraciones (para la actividad del cliente). */
export function describePortalAccessChange(before: PortalAccess, after: PortalAccess, names: { brands: Map<string, string>; categories: Map<string, string> }): string {
  return `Antes: ${summarizePortalAccess(before, names)}.\nAhora: ${summarizePortalAccess(after, names)}.`;
}
