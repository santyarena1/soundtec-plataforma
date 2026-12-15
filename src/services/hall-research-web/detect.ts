/**
 * Catálogo de hallresearch.com → candidatos a «nuevos detectados» y productos
 * nuevos aprobados por el admin (puro, con tests).
 */

import type { NormalizedProduct } from "@/services/sync/types";
import type { CatalogCandidate } from "@/services/sync/new-detection";
import { HALL_RESEARCH_PRODUCT_PAGE, normalizeSku, parseSubHeaderSkus } from "./catalog";
import { hallBrandLabel, richTextToPlain, titleCase, toNormalizedProduct } from "./normalize";
import type { HallResearchProduct } from "./types";

function isHidden(item: HallResearchProduct): boolean {
  return (item.tags ?? []).some((tag) => tag.trim().toLowerCase() === "hidden");
}

export function toCatalogCandidate(item: HallResearchProduct): CatalogCandidate {
  const { primary, aliases } = parseSubHeaderSkus(item.data?.sub_header);
  const image = (item.data.slideshow_images ?? []).map((entry) => entry?.image?.url?.trim() ?? "").find((url) => /^https?:\/\//i.test(url));
  const name = richTextToPlain(item.data.header).replace(/\s+/g, " ").trim();
  return {
    // Sin código en el subtítulo es una página de familia (OmniStream, LumaStream…): queda sin SKU.
    sku: primary ?? "",
    aliases: [normalizeSku(item.uid), ...aliases].filter((code) => code && code !== primary),
    name: name || undefined,
    brand: hallBrandLabel(item.data.brand),
    category: item.data.category ? titleCase(item.data.category) : undefined,
    url: `${HALL_RESEARCH_PRODUCT_PAGE}${encodeURIComponent(item.uid)}`,
    imageUrl: image,
    hidden: isHidden(item),
  };
}

/**
 * Producto nuevo aprobado desde «nuevos detectados»: con los datos de la web,
 * sin precio («Consultá precio») hasta que llegue la lista de precios, que lo
 * encuentra por el mismo código y le carga el costo.
 */
export function toNewHallProduct(item: HallResearchProduct, sku: string, fetchedAt?: string): NormalizedProduct {
  const base = toNormalizedProduct({ supplierSku: sku }, item, fetchedAt);
  const category = item.data.category ? titleCase(item.data.category) : undefined;
  return {
    ...base,
    preserveName: false,
    modelNumber: sku,
    brandName: hallBrandLabel(item.data.brand),
    originalName: richTextToPlain(item.data.header).replace(/\s+/g, " ").trim() || sku,
    requiresQuote: true,
    baseCostUsd: 0,
    // La equivalencia de rubro de Hall está cargada con la categoría de la lista («Extenders», «Switchers»…).
    sourceCategoryPath: category ?? base.sourceCategoryPath,
  };
}
