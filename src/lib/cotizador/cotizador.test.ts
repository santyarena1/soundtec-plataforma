import { test } from "node:test";
import assert from "node:assert/strict";
import {
  approvedPercentFrom,
  canAccessQuote,
  conditionWords,
  cotrSequence,
  effectiveStatus,
  formatCotrNumber,
  isEditable,
  cardConditionLabel,
  lineConditionLabel,
  lineSubtotal,
  lineUnitFinal,
  matchDuplicates,
  phoneDigits,
  quoteTotals,
  quoterAllowed,
  validUntilFrom,
  whatsappLink,
  whatsappMessage,
} from "./core";
import { discountDecisionSchema, discountRequestSchema, quickClientSchema, settingsSchema } from "./schemas";
import { PRESET_CATALOG_EMPLOYEE, PRESET_COMMERCIAL_SENIOR, PRESET_SELLER, resolveEffectivePermissions } from "@/lib/permissions";

// ─── Numeración ──────────────────────────────────────────────────────────────

test("numeración COTR: cuatro cifras, propia y sin cortar números grandes", () => {
  assert.equal(formatCotrNumber(1), "COTR-0001");
  assert.equal(formatCotrNumber(42), "COTR-0042");
  assert.equal(formatCotrNumber(12345), "COTR-12345");
  assert.equal(formatCotrNumber(0), "COTR-0001");
  assert.equal(cotrSequence("COTR-0042"), 42);
  assert.equal(cotrSequence("COT14544"), null, "las COT del admin no cuentan");
});

// ─── Totales y descuentos aprobados ─────────────────────────────────────────

test("totales: líneas con su descuento aprobado y descuento a toda la cotización", () => {
  const lines = [
    { quantity: 2, unitPriceUsd: 100, approvedDiscountPercent: 10 },
    { quantity: 1, unitPriceUsd: 50.5 },
  ];
  assert.equal(lineUnitFinal(lines[0]!), 90);
  assert.equal(lineSubtotal(lines[0]!), 180);
  const t = quoteTotals(lines, 5);
  assert.equal(t.subtotalUsd, 230.5);
  assert.equal(t.discountUsd, 11.53);
  assert.equal(t.totalUsd, 218.97);
  assert.equal(t.units, 3);
  assert.equal(quoteTotals(lines, null).totalUsd, 230.5);
});

test("descuento aprobado: por % o por precio final, siempre como %", () => {
  assert.equal(approvedPercentFrom({ mode: "percent", percent: 7.5 }), 7.5);
  assert.equal(approvedPercentFrom({ mode: "price", price: 90, basePrice: 100 }), 10);
  assert.equal(approvedPercentFrom({ mode: "price", price: 120, basePrice: 100 }), null, "un precio mayor no es descuento");
  assert.equal(approvedPercentFrom({ mode: "percent", percent: 0 }), null);
  assert.equal(approvedPercentFrom({ mode: "percent", percent: 100 }), null);
});

// ─── Estados ─────────────────────────────────────────────────────────────────

test("estado: enviada o vista con el vencimiento pasado es «Vencida»; aceptada no vence", () => {
  const now = new Date(2026, 11, 17, 12);
  const yesterday = new Date(2026, 11, 16, 23, 59);
  const today = new Date(2026, 11, 17, 23, 59);
  assert.equal(effectiveStatus("SENT", yesterday, now), "EXPIRED");
  assert.equal(effectiveStatus("VIEWED", yesterday, now), "EXPIRED");
  assert.equal(effectiveStatus("SENT", today, now), "SENT");
  assert.equal(effectiveStatus("ACCEPTED", yesterday, now), "ACCEPTED");
  assert.equal(effectiveStatus("DRAFT", yesterday, now), "DRAFT");
  assert.equal(isEditable("ACCEPTED"), false);
  assert.equal(isEditable("SENT"), true);
});

test("vencimiento por defecto: N días después, al final del día", () => {
  const d = validUntilFrom(new Date(2026, 11, 17, 9, 30), 7);
  assert.equal(d.getDate(), 24);
  assert.equal(d.getHours(), 23);
});

