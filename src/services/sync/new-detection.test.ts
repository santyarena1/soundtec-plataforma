import { test } from "node:test";
import assert from "node:assert/strict";
import { compactCode, detectNewItems, isFamilyPage, markDetected, pendingCount, readStoredDetection, type CatalogCandidate } from "./new-detection";

const existing = ["AT-OME-MS42", "HT-EUROPA4-2", "AT-LC-H2H-1M", "AT-LC-H2H-2M", "JAV-CNTL-H1611"];

function detect(candidates: CatalogCandidate[], ignored: string[] = []) {
  return detectNewItems(candidates, existing, ignored);
}

test("lo que ya existe no se ofrece, aunque el código venga con otros guiones o en minúsculas", () => {
  const result = detect([{ sku: "at-ome-ms42" }, { sku: "HT-EUROPA-4-2" }]);
  assert.equal(result.items.length, 0);
  assert.equal(compactCode("HT-EUROPA-4-2"), compactCode("HT-EUROPA4-2"));
});

test("un alias (formerly / aka) que existe cuenta como existente", () => {
  const result = detect([{ sku: "JAV-NEW-1", aliases: ["JAV-CNTL-H1611"] }]);
  assert.equal(result.items.length, 0);
});

test("un modelo nuevo de verdad queda pendiente con sus datos", () => {
  const result = detect([{ sku: "CP-CALI-B1401", name: "Calipso Mini Videobar", brand: "Captivate", category: "Cameras", url: "https://hallresearch.com/product/cp-cali-b1401" }]);
  assert.equal(result.items.length, 1);
  assert.deepEqual(result.items[0], {
    sku: "CP-CALI-B1401",
    name: "Calipso Mini Videobar",
    brand: "Captivate",
    category: "Cameras",
    url: "https://hallresearch.com/product/cp-cali-b1401",
    imageUrl: undefined,
    status: "pending",
  });
});

test("ocultos en la web, páginas de familia y descartados no se ofrecen (pero se cuentan)", () => {
  const result = detect(
    [
      { sku: "HT-HV24", hidden: true },
      { sku: "" },
      { sku: "CHD-SFXX" },
      { sku: "HT-HV-MNT43*" },
      { sku: "HD-DE-S / HD-DE-D" },
      { sku: "AT-GAIN-120" },
    ],
    ["at-gain-120"]
  );
  assert.equal(result.items.length, 0);
  assert.equal(result.hidden, 1);
  assert.equal(result.families, 4);
  assert.equal(result.ignored, 1);
});

test("una serie cuyos modelos ya están cargados con sufijo va a «variantes», no a nuevos", () => {
  const result = detect([{ sku: "AT-LC-H2H" }]);
  assert.equal(result.items.length, 0);
  assert.deepEqual(result.variants, [{ sku: "AT-LC-H2H", existing: ["AT-LC-H2H-1M", "AT-LC-H2H-2M"] }]);
});

test("páginas de familia", () => {
  assert.equal(isFamilyPage("CHD-SFXX"), true);
  assert.equal(isFamilyPage("JAV-LINK-U10XX-HD"), true);
  assert.equal(isFamilyPage("AT-OME-MS42"), false);
});

test("repetidos en el catálogo se ofrecen una sola vez", () => {
  assert.equal(detect([{ sku: "AT-NEW-1" }, { sku: "at-new-1" }]).items.length, 1);
});

test("lo guardado se lee, se marca y se cuentan pendientes", () => {
  const stored = readStoredDetection({ newDetected: { checkedAt: "2026-12-15", items: [{ sku: "A-1", status: "pending" }, { sku: "B-2", status: "pending" }, { bad: true }], hidden: 2 } });
  assert.ok(stored);
  assert.equal(stored!.items.length, 2);
  assert.equal(pendingCount(stored), 2);
  const marked = markDetected(stored!, [{ sku: "a-1", status: "created", productId: "p1" }]);
  assert.equal(marked.items[0].status, "created");
  assert.equal(marked.items[0].productId, "p1");
  assert.equal(stored!.items[0].status, "pending", "no modifica el original");
  assert.equal(pendingCount(marked), 1);
  assert.equal(readStoredDetection({}), null);
  assert.equal(readStoredDetection(null), null);
});

test("cables por largo: CHD-JAV4K-DE10 es variante de CHD-JAV4K-DE; AT-OME-MS42 no lo es de AT-OME-MS4", async () => {
  const { isVariantOf } = await import("./new-detection");
  assert.equal(isVariantOf("CHD-JAV4K-DE10", "CHD-JAV4K-DE"), true);
  assert.equal(isVariantOf("AT-LC-H2H-1M", "AT-LC-H2H"), true);
  assert.equal(isVariantOf("AT-OME-MS42", "AT-OME-MS4"), false);
  const result = detectNewItems([{ sku: "CHD-JAV4K-DE" }], ["CHD-JAV4K-DE10", "CHD-JAV4K-DE15", "CHD-JAV4K-DE10"]);
  assert.deepEqual(result.variants, [{ sku: "CHD-JAV4K-DE", existing: ["CHD-JAV4K-DE10", "CHD-JAV4K-DE15"] }]);
});

test("un modelo con color separado por espacio (BSP125 BLK) cuenta como la serie BSP125 ya cargada", () => {
  const result = detectNewItems([{ sku: "BSP125" }, { sku: "BSP12" }], ["BSP125 BLK", "BSP125 WH"]);
  assert.deepEqual(result.variants, [{ sku: "BSP125", existing: ["BSP125 BLK", "BSP125 WH"] }]);
  assert.deepEqual(result.items.map((item) => item.sku), ["BSP12"]);
});
