import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isPathAllowed, parseRobots } from "./robots";
import { decodeEntities, isSitemapIndex, parsePage, parseSitemapLocs } from "./html";
import { bluesoundProfessional, brightSign, flatPanelAudio } from "./sources";
import { detectForBrand, knownWithinBrand, mergeDetections, toNewCatalogProduct, type BrandScan } from "./match";
import { readStoredDetection } from "@/services/sync/new-detection";

const fixture = (name: string) => readFileSync(join(__dirname, "__fixtures__", name), "utf8");
const UA = "SoundtecPortal-CatalogCheck/1.0 (+https://www.soundtecportal.com.ar)";

test("robots: Crawl-delay global antes del primer User-agent (BrightSign) y rutas de WordPress (FlatPanel)", () => {
  const brightsign = parseRobots("Crawl-delay: 10\n# START YOAST BLOCK\nUser-agent: *\nDisallow:\n\nSitemap: https://www.brightsign.biz/sitemap_index.xml", UA);
  assert.equal(brightsign.crawlDelaySec, 10);
  assert.equal(isPathAllowed(brightsign, "/brightsign-players/series-5/xt5/"), true);

  const flatpanel = parseRobots("User-agent: *\nDisallow: /wp-admin/\nAllow: /wp-admin/admin-ajax.php\nCrawl-delay: 10", UA);
  assert.equal(flatpanel.crawlDelaySec, 10);
  assert.equal(isPathAllowed(flatpanel, "/wp-admin/options.php"), false);
  assert.equal(isPathAllowed(flatpanel, "/wp-admin/admin-ajax.php"), true);
  assert.equal(isPathAllowed(flatpanel, "/dml500/"), true);
});

test("robots: comodines, fin de ruta y grupo propio por sobre el de «*»", () => {
  const rules = parseRobots("User-agent: *\nDisallow: /*category/category*\nDisallow: /*.pdf$\n\nUser-agent: SoundtecPortal-CatalogCheck\nDisallow: /privado/", UA);
  assert.deepEqual(rules.disallow, ["/privado/"]);
  const generic = parseRobots("User-agent: *\nDisallow: /*category/category*\nDisallow: /*.pdf$", "OtroBot/1.0");
  assert.equal(isPathAllowed(generic, "/x/category/category-2"), false);
  assert.equal(isPathAllowed(generic, "/manual.pdf"), false);
  assert.equal(isPathAllowed(generic, "/manual.pdf?v=2"), true);
  assert.equal(isPathAllowed(parseRobots("", UA), "/lo-que-sea"), true);
});

test("sitemap: índice vs listado y entidades", () => {
  assert.equal(isSitemapIndex('<sitemapindex xmlns="x"><sitemap><loc>https://a.com/sitemap-0.xml</loc></sitemap></sitemapindex>'), true);
  assert.equal(isSitemapIndex(fixture("flatpanel-pages.xml")), false);
  assert.deepEqual(parseSitemapLocs("<urlset><url><loc> https://a.com/?a=1&amp;b=2 </loc></url></urlset>"), ["https://a.com/?a=1&b=2"]);
  assert.equal(decodeEntities("Dante&#8482; &amp; AES67 &hellip;"), "Dante™ & AES67 …");
});

test("Bluesound Professional: fichas /product/ con el código adelante; el resto del sitio no", () => {
  const { pages, excluded } = bluesoundProfessional.pickPages(parseSitemapLocs(fixture("bluesound-sitemap.xml")));
  const codes = pages.map((page) => page.code);
  assert.ok(codes.includes("B100S"));
  assert.ok(codes.includes("BSP1000"));
  assert.ok(codes.includes("HUB"));
  assert.ok(!codes.some((code) => code.startsWith("USING")), "las notas del blog no son productos");
  assert.equal(excluded["página de productos archivados"], 1);
  assert.equal(pages.find((page) => page.code === "B400S")?.name, "B400S 4 Zone Streamer");
});

test("Bluesound Professional: la ficha da título, bajada y código", () => {
  const url = "https://bluesoundprofessional.com/product/hub/";
  const [product] = bluesoundProfessional.readPage(parsePage(fixture("bluesound-hub.html"), url), { url, code: "HUB" });
  assert.equal(product.code, "HUB");
  assert.equal(product.name, "Networked Streaming");
  assert.equal(product.description, "Networked Streaming");
});

test("FlatPanel Audio: solo las páginas con código de modelo; la ficha trae foto y bajada", () => {
  const { pages, excluded } = flatPanelAudio.pickPages(parseSitemapLocs(fixture("flatpanel-pages.xml")));
  assert.deepEqual(pages.map((page) => page.code).sort(), ["DML500", "DML500A", "DML500W", "LS118", "LS208", "LS212"]);
  assert.ok((excluded["páginas que no son de producto (contacto, novedades, formularios)"] ?? 0) >= 15);
  const url = "https://flatpanelaudio.com/dml500/";
  const [product] = flatPanelAudio.readPage(parsePage(fixture("flatpanel-dml500.html"), url), { url, code: "DML500" });
  assert.equal(product.code, "DML500");
  assert.equal(product.name, "High output Distributed Mode Loudspeaker (DML)");
  assert.equal(product.imageUrl, "https://flatpanelaudio.com/wp-content/uploads/DML500-2400x2400-1.png");
});

test("BrightSign: modelos de cada serie en inglés; accesorios, series y servicios afuera con su motivo", () => {
  const { pages, excluded } = brightSign.pickPages(parseSitemapLocs(fixture("brightsign-page-sitemap.xml")));
  assert.deepEqual(pages.map((page) => page.code).sort(), ["AU5", "HD6", "LS5", "XD6", "XT5"]);
  assert.equal(pages.find((page) => page.code === "XT5")?.category, "Players Series 5");
  assert.equal(excluded["página de accesorios (cables y soportes, no se ofrecen)"], 1);
  assert.equal(excluded["páginas de serie (familia, sin código)"], 3);
});

