import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_CHANGE_TEXT, compactChanges, fieldLabel, imageSetChange, listChange, relationChange } from "./change-diff";

test("fotos: mismas URLs y misma principal en otro orden = sin cambios", () => {
  const before = [{ url: "https://x/a.png", isPrimary: true }, { url: "https://x/b.png" }];
  const after = [{ url: "https://x/b.png" }, { url: "https://x/a.png", isPrimary: true }];
  assert.equal(imageSetChange(before, after), null);
});

test("fotos: una nueva y una sacada se cuentan", () => {
  const change = imageSetChange([{ url: "https://x/a.png", isPrimary: true }, { url: "https://x/b.png" }], [{ url: "https://x/a.png", isPrimary: true }, { url: "https://x/c.png" }]);
  assert.deepEqual(change, { field: "images", from: "2 fotos", to: "2 fotos (1 nueva, 1 sacada)" });
});

test("fotos: cambia solo la principal", () => {
  const change = imageSetChange([{ url: "a", isPrimary: true }, { url: "b" }], [{ url: "a" }, { url: "b", isPrimary: true }]);
  assert.equal(change?.to, "2 fotos (cambia la principal)");
});

test("fotos: de la foto del Excel a la galería oficial", () => {
  const change = imageSetChange([{ url: "https://excel/1.jpg", isPrimary: true }], [{ url: "https://web/1.png", isPrimary: true }, { url: "https://web/2.png" }]);
  assert.deepEqual(change, { field: "images", from: "1 foto", to: "2 fotos (2 nuevas, 1 sacada)" });
});

test("listas JSON: sin valor nuevo o igual = sin cambios", () => {
  const unit = { one: "característica", many: "características" };
  assert.equal(listChange("keyFeatures", ["a"], undefined, unit), null);
  assert.equal(listChange("keyFeatures", ["a", "b"], ["a", "b"], unit), null);
});

test("listas JSON: cuenta antes y después", () => {
  const unit = { one: "característica", many: "características" };
  assert.deepEqual(listChange("keyFeatures", null, ["a", "b"], unit), { field: "keyFeatures", from: null, to: "2 características" });
  assert.deepEqual(listChange("keyFeatures", ["a"], ["b"], unit), { field: "keyFeatures", from: "1 característica", to: "1 característica (con cambios)" });
});

test("relaciones: mismo conjunto = sin cambios; distinto = cantidades", () => {
  assert.equal(relationChange("relAccessory", ["1", "2"], ["2", "1"]), null);
  assert.deepEqual(relationChange("relAccessory", ["1"], ["1", "2"]), { field: "relAccessory", from: "1 producto", to: "2 productos" });
});

test("textos largos se recortan para no agrandar el registro", () => {
  const long = "x".repeat(MAX_CHANGE_TEXT + 50);
  const [change] = compactChanges([{ field: "longDescription", from: long, to: "corto" }]);
  assert.equal((change.from as string).length, MAX_CHANGE_TEXT + 1);
  assert.equal(change.to, "corto");
  assert.equal(compactChanges([{ field: "baseCostUsd", from: 10, to: 12 }])[0].to, 12);
});

test("etiquetas en castellano y campo desconocido tal cual", () => {
  assert.equal(fieldLabel("baseCostUsd"), "Costo USD");
  assert.equal(fieldLabel("images"), "Fotos");
  assert.equal(fieldLabel("algoRaro"), "algoRaro");
});

test("valores legibles: plata, stock, sí/no y vacío", async () => {
  const { formatChangeValue } = await import("./change-diff");
  assert.equal(formatChangeValue("baseCostUsd", 1060), "USD 1.060,00");
  assert.equal(formatChangeValue("stockStatus", "OUT_OF_STOCK"), "Sin stock");
  assert.equal(formatChangeValue("isActive", false), "no");
  assert.equal(formatChangeValue("shortDescription", null), "—");
  assert.equal(formatChangeValue("longDescription", "x".repeat(200), 10), "xxxxxxxxxx…");
  assert.equal(formatChangeValue("htmlContent", "<p><strong>Hola</strong> mundo</p>"), "Hola mundo");
});
