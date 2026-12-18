import { test } from "node:test";
import assert from "node:assert/strict";
import { expiredText, quoterPanelHiddenOn, validityText, whatsappMessage } from "./core";
import { briefText, internalKeysIn, lineImages, PUBLIC_SHEET_SELECT, sellerMailHref, sellerWhatsAppHref, sellerWhatsAppNumber, toPublicSheet, whatsAppDisplay, type PublicSheetSource } from "./public-view";

// ─── Validez: un solo texto profesional en todos lados ─────────────────────

test("validez: «Validez de la cotización: hasta el…», nunca «Vale hasta»", () => {
  const until = new Date("2026-12-25T23:59:00-03:00");
  assert.equal(validityText(until), "Validez de la cotización: hasta el 25/12/2026");
  assert.match(expiredText(until), /^Esta cotización venció el 25\/12\/2026\./);
  const wa = whatsappMessage({ number: "COTR-0007", totalUsd: 10, validUntil: until, url: "https://x/cotizacion/abc" });
  assert.match(wa, /Validez de la cotización: hasta el 25\/12\/2026\./);
  assert.doesNotMatch(wa, /Vale hasta/);
});

// ─── Panel flotante ─────────────────────────────────────────────────────────

test("panel del Cotizador: no se abre en «Mis cotizaciones» ni en la cotización completa", () => {
  assert.equal(quoterPanelHiddenOn("/portal/cotizaciones"), true);
  assert.equal(quoterPanelHiddenOn("/portal/cotizaciones/abc123"), true);
  assert.equal(quoterPanelHiddenOn("/portal/products"), false);
  assert.equal(quoterPanelHiddenOn("/portal/cotizacionesX"), false);
});

// ─── Contacto del vendedor ──────────────────────────────────────────────────

test("WhatsApp del vendedor: celular sí, fijo de SOUNDTEC o vacío no", () => {
  const href = sellerWhatsAppHref("11 5555-0101", "COTR-0010", "Ana Pérez");
  assert.ok(href);
  assert.match(href!, /^https:\/\/wa\.me\/5491155550101\?text=/);
  assert.equal(decodeURIComponent(href!.split("text=")[1]!), "Hola Ana, te escribo por la cotización COTR-0010");
  assert.equal(whatsAppDisplay(sellerWhatsAppNumber("11 5555-0101")), "+54 9 11 5555-0101");
  assert.equal(whatsAppDisplay(sellerWhatsAppNumber("351 412-3456")), "+54 9 351 412-3456");
  assert.equal(sellerWhatsAppHref("+54 11 4586-0400", "COTR-0010"), null);
  assert.equal(sellerWhatsAppHref(null, "COTR-0010"), null);
  assert.equal(sellerWhatsAppHref("  ", "COTR-0010"), null);
  assert.equal(sellerMailHref("ana@soundtec.com.ar", "COTR-0010"), "mailto:ana@soundtec.com.ar?subject=Cotizaci%C3%B3n%20COTR-0010");
});

// ─── Tabla: descripción breve y fotos ───────────────────────────────────────

test("descripción breve: corta en palabra entera y con «…»", () => {
  assert.equal(briefText(null), null);
  assert.equal(briefText("  Corta  "), "Corta");
  const long = "Codificador y decodificador de video 4K60 4:4:4 HDR sobre red Ethernet con audio Dante y conmutación sin cortes entre fuentes";
  const brief = briefText(long, 60)!;
  assert.ok(brief.length <= 61, brief);
  assert.ok(brief.endsWith("…"));
  assert.ok(long.startsWith(brief.slice(0, -1)));
});

test("fotos de la línea: la de la cotización primero, sin repetir y con tope", () => {
  assert.deepEqual(lineImages("a.jpg", ["b.jpg", "a.jpg", "", null, "c.jpg"]), ["a.jpg", "b.jpg", "c.jpg"]);
  assert.deepEqual(lineImages(null, []), []);
  assert.equal(lineImages("x", Array.from({ length: 40 }, (_, i) => `${i}.jpg`), 20).length, 20);
});

// ─── Ficha pública: lista cerrada de campos ─────────────────────────────────

const source = {
  id: "p1",
  normalizedName: "DM-NVX-385",
  modelNumber: "DM-NVX-385",
  originalName: "DM NVX 385 encoder",
  shortDescription: "Codificador/decodificador AV sobre red",
  longDescription: "Línea 1\nLínea 2",
  keyFeatures: ["4K60", 3, ""],
  translatedAt: new Date(),
  specifications: [{ label: "Video", value: "4K" }],
  documents: [{ name: "Manual", url: "https://x/manual.pdf" }],
  badges: null,
  videoUrl: null,
  widthCm: 21.5,
  heightCm: null,
  depthCm: null,
  weight: "1.2",
  manufacturerItem: "6513806",
  productLine: "DM NVX",
  isCrestronHomeCompatible: false,
  brand: { name: "Crestron" },
  category: { name: "Video sobre IP" },
  images: [{ url: "https://img/1.jpg", alt: null }, { url: "", alt: null }],
  // Campos internos que podrían venir de una consulta mal hecha: no tienen que pasar.
  baseCostUsd: 1000,
  marginPercent: 30,
  supplierName: "Mayorista X",
  stockQuantity: 4,
  internalSku: "T-123",
  listPriceUsd: 5148,
};

test("ficha pública: arma la ficha y deja afuera costos, márgenes, stock y proveedor", () => {
  const sheet = toPublicSheet(source as unknown as PublicSheetSource);
  assert.equal(sheet.title, "DM-NVX-385");
  assert.equal(sheet.model, null, "el modelo igual al nombre no se repite");
  assert.equal(sheet.subtitle, "Codificador/decodificador AV sobre red");
  assert.equal(sheet.brand, "Crestron");
  assert.deepEqual(sheet.keyFeatures, ["4K60"]);
  assert.deepEqual(sheet.images, [{ url: "https://img/1.jpg", alt: "DM-NVX-385" }]);
  assert.equal(sheet.weight, 1.2);
  assert.deepEqual(internalKeysIn(sheet), []);
  const json = JSON.stringify(sheet).toLowerCase();
  for (const word of ["basecost", "margin", "supplier", "stockquantity", "internalsku", "listprice", "mayorista"]) {
    assert.ok(!json.includes(word), `la ficha no tiene que llevar «${word}»`);
  }
});

test("ficha pública: la consulta a la base no pide campos internos", () => {
  assert.deepEqual(internalKeysIn(PUBLIC_SHEET_SELECT), []);
});

test("control de campos internos: los detecta en cualquier nivel", () => {
  assert.deepEqual(internalKeysIn({ lines: [{ name: "x", listPriceUsd: 1 }], seller: { name: "y" } }), ["lines[0].listPriceUsd"]);
  assert.deepEqual(internalKeysIn({ totals: { totalUsd: 1, discountUsd: 0 }, issuedAt: new Date() }), []);
  assert.deepEqual(internalKeysIn({ a: { costUsd: 1, conditionLabel: "x" } }).sort(), ["a.conditionLabel", "a.costUsd"]);
});
