import { test } from "node:test";
import assert from "node:assert/strict";
import { toCatalogCandidate, toNewHallProduct } from "./detect";
import { detectNewItems } from "@/services/sync/new-detection";
import type { HallResearchProduct } from "./types";

function product(overrides: Partial<HallResearchProduct> & { sub?: string; header?: string; brand?: string; category?: string }): HallResearchProduct {
  return {
    id: overrides.uid ?? "x",
    uid: overrides.uid ?? "cp-cali-b1401",
    tags: overrides.tags ?? ["Cameras", "New Products"],
    data: {
      brand: overrides.brand ?? "captivate",
      category: overrides.category ?? "cameras",
      header: [{ type: "heading1", text: overrides.header ?? "Calipso Mini Videobar" }],
      sub_header: overrides.sub === "" ? [] : [{ type: "heading2", text: overrides.sub ?? "CP-CALI-B1401" }],
      slideshow_images: [{ image: { url: "https://images.prismic.io/hallresearch/cali.png" } }],
      overview_paragraph_full: [{ type: "paragraph", text: "Videobar con cámara 4K." }],
      features_body: [{ type: "list-item", text: "Cámara 4K" }],
    },
  };
}

test("candidato: código, nombre, marca, categoría, link y foto", () => {
  const c = toCatalogCandidate(product({}));
  assert.equal(c.sku, "CP-CALI-B1401");
  assert.equal(c.name, "Calipso Mini Videobar");
  assert.equal(c.brand, "Captivate");
  assert.equal(c.category, "Cameras");
  assert.equal(c.url, "https://hallresearch.com/product/cp-cali-b1401");
  assert.equal(c.imageUrl, "https://images.prismic.io/hallresearch/cali.png");
  assert.equal(c.hidden, false);
});

test("oculto en la web y página de familia sin código", () => {
  assert.equal(toCatalogCandidate(product({ tags: ["hidden", "Monitors"] })).hidden, true);
  const family = toCatalogCandidate(product({ uid: "omnistream", sub: "" }));
  assert.equal(family.sku, "");
  const result = detectNewItems([family], []);
  assert.equal(result.families, 1);
});

test("«formerly» y la URL sirven de alias para no duplicar", () => {
  const c = toCatalogCandidate(product({ uid: "jav-cntl-h1611", sub: "JAV-CNTL-H1611 (formerly AT-DISP-CTRL)" }));
  assert.equal(c.sku, "JAV-CNTL-H1611");
  assert.ok(c.aliases?.includes("AT-DISP-CTRL"));
  assert.equal(detectNewItems([c], ["AT-DISP-CTRL"]).items.length, 0);
});

test("alta aprobada: sin precio («Consultá precio»), con marca, modelo y categoría de la lista", () => {
  const n = toNewHallProduct(product({}), "CP-CALI-B1401", "2026-12-15T00:00:00.000Z");
  assert.equal(n.matchField, "supplierSku");
  assert.equal(n.matchValue, "CP-CALI-B1401");
  assert.equal(n.name, "CP-CALI-B1401");
  assert.equal(n.preserveName, false);
  assert.equal(n.brandName, "Captivate");
  assert.equal(n.modelNumber, "CP-CALI-B1401");
  assert.equal(n.requiresQuote, true);
  assert.equal(n.baseCostUsd, 0);
  assert.equal(n.sourceCategoryPath, "Cameras");
  assert.equal(n.originalName, "Calipso Mini Videobar");
  assert.equal(n.images?.[0]?.isPrimary, true);
  assert.deepEqual(n.keyFeatures, ["Cámara 4K"]);
});

test("marca «hall» de la web es Hall Tech", () => {
  assert.equal(toCatalogCandidate(product({ brand: "hall" })).brand, "Hall Tech");
});