// ─── Duplicados ──────────────────────────────────────────────────────────────

test("duplicados: mismo CUIT (con o sin guiones), mismo mail o mismo teléfono", () => {
  const rows = [
    { id: "a", email: "Compras@Hotel.com", phone: "011 4555-1234", taxId: "30-71234567-8" },
    { id: "b", email: "otro@x.com", phone: "+54 9 11 5555 0101", taxId: null },
    { id: "c", email: null, phone: null, taxId: null },
  ];
  const byCuit = matchDuplicates({ taxId: "30712345678" }, rows);
  assert.deepEqual(byCuit.map((m) => [m.row.id, m.reasons]), [["a", ["cuit"]]]);
  const byMail = matchDuplicates({ email: " compras@hotel.com " }, rows);
  assert.deepEqual(byMail.map((m) => m.row.id), ["a"]);
  const byPhone = matchDuplicates({ whatsapp: "11 5555-0101" }, rows);
  assert.deepEqual(byPhone.map((m) => [m.row.id, m.reasons]), [["b", ["phone"]]]);
  assert.equal(matchDuplicates({ whatsapp: "123" }, rows).length, 0, "un teléfono corto no compara");
  assert.equal(phoneDigits("011 4555-1234"), "5491145551234");
});

// ─── Condiciones en palabras ─────────────────────────────────────────────────

test("condición del cliente en palabras simples", () => {
  assert.equal(conditionWords([]), "Precio de lista");
  assert.equal(conditionWords([{ kind: "MARGIN", percent: 0, target: null }]), "Precio especial");
  assert.equal(
    conditionWords([
      { kind: "DISCOUNT", percent: 5, target: null },
      { kind: "DISCOUNT", percent: 10, target: "Crestron" },
    ]),
    "10 % en Crestron · 5 % general"
  );
});

test("etiqueta del precio por producto", () => {
  assert.equal(lineConditionLabel({ listPriceUsd: 100, finalPriceUsd: 100, discountPercent: 0, clientName: null, clientRule: false }), "Precio de lista");
  assert.equal(lineConditionLabel({ listPriceUsd: 100, finalPriceUsd: 90, discountPercent: 10, clientName: "Hotel", clientRule: true }), "Con 10 % de Hotel");
  assert.equal(lineConditionLabel({ listPriceUsd: 100, finalPriceUsd: 100, discountPercent: 0, clientName: "Hotel", clientRule: false }), "Precio de lista (sin descuento)");
});

test("etiqueta sobria de la tarjeta con el Cotizador", () => {
  assert.equal(cardConditionLabel({ listPriceUsd: 100, finalPriceUsd: 100, discountPercent: 0, clientName: null, clientRule: false, brandName: "Crestron" }), "Precio de lista");
  assert.equal(cardConditionLabel({ listPriceUsd: 100, finalPriceUsd: 90, discountPercent: 10, clientName: "QA Hotel", clientRule: true, brandName: "Crestron" }), "Precio de QA Hotel · 10 % en Crestron");
  assert.equal(cardConditionLabel({ listPriceUsd: 100, finalPriceUsd: 90, discountPercent: 10, clientName: "QA Hotel", clientRule: true, brandName: null }), "Precio de QA Hotel · 10 % de descuento");
  assert.equal(cardConditionLabel({ listPriceUsd: 100, finalPriceUsd: 95, discountPercent: 5, clientName: "QA Hotel", clientRule: false, brandName: "Shure" }), "Precio especial de QA Hotel");
  assert.equal(cardConditionLabel({ listPriceUsd: 100, finalPriceUsd: 100, discountPercent: 0, clientName: "QA Hotel", clientRule: false, brandName: "Shure" }), "Precio de QA Hotel · sin descuento");
});

// ─── WhatsApp ───────────────────────────────────────────────────────────────

