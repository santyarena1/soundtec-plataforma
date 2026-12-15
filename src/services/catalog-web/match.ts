/**
 * Catálogo web de una marca → «nuevos detectados» y productos a crear (puro, con tests).
 * Usa la misma detección que Hall Research (new-detection) y le suma un cruce
 * por marca: «HUB» en la web es el «PRO HUB» que ya tenemos.
 */

import type { NormalizedProduct } from "@/services/sync/types";
import {
  detectNewItems,
  normalizeCode,
  type BrandDetectionSummary,
  type CatalogCandidate,
  type DetectionResult,
} from "@/services/sync/new-detection";

export const CATALOG_WEB_IMAGE_SOURCE = "catalogo-web";
export const CATALOG_WEB_RAW_KEY = "catalogoWeb";

export interface ScannedProduct {
  code: string;
  url: string;
  name?: string;
  description?: string;
  imageUrl?: string;
  category?: string;
}

/** Lo que quedó de recorrer la web de una marca (se guarda entre lotes de la corrida). */
export interface BrandScan {
  key: string;
  brand: string;
  site: string;
  checkedAt: string;
  products: ScannedProduct[];
  excluded: Record<string, number>;
  error?: string;
}

function tokens(code: string): string[] {
  return normalizeCode(code).split(/[\s\-\/]+/).filter(Boolean);
}

/** ¿El código aparece entero (como palabras seguidas) dentro de algún código de la marca? */
export function knownWithinBrand(code: string, brandCodes: string[]): string[] {
  const wanted = tokens(code);
  if (wanted.length === 0) return [];
  const hits: string[] = [];
  const seen = new Set<string>();
  for (const existing of brandCodes) {
    const key = normalizeCode(existing);
    if (seen.has(key)) continue;
    seen.add(key);
    const have = tokens(existing);
    for (let i = 0; i + wanted.length <= have.length; i++) {
      if (wanted.every((token, j) => have[i + j] === token)) {
        hits.push(existing);
        break;
      }
    }
  }
  return hits;
}

export function toCandidate(product: ScannedProduct, brand: string): CatalogCandidate {
  return {
    sku: product.code,
    name: product.name,
    brand,
    category: product.category,
    url: product.url,
    imageUrl: product.imageUrl,
  };
}

function excludedList(map: Record<string, number>): BrandDetectionSummary["excluded"] {
  return Object.entries(map)
    .filter(([, count]) => count > 0)
    .map(([reason, count]) => ({ reason, count }));
}

/**
 * Detección de una marca: lo que ya está (por código exacto, sin guiones, alias,
 * serie cargada por modelo o como palabra dentro de un código de la marca) no se ofrece.
 */
export function detectForBrand(
  scan: BrandScan,
  allCodes: string[],
  brandCodes: string[],
  inSystem: number,
  ignored: string[]
): { result: DetectionResult; summary: BrandDetectionSummary } {
  const candidates: CatalogCandidate[] = [];
  const variants: DetectionResult["variants"] = [];
  const seen = new Set<string>();
  for (const product of scan.products) {
    const code = normalizeCode(product.code);
    if (!code || seen.has(code)) continue;
    seen.add(code);
    const within = knownWithinBrand(code, brandCodes);
    if (within.length > 0 && !within.some((existing) => normalizeCode(existing) === code)) {
      variants.push({ sku: code, existing: within.slice(0, 6) });
      continue;
    }
    candidates.push(toCandidate({ ...product, code }, scan.brand));
  }
  const base = detectNewItems(candidates, allCodes, ignored);
  const result: DetectionResult = { ...base, variants: [...variants, ...base.variants] };
  const excluded = { ...scan.excluded };
  if (result.families) excluded["páginas de familia sin un modelo concreto"] = (excluded["páginas de familia sin un modelo concreto"] ?? 0) + result.families;
  if (result.variants.length) excluded["ya cargados con otro sufijo o color"] = (excluded["ya cargados con otro sufijo o color"] ?? 0) + result.variants.length;
  if (result.ignored) excluded["descartados antes"] = (excluded["descartados antes"] ?? 0) + result.ignored;
  return {
    result,
    summary: {
      brand: scan.brand,
      site: scan.site,
      inWeb: seen.size,
      inSystem,
      detected: result.items.length,
      excluded: excludedList(excluded),
      error: scan.error,
    },
  };
}

/** Junta las detecciones de varias marcas en una sola corrida. */
export function mergeDetections(parts: Array<{ result: DetectionResult; summary: BrandDetectionSummary }>, maxItems: number): DetectionResult {
  const items = parts.flatMap((part) => part.result.items).slice(0, maxItems);
  return {
    items,
    variants: parts.flatMap((part) => part.result.variants),
    hidden: parts.reduce((sum, part) => sum + part.result.hidden, 0),
    families: parts.reduce((sum, part) => sum + part.result.families, 0),
    ignored: parts.reduce((sum, part) => sum + part.result.ignored, 0),
    brands: parts.map((part) => part.summary),
  };
}

/**
 * Producto nuevo aprobado: ficha básica de la web oficial (nombre, código, foto,
 * descripción y link), sin precio («Consultá precio») hasta que llegue una lista.
 */
export function toNewCatalogProduct(product: ScannedProduct, brand: string, fetchedAt: string): NormalizedProduct {
  const code = normalizeCode(product.code);
  // Como el resto del catálogo: el nombre es el código y la descripción del fabricante va en originalName.
  const title = product.name?.trim() || code;
  const description = product.description?.trim();
  return {
    matchField: "supplierSku",
    matchValue: code,
    name: code,
    originalName: title,
    modelNumber: code,
    brandName: brand,
    shortDescription: description,
    longDescription: description,
    vendorProductUrl: product.url,
    requiresQuote: true,
    baseCostUsd: 0,
    supplierCategoryPath: product.category,
    images: product.imageUrl ? [{ url: product.imageUrl, isPrimary: true, source: CATALOG_WEB_IMAGE_SOURCE, alt: `${brand} ${code}` }] : undefined,
    rawKey: CATALOG_WEB_RAW_KEY,
    raw: { url: product.url, fetchedAt },
  };
}
