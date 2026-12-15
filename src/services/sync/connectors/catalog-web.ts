/**
 * Catálogos web de fabricantes (marcas sin conector propio: Bluesound
 * Professional, FlatPanel Audio, BrightSign).
 *
 * Solo detecta: recorre la web de cada marca (un lote por marca), y al terminar
 * lo que está publicado y no en el sistema queda como «nuevos detectados» en la
 * corrida. No toca productos existentes. Lo aprobado se crea con la ficha básica
 * de la web (nombre, código, foto, descripción, link) y «Consultá precio».
 */

import { prisma } from "@/lib/prisma";
import { getSetting, setSetting } from "@/lib/settings";
import { CATALOG_WEB_SOURCES, type CatalogWebSource } from "@/services/catalog-web/sources";
import { scanBrand } from "@/services/catalog-web/scan";
import { detectForBrand, mergeDetections, toNewCatalogProduct, type BrandScan } from "@/services/catalog-web/match";
import { MAX_DETECTED_ITEMS, normalizeCode } from "../new-detection";
import { getIgnoredNew, loadExistingProductCodes } from "../ignored-new";
import type { NormalizedProduct, ProductSourceConnector } from "../types";

export const CATALOG_WEB_SLUG = "catalog-web";

function scanKey(source: CatalogWebSource): string {
  return `sync.catalog_web.scan.${source.key}`;
}

function parseScan(raw: string, source: CatalogWebSource): BrandScan | null {
  try {
    const value = JSON.parse(raw) as BrandScan;
    return value && Array.isArray(value.products) && value.key === source.key ? value : null;
  } catch {
    return null;
  }
}

async function loadScans(): Promise<Array<{ source: CatalogWebSource; scan: BrandScan | null }>> {
  return Promise.all(CATALOG_WEB_SOURCES.map(async (source) => ({ source, scan: parseScan(await getSetting(scanKey(source), ""), source) })));
}

/** Códigos de los productos de una marca (los mismos campos que usa la detección). */
async function brandCodes(brandName: string): Promise<{ codes: string[]; count: number }> {
  const rows = await prisma.product.findMany({
    where: { brand: { name: { equals: brandName, mode: "insensitive" } } },
    select: { supplierSku: true, internalSku: true, modelNumber: true, normalizedName: true },
  });
  const codes = rows.flatMap((row) => [row.supplierSku, row.internalSku, row.modelNumber, row.normalizedName].filter((code): code is string => !!code?.trim()));
  return { codes, count: rows.length };
}

export const catalogWebConnector: ProductSourceConnector = {
  slug: CATALOG_WEB_SLUG,
  displayName: "Catálogos web de fabricantes",
  source: "CATALOG_WEB",
  matchField: "supplierSku",

  async fetchNormalized(opts) {
    const index = Math.max(0, opts?.offset ?? 0);
    const total = CATALOG_WEB_SOURCES.length;
    const source = CATALOG_WEB_SOURCES[index];
    if (source) {
      const [allCodes, brand] = await Promise.all([loadExistingProductCodes(), brandCodes(source.brandName)]);
      const scan = await scanBrand(source, allCodes, brand.codes);
      await setSetting(scanKey(source), JSON.stringify(scan), { description: `Último recorrido de ${source.site} (productos publicados, para «nuevos detectados»).` });
    }
    const done = index + 1 >= total;
    return {
      items: [],
      total,
      done,
      nextOffset: done ? null : index + 1,
    };
  },

  async detectNew() {
    const [scans, allCodes, ignored] = await Promise.all([loadScans(), loadExistingProductCodes(), getIgnoredNew(CATALOG_WEB_SLUG)]);
    const parts = await Promise.all(
      scans.map(async ({ source, scan }) => {
        const brand = await brandCodes(source.brandName);
        const effective: BrandScan = scan ?? {
          key: source.key,
          brand: source.brandName,
          site: source.site,
          checkedAt: "",
          products: [],
          excluded: {},
          error: "Todavía no se recorrió esta web.",
        };
        return detectForBrand(effective, allCodes, brand.codes, brand.count, ignored);
      })
    );
    return mergeDetections(parts, MAX_DETECTED_ITEMS);
  },

  async buildNewProducts(skus) {
    const scans = await loadScans();
    const fetchedAt = new Date().toISOString();
    const out: NormalizedProduct[] = [];
    for (const sku of skus) {
      const code = normalizeCode(sku);
      for (const { scan } of scans) {
        const product = scan?.products.find((item) => normalizeCode(item.code) === code);
        if (scan && product) {
          out.push(toNewCatalogProduct(product, scan.brand, fetchedAt));
          break;
        }
      }
    }
    return out;
  },
};
