import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  FULL_PORTAL_ACCESS,
  blocksProduct,
  canUseFeature,
  expandScope,
  hasNoPriceRules,
  isUnrestricted,
  mostRestrictive,
  parsePortalAccess,
  portalAccessProductWhere,
  portalAccessToJson,
  productPriceHidden,
  productRestriction,
  productVisible,
  restrictionFor,
  soonIds,
  summarizePortalAccess,
  validatePortalAccess,
  type PortalAccess,
  type ResolvedScopes,
  type ScopePolicy,
} from "./portal-access";
import { scoped, withProductScope } from "../services/ai-assistant/product-scope";

const scope = (patch: Partial<ScopePolicy>): ScopePolicy => ({ mode: "all", ids: [], modes: {}, rest: "hidden", ...patch });
const access = (patch: Partial<PortalAccess>): PortalAccess => ({ ...FULL_PORTAL_ACCESS, ...patch });
/** Árbol de rubros de prueba: sonido › bafles › techo; video; cables. */
const TREE: Record<string, string[]> = { sonido: ["sonido", "bafles", "techo"], bafles: ["bafles", "techo"], video: ["video"], cables: ["cables"] };
const descendants = (id: string) => TREE[id] ?? [id];
const resolve = (a: PortalAccess): ResolvedScopes => ({ brands: expandScope(a.brands), categories: expandScope(a.categories, descendants) });
const names = {
  brands: new Map([
    ["crestron", "Crestron"],
    ["sonance", "Sonance"],
    ["blaze", "Blaze by Sonance"],
    ["atlona", "Atlona"],
  ]),
  categories: new Map([
    ["sonido", "Sonido"],
    ["cables", "Cables"],
  ]),
};

test("sin dato o con dato roto: sin restricciones (nunca deja a nadie afuera)", () => {
  assert.deepEqual(parsePortalAccess(null), FULL_PORTAL_ACCESS);
  assert.deepEqual(parsePortalAccess({ brands: "x" }), FULL_PORTAL_ACCESS);
  assert.equal(isUnrestricted(parsePortalAccess(undefined)), true);
});

test("«solo estas» sin nada elegido queda en «todas»; ids repetidos se limpian; sin modo = oculta", () => {
  const r = validatePortalAccess({ brands: { mode: "only", ids: [] }, categories: { mode: "except", ids: ["a", "a"] }, features: {} });
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.access.brands.mode, "all");
  assert.deepEqual(r.access.categories.ids, ["a"]);
  assert.deepEqual(r.access.categories.modes, { a: "hidden" });
  assert.equal(r.access.features.prices, true);
});

test("funciones: solo se apaga lo que viene en false; claves desconocidas se ignoran", () => {
  const r = validatePortalAccess({ brands: { mode: "all", ids: [] }, categories: { mode: "all", ids: [] }, features: { prices: false, inventada: false } });
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(canUseFeature(r.access, "prices"), false);
  assert.equal(canUseFeature(r.access, "assistant"), true);
  assert.equal("inventada" in r.access.features, false);
});

test("modo inválido: error legible", () => {
  assert.equal(validatePortalAccess({ brands: { mode: "algunas", ids: [] }, categories: { mode: "all", ids: [] }, features: {} }).ok, false);
  assert.equal(validatePortalAccess({ brands: { mode: "except", ids: ["x"], modes: { x: "gris" } }, categories: { mode: "all", ids: [] }, features: {} }).ok, false);
});

test("precedencia: Oculta > Próximamente > Sin precios", () => {
  assert.equal(mostRestrictive("noPrice", "soon"), "soon");
  assert.equal(mostRestrictive("soon", "hidden"), "hidden");
  assert.equal(mostRestrictive("hidden", "noPrice"), "hidden");
  assert.equal(mostRestrictive(null, "noPrice"), "noPrice");
  assert.equal(mostRestrictive(null, null), null);
  assert.equal(blocksProduct("hidden"), true);
  assert.equal(blocksProduct("soon"), true);
  assert.equal(blocksProduct("noPrice"), false);
});

test("marcas «solo estas»: el resto toma el modo elegido; sin marca cuenta como resto", () => {
  const only = expandScope(scope({ mode: "only", ids: ["crestron"], rest: "soon" }));
  assert.equal(restrictionFor(only, "crestron"), null);
  assert.equal(restrictionFor(only, "sonance"), "soon");
  assert.equal(restrictionFor(only, null), "soon");
});