test("WhatsApp: texto con total + IVA, link y número normalizado", () => {
  const text = whatsappMessage({ number: "COTR-0007", contactName: "Laura Pérez", totalUsd: 1234.5, validUntil: new Date(2026, 11, 24, 23, 59), url: "https://x/cotizacion/abc", sellerName: "Juan" });
  assert.match(text, /^Hola Laura,/);
  assert.match(text, /COTR-0007/);
  assert.match(text, /USD 1\.234,50 \+ IVA/);
  assert.match(text, /https:\/\/x\/cotizacion\/abc/);
  assert.match(text, /SOUNDTEC/);
  assert.equal(whatsappLink("11 5555-0101", "hola"), "https://wa.me/5491155550101?text=hola");
});

// ─── Permisos ────────────────────────────────────────────────────────────────

test("permisos: el vendedor y los admins usan el Cotizador; clientes y roles sin precios no", () => {
  assert.ok(PRESET_SELLER.scopes.includes("quick_quotes.use"));
  assert.ok(PRESET_COMMERCIAL_SENIOR.scopes.includes("quick_quotes.use"));
  assert.equal(quoterAllowed({ role: "STAFF" }, PRESET_SELLER), true);
  assert.equal(quoterAllowed({ role: "ADMIN" }, resolveEffectivePermissions({ baseRole: "ADMIN", customPermissions: null })), true);
  assert.equal(quoterAllowed({ role: "CLIENT" }, resolveEffectivePermissions({ baseRole: "CLIENT", customPermissions: null })), false);
  assert.equal(quoterAllowed({ role: "STAFF" }, { ...PRESET_CATALOG_EMPLOYEE, scopes: [...PRESET_CATALOG_EMPLOYEE.scopes, "quick_quotes.use"] }), false, "sin precios de venta no cotiza");
  assert.equal(quoterAllowed({ role: "STAFF" }, { scopes: ["dashboard"], priceAccess: "sale" }), false);
});

test("permisos: cada uno ve sus cotizaciones; el admin, todas", () => {
  assert.equal(canAccessQuote({ id: "u1", isAdmin: false }, { ownerId: "u1" }), true);
  assert.equal(canAccessQuote({ id: "u2", isAdmin: false }, { ownerId: "u1" }), false);
  assert.equal(canAccessQuote({ id: "admin", isAdmin: true }, { ownerId: "u1" }), true);
});

// ─── Validación ──────────────────────────────────────────────────────────────

test("cliente nuevo: nombre y WhatsApp o mail obligatorios, CUIT válido", () => {
  assert.equal(quickClientSchema.safeParse({ name: "Hotel" }).success, false);
  assert.equal(quickClientSchema.safeParse({ name: "Hotel", whatsapp: "11 5555-0101" }).success, true);
  assert.equal(quickClientSchema.safeParse({ name: "Hotel", email: "a@b.com" }).success, true);
  assert.equal(quickClientSchema.safeParse({ name: "Hotel", email: "no-es-mail" }).success, false);
  assert.equal(quickClientSchema.safeParse({ name: "Hotel", email: "a@b.com", taxId: "30-12345678-0" }).success, false);
  assert.equal(quickClientSchema.safeParse({ name: "H", email: "a@b.com" }).success, false);
});

test("pedido de descuento: hace falta un comentario; la decisión valida el % o el precio", () => {
  assert.equal(discountRequestSchema.safeParse({ quoteId: "q", itemId: null, comment: "" }).success, false);
  assert.equal(discountRequestSchema.safeParse({ quoteId: "q", itemId: "i", comment: "Compra 10" }).success, true);
  assert.equal(discountDecisionSchema.safeParse({ requestId: "r", decision: "approve", mode: "percent", percent: 150 }).success, false);
  assert.equal(discountDecisionSchema.safeParse({ requestId: "r", decision: "approve", mode: "price", price: 90 }).success, true);
  assert.equal(discountDecisionSchema.safeParse({ requestId: "r", decision: "reject" }).success, true);
  assert.equal(settingsSchema.safeParse({ nextNumber: 0, validityDays: 7, terms: "" }).success, false);
});