test("BrightSign: la ficha del modelo XT5 se abre en sus códigos XT245, XT1145 y XT2145", () => {
  const url = "https://www.brightsign.biz/brightsign-players/series-5/xt5/";
  const products = brightSign.readPage(parsePage(fixture("brightsign-xt5.html"), url), { url, code: "XT5", category: "Players Series 5" });
  assert.deepEqual(products.map((product) => product.code), ["XT245", "XT1145", "XT2145"]);
  assert.equal(products[0].imageUrl, "https://www.brightsign.biz/wp-content/uploads/2023/04/XT5_ContentLarge-e1682994409813.png");
  assert.equal(products[0].name, "XT5 Digital Signage Player");
  assert.equal(products[0].category, "Players Series 5");
});

test("cruce por marca: «HUB» es el «PRO HUB» y «PENDANT KIT» el «PENDANT KIT BLK»; no confunde partes de palabras", () => {
  const brand = ["PRO HUB", "PENDANT KIT BLK", "BSP125 BLK", "BSP125", "CS1 BPR"];
  assert.deepEqual(knownWithinBrand("HUB", brand), ["PRO HUB"]);
  assert.deepEqual(knownWithinBrand("PENDANT KIT", brand), ["PENDANT KIT BLK"]);
  assert.deepEqual(knownWithinBrand("CS1", brand), ["CS1 BPR"]);
  assert.deepEqual(knownWithinBrand("BSP12", brand), []);
  assert.deepEqual(knownWithinBrand("", brand), []);
});

function scan(products: BrandScan["products"], excluded: Record<string, number> = {}): BrandScan {
  return { key: "bluesound-professional", brand: "Bluesound Professional", site: "https://bluesoundprofessional.com", checkedAt: "2026-12-15T00:00:00Z", products, excluded };
}

test("detección por marca: lo que ya está no se ofrece y el resumen explica qué quedó afuera", () => {
  const brandCodes = ["B100S", "PRO HUB", "BSP125 BLK", "BSP125"];
  const { result, summary } = detectForBrand(
    scan(
      [
        { code: "B100S", url: "https://x/b100s" },
        { code: "HUB", url: "https://x/hub" },
        { code: "BSP125", url: "https://x/bsp125" },
        { code: "B300S", url: "https://x/b300s", name: "B300S Streamer" },
        { code: "B900S", url: "https://x/b900s" },
        { code: "b300s", url: "https://x/b300s-duplicada" },
      ],
      { "página de productos archivados": 1 }
    ),
    [...brandCodes, "AT-OME-MS42"],
    brandCodes,
    33,
    ["B900S"]
  );
  assert.deepEqual(result.items.map((item) => item.sku), ["B300S"]);
  assert.equal(result.items[0].brand, "Bluesound Professional");
  assert.equal(summary.inWeb, 5);
  assert.equal(summary.inSystem, 33);
  assert.equal(summary.detected, 1);
  assert.deepEqual(summary.excluded, [
    { reason: "página de productos archivados", count: 1 },
    { reason: "ya cargados con otro sufijo o color", count: 1 },
    { reason: "descartados antes", count: 1 },
  ]);
});

test("varias marcas se juntan en una corrida y el resumen se puede leer de vuelta", () => {
  const a = detectForBrand(scan([{ code: "B300S", url: "u" }]), [], [], 0, []);
  const b = detectForBrand({ ...scan([], {}), key: "brightsign", brand: "BrightSign", site: "https://www.brightsign.biz", error: "Bloqueado: HTTP 403" }, [], [], 0, []);
  const merged = mergeDetections([a, b], 300);
  assert.equal(merged.items.length, 1);
  assert.equal(merged.brands?.length, 2);
  const stored = readStoredDetection({ newDetected: { checkedAt: "x", ...merged } });
  assert.equal(stored?.brands?.[1].error, "Bloqueado: HTTP 403");
  assert.equal(stored?.brands?.[0].detected, 1);
});

test("producto nuevo aprobado: ficha básica sin precio, con foto y link oficial", () => {
  const product = toNewCatalogProduct(
    { code: "xt245", url: "https://www.brightsign.biz/brightsign-players/series-5/xt5/", name: "XT5 Digital Signage Player", description: "Player 8K", imageUrl: "https://www.brightsign.biz/xt5.png", category: "Players Series 5" },
    "BrightSign",
    "2026-12-15T00:00:00Z"
  );
  assert.equal(product.matchField, "supplierSku");
  assert.equal(product.matchValue, "XT245");
  assert.equal(product.modelNumber, "XT245");
  assert.equal(product.name, "XT245");
  assert.equal(product.originalName, "XT5 Digital Signage Player");
  assert.equal(product.brandName, "BrightSign");
  assert.equal(product.requiresQuote, true);
  assert.equal(product.baseCostUsd, 0);
  assert.equal(product.vendorProductUrl, "https://www.brightsign.biz/brightsign-players/series-5/xt5/");
  assert.equal(product.supplierCategoryPath, "Players Series 5");
  assert.deepEqual(product.images, [{ url: "https://www.brightsign.biz/xt5.png", isPrimary: true, source: "catalogo-web", alt: "BrightSign XT245" }]);
  assert.equal(toNewCatalogProduct({ code: "LS212", url: "u" }, "FlatPanel Audio", "t").originalName, "LS212");
});
