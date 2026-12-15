import type { StockStatus } from "@prisma/client";
import type { DetectionResult } from "./new-detection";

export interface NormalizedImage {
  url: string;
  alt?: string;
  isPrimary?: boolean;
  source?: string;
}

export interface NormalizedSpec {
  label: string;
  value: string;
  labelEs?: string;
  valueEs?: string;
  group?: string;
}

export interface NormalizedDoc {
  name: string;
  nameEs?: string;
  url: string;
  type?: string;
  fileType?: string;
}

export interface NormalizedProduct {
  matchField: "internalSku" | "supplierSku";
  matchValue: string;
  name: string;
  normalizedNameOverride?: string;
  baseCostUsd?: number;
  currency?: string;
  discountPercent?: number;
  stockStatus?: StockStatus;
  stockQuantity?: number;
  availabilityType?: string;
  availabilityMessage?: string;
  shortDescription?: string;
  longDescription?: string;
  htmlContent?: string;
  modelNumber?: string;
  manufacturerItem?: string;
  metaTitle?: string;
  metaDescription?: string;
  metaKeywords?: string;
  salePriceUsd?: number;
  salePriceStartsAt?: Date;
  salePriceEndsAt?: Date;
  salePriceLabel?: string;
  requiresQuote?: boolean;
  badges?: Array<{ name?: string }>;
  weight?: number;
  volume?: number;
  widthCm?: number;
  heightCm?: number;
  depthCm?: number;
  urlSlug?: string;
  vendorProductUrl?: string;
  videoUrl?: string;
  originalName?: string;
  brandName?: string;
  categoryName?: string;
  /** Destino «familia» viejo de los conectores: se guarda como texto en `familia` (las familias se retiraron). */
  familyName?: string;
  familia?: string;
  tipo?: string;
  images?: NormalizedImage[];
  /** Fuentes de ProductImage a borrar cuando llegan imágenes nuevas (ej. "serper" al tener foto oficial). */
  dropImageSources?: string[];
  specifications?: NormalizedSpec[];
  documents?: NormalizedDoc[];
  accessorySkus?: string[];
  crossSellSkus?: string[];
  alsoPurchasedSkus?: string[];
  /** Viene incluido en la caja. Las claves se resuelven contra internalSku / supplierSku / modelNumber. */
  includedItems?: Array<{ key: string; quantity?: number }>;
  /** Variantes / modelos hermanos (ej. CP4 ↔ CP4N). */
  variantKeys?: string[];
  /** Productos relacionados sugeridos por el fabricante. */
  relatedKeys?: string[];
  /** Modelos mencionados como compatibles en el texto de la ficha. */
  compatibleKeys?: string[];
  isDiscontinued?: boolean;
  regulatoryModel?: string;
  keyFeatures?: string[];
  sourceCategoryPath?: string;
  /**
   * Categoría del proveedor cuando el conector no la manda en sourceCategoryPath
   * (que la sync pisa siempre). Sirve para buscar la equivalencia de rubro de un
   * producto nuevo y se guarda en sourceCategoryPath solo si está vacío.
   */
  supplierCategoryPath?: string;
  vendorPublishedAt?: Date;
  /**
   * Si está definido, `raw` se guarda en sourceMetadata[rawKey] preservando el
   * resto del objeto (para que un enriquecimiento no pise los datos del sync de precios).
   */
  rawKey?: string;
  /** No pisar normalizedName de un producto existente (solo enriquecer). */
  preserveName?: boolean;
  raw: unknown;
}

export interface ProductSourceConnector {
  slug: string;
  displayName: string;
  source: "CRESTRON" | "CRESTRON_WEB" | "SONANCE" | "SOUNDTUBE" | "EXCEL" | "MANUAL" | "HALL_RESEARCH_WEB" | "CATALOG_WEB";
  matchField: "internalSku" | "supplierSku";
  translateItems?(items: NormalizedProduct[]): Promise<void>;
  /**
   * Productos que el proveedor publica y no están en el sistema. Se guardan en la
   * corrida como «nuevos detectados» para aprobarlos a mano (no se crean solos).
   */
  detectNew?(): Promise<DetectionResult>;
  /** Arma los productos a crear para los códigos aprobados en «nuevos detectados». */
  buildNewProducts?(skus: string[]): Promise<NormalizedProduct[]>;
  fetchNormalized(opts?: {
    offset?: number;
    batchSize?: number;
  }): Promise<{
    items: NormalizedProduct[];
    total: number;
    done: boolean;
    nextOffset: number | null;
    brandCounts?: Record<string, number>;
  }>;
}

export interface SyncDiffRow {
  matchValue: string;
  name: string;
  action: "create" | "update" | "noop";
  matched: boolean;
  productId: string | null;
  priceChanged: boolean;
  stockChanged: boolean;
  changedFields: string[];
}

export interface SyncPreview {
  total: number;
  matched: number;
  created: number;
  updated: number;
  priceChanges: number;
  stockChanges: number;
  rows: SyncDiffRow[];
}