test("marcas «todas menos estas»: cada una con su modo; sin marca no se restringe", () => {
  const except = expandScope(scope({ mode: "except", ids: ["atlona", "crestron"], modes: { atlona: "soon", crestron: "noPrice" } }));
  assert.equal(restrictionFor(except, "atlona"), "soon");
  assert.equal(restrictionFor(except, "crestron"), "noPrice");
  assert.equal(restrictionFor(except, "sonance"), null);
  assert.equal(restrictionFor(except, null), null);
});

test("rubros: el modo baja a los subrubros y si dos se pisan gana el más restrictivo", () => {
  const s = expandScope(scope({ mode: "except", ids: ["sonido", "bafles"], modes: { sonido: "noPrice", bafles: "hidden" } }), descendants);
  assert.equal(restrictionFor(s, "sonido"), "noPrice");
  assert.equal(restrictionFor(s, "bafles"), "hidden");
  assert.equal(restrictionFor(s, "techo"), "hidden");
  assert.equal(restrictionFor(s, "video"), null);
  const only = expandScope(scope({ mode: "only", ids: ["sonido"] }), descendants);
  assert.equal(restrictionFor(only, "techo"), null);
  assert.equal(restrictionFor(only, "video"), "hidden");
});

test("producto en marca y rubro restringidos: gana el más restrictivo", () => {
  const a = access({
    brands: scope({ mode: "except", ids: ["crestron"], modes: { crestron: "noPrice" } }),
    categories: scope({ mode: "except", ids: ["cables"], modes: { cables: "soon" } }),
  });
  const r = resolve(a);
  assert.equal(productRestriction(r, { brandId: "crestron", categoryId: "video" }), "noPrice");
  assert.equal(productRestriction(r, { brandId: "crestron", categoryId: "cables" }), "soon");
  assert.equal(productRestriction(r, { brandId: "sonance", categoryId: "video" }), null);
  assert.equal(productVisible(r, { brandId: "crestron", categoryId: "video" }), true);
  assert.equal(productVisible(r, { brandId: "crestron", categoryId: "cables" }), false);
});

test("precios: «Sin precios» por marca o rubro, o la función «Ver precios» apagada", () => {
  const a = access({ brands: scope({ mode: "except", ids: ["crestron"], modes: { crestron: "noPrice" } }) });
  const r = resolve(a);
  assert.equal(hasNoPriceRules(r), true);
  assert.equal(productPriceHidden(a, r, { brandId: "crestron", categoryId: null }), true);
  assert.equal(productPriceHidden(a, r, { brandId: "sonance", categoryId: null }), false);
  const noPrices = access({ features: { ...FULL_PORTAL_ACCESS.features, prices: false } });
  assert.equal(productPriceHidden(noPrices, resolve(noPrices), { brandId: "sonance", categoryId: null }), true);
  assert.equal(hasNoPriceRules(resolve(access({ brands: scope({ mode: "only", ids: ["crestron"], rest: "noPrice" }) }))), true);
});

test("condición de Prisma: solo saca Oculta y Próximamente; «Sin precios» se sigue viendo", () => {
  assert.deepEqual(portalAccessProductWhere(resolve(FULL_PORTAL_ACCESS)), {});
  const only = resolve(access({ brands: scope({ mode: "only", ids: ["crestron"] }) }));
  assert.deepEqual(portalAccessProductWhere(only), { brandId: { in: ["crestron"] } });
  const onlyNoPrice = resolve(access({ brands: scope({ mode: "only", ids: ["crestron"], rest: "noPrice" }) }));
  assert.deepEqual(portalAccessProductWhere(onlyNoPrice), {});
  const except = resolve(access({ brands: scope({ mode: "except", ids: ["atlona", "crestron", "blaze"], modes: { atlona: "soon", crestron: "noPrice", blaze: "hidden" } }) }));
  assert.deepEqual(portalAccessProductWhere(except), { OR: [{ brandId: null }, { brandId: { notIn: ["atlona", "blaze"] } }] });
  const both = resolve(access({ brands: scope({ mode: "only", ids: ["crestron"] }), categories: scope({ mode: "only", ids: ["sonido"] }) }));
  assert.deepEqual(portalAccessProductWhere(both), { AND: [{ brandId: { in: ["crestron"] } }, { categoryId: { in: ["sonido", "bafles", "techo"] } }] });
});

