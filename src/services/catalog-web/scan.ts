/**
 * Recorre la web de una marca: sitemap → fichas de producto → códigos.
 * Solo se abren las fichas cuyo código todavía no tenemos (las demás ya están),
 * con tope por corrida, así cada marca son pocas páginas por semana.
 */

import { compactCode, normalizeCode } from "@/services/sync/new-detection";
import { CatalogWebBlockedError, politeGet } from "./fetcher";
import { isSitemapIndex, parsePage, parseSitemapLocs } from "./html";
import { knownWithinBrand, type BrandScan, type ScannedProduct } from "./match";
import type { CatalogWebSource, ListedPage } from "./sources";

/** Fichas que se abren como mucho por marca y corrida. */
const MAX_PAGES_PER_RUN = 30;
const MAX_CHILD_SITEMAPS = 5;

async function sitemapUrls(source: CatalogWebSource): Promise<string[]> {
  const urls: string[] = [];
  for (const sitemap of source.sitemaps) {
    const xml = await politeGet(sitemap);
    if (!xml) continue;
    if (!isSitemapIndex(xml)) {
      urls.push(...parseSitemapLocs(xml));
      continue;
    }
    for (const child of parseSitemapLocs(xml).slice(0, MAX_CHILD_SITEMAPS)) {
      const childXml = await politeGet(child);
      if (childXml) urls.push(...parseSitemapLocs(childXml));
    }
  }
  return urls;
}

function isKnown(code: string, compactCodes: Set<string>, brandCodes: string[]): boolean {
  return compactCodes.has(compactCode(code)) || knownWithinBrand(code, brandCodes).length > 0;
}

function fromListing(page: ListedPage): ScannedProduct {
  return { code: normalizeCode(page.code), url: page.url, name: page.name, category: page.category };
}

export async function scanBrand(source: CatalogWebSource, allCodes: string[], brandCodes: string[]): Promise<BrandScan> {
  const scan: BrandScan = { key: source.key, brand: source.brandName, site: source.site, checkedAt: new Date().toISOString(), products: [], excluded: {} };
  const compactCodes = new Set(allCodes.map(compactCode));
  try {
    const { pages, excluded } = source.pickPages(await sitemapUrls(source));
    scan.excluded = { ...excluded };
    if (pages.length === 0) {
      return { ...scan, error: "No se encontraron fichas de producto en el sitemap (¿cambió la web?)." };
    }
    let opened = 0;
    for (const page of pages) {
      if (isKnown(page.code, compactCodes, brandCodes)) {
        scan.products.push(fromListing(page));
        continue;
      }
      if (opened >= MAX_PAGES_PER_RUN) {
        scan.products.push(fromListing(page));
        scan.excluded["fichas sin abrir (quedan para la próxima corrida)"] = (scan.excluded["fichas sin abrir (quedan para la próxima corrida)"] ?? 0) + 1;
        continue;
      }
      opened++;
      const html = await politeGet(page.url);
      if (!html) {
        scan.excluded["fichas que ya no existen (404)"] = (scan.excluded["fichas que ya no existen (404)"] ?? 0) + 1;
        continue;
      }
      const products = source.readPage(parsePage(html, page.url), page);
      if (products.length === 0) {
        scan.excluded["páginas de familia sin un modelo concreto"] = (scan.excluded["páginas de familia sin un modelo concreto"] ?? 0) + 1;
        continue;
      }
      for (const product of products) {
        scan.products.push({ ...product, code: normalizeCode(product.code), url: page.url, category: product.category ?? page.category });
      }
    }
    return scan;
  } catch (error) {
    const message = error instanceof Error ? error.message : "No se pudo leer la web.";
    return { ...scan, error: error instanceof CatalogWebBlockedError ? `Bloqueado: ${message}` : message };
  }
}