test("«Próximamente»: qué marcas quedan en el menú atenuadas", () => {
  const except = expandScope(scope({ mode: "except", ids: ["atlona", "crestron"], modes: { atlona: "soon", crestron: "hidden" } }));
  assert.deepEqual(soonIds(except, ["atlona", "crestron", "sonance"]), ["atlona"]);
  const only = expandScope(scope({ mode: "only", ids: ["crestron"], rest: "soon" }));
  assert.deepEqual(soonIds(only, ["atlona", "crestron", "sonance"]), ["atlona", "sonance"]);
  assert.deepEqual(soonIds(expandScope(scope({ mode: "only", ids: ["crestron"] })), ["atlona"]), []);
});

test("sin restricciones no se guarda nada (null)", () => {
  assert.equal(portalAccessToJson(FULL_PORTAL_ACCESS), null);
  assert.notEqual(portalAccessToJson(access({ features: { ...FULL_PORTAL_ACCESS.features, compare: false } })), null);
});

test("resumen legible para el panel", () => {
  assert.equal(summarizePortalAccess(FULL_PORTAL_ACCESS, names), "Ve todo el catálogo y usa todas las funciones");
  const a = access({ brands: scope({ mode: "only", ids: ["crestron", "sonance"] }), features: { ...FULL_PORTAL_ACCESS.features, prices: false } });
  assert.equal(summarizePortalAccess(a, names), "Ve solo Crestron y Sonance · sin precios");
  const b = access({ brands: scope({ mode: "except", ids: ["atlona", "crestron"], modes: { atlona: "soon", crestron: "noPrice" } }) });
  assert.equal(summarizePortalAccess(b, names), "Atlona: próximamente · Crestron: sin precios");
  const c = access({
    brands: scope({ mode: "except", ids: ["blaze", "atlona"], modes: { blaze: "hidden", atlona: "hidden" } }),
    categories: scope({ mode: "except", ids: ["cables"], modes: { cables: "hidden" } }),
    features: { ...FULL_PORTAL_ACCESS.features, assistant: false, compare: false },
  });
  assert.equal(summarizePortalAccess(c, names), "Blaze by Sonance y Atlona: ocultas · Rubro Cables: oculto · sin SOUNDTEC AI ni comparar");
  const d = access({ brands: scope({ mode: "only", ids: ["crestron"], rest: "soon" }), categories: scope({ mode: "only", ids: ["sonido"] }) });
  assert.equal(summarizePortalAccess(d, names), "Ve solo Crestron (las demás marcas: próximamente) · Rubros: solo Sonido");
});

test("asistente: el alcance se suma a cada búsqueda solo dentro de la consulta", async () => {
  const base = { isActive: true };
  assert.deepEqual(scoped(base), base);
  const inside = await withProductScope({ brandId: { in: ["crestron"] } }, async () => scoped(base));
  assert.deepEqual(inside, { AND: [base, { brandId: { in: ["crestron"] } }] });
  assert.deepEqual(await withProductScope({}, async () => scoped(base)), base);
  assert.deepEqual(scoped(base), base);
});

const read = (p: string) => readFileSync(path.join(process.cwd(), p), "utf8");

test("se aplica del lado del servidor en cada superficie del portal", () => {
  const catalog = read("src/lib/catalog.ts");
  assert.match(catalog, /loadPortalAccess\(accessClientOf\(ctx\)\)/);
  assert.match(catalog, /withoutHiddenPrices\(accessClientOf\(ctx\), products, computed\)/);
  assert.match(catalog, /unavailable: true/);
  assert.match(read("src/lib/pricing.ts"), /isProductAllowedByPortalAccess\(clientId, product\)/);
  assert.match(read("src/app/portal/products/[id]/page.tsx"), /productPriceHidden\(portalAccess, portalScopes, product\)/);
  assert.match(read("src/app/catalogo/[id]/page.tsx"), /if \(!allowed\(product\)\) notFound\(\)/);
  assert.match(read("src/app/api/expo/chat/route.ts"), /withProductScope\(/);
  assert.match(read("src/app/api/expo/chat/route.ts"), /"assistant"/);
  assert.match(read("src/server/actions/wishlist.ts"), /userCanUse\(user, "favorites"\)/);
  assert.match(read("src/app/portal/comparar/page.tsx"), /"compare"/);
  assert.match(read("src/lib/shareable-price-list.ts"), /loadPortalAccess\(clientId\)/);
  assert.match(read("src/lib/shareable-price-list.ts"), /withoutHiddenPrices\(input\.clientId/);
  assert.match(read("src/server/actions/requests.ts"), /clientCanUse\(await resolveCommercialClientId\(user\.id\), "orders"\)/);
});
