import { isTangoTreeActive } from "@/lib/tango-tree-db";
import { rubroForNewProduct } from "@/server/categories/new-product-rubro";
import { applySyncFieldPolicy } from "./field-policy";
import { realDimensionsCm } from "./dimensions";
import { Prisma, type ProductRelationKind } from "@prisma/client";
import { slugify } from "@/lib/utils";
import {
  SCALAR_PRODUCT_FIELDS,
  changedScalarFields,
  mergeFieldTimestamps,
} from "@/lib/field-timestamps";
import type { NormalizedProduct } from "./types";
import { buildProductSearchKey } from "@/lib/search-key";
import {
  buildFieldChanges,
  snapshotProductScalars,
  type FieldChange,
} from "./snapshot";
import { compactChanges, imageSetChange, listChange, relationChange } from "./change-diff";
import { mergeSourceMetadata } from "./source-metadata";
import { assignSeriesIfMissing } from "@/server/product-lines/assign";

export type ApplyResult = {
  action: "create" | "update" | "noop";
  productId: string;
  before: Record<string, unknown> | null;
  changes: FieldChange[];
  priceChanged: boolean;
  stockChanged: boolean;
  /** Solo en altas con el árbol de Tango: false = entró en «Sin categorizar» (sin equivalencia). */
  rubroMatched?: boolean;
};

export interface ApplyOptions {
  /** Fuente para buscar la equivalencia de rubro (crestron, sonance, soundtube, hall…). */
  equivalenceSource?: string;
}

type TimestampedProductUpdateInput = Prisma.ProductUncheckedUpdateInput & {
  fieldUpdatedAt?: Prisma.InputJsonValue;
  searchKey?: string;
};

type TimestampedProductCreateInput = Prisma.ProductUncheckedCreateInput & {
  fieldUpdatedAt?: Prisma.InputJsonValue;
  searchKey?: string;
};

function nonEmpty(value: string | undefined): string | undefined {
  return value?.trim() ? value : undefined;
}

function finite(value: number | undefined): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function validDate(value: Date | undefined): Date | undefined {
  return value instanceof Date && !Number.isNaN(value.getTime()) ? value : undefined;
}

function jsonValue(value: unknown): Prisma.InputJsonValue | undefined {
  return value == null ? undefined : (value as Prisma.InputJsonValue);
}

type RelationRef = { key: string; quantity?: number };

function toRelationRefs(
  value: Array<string | RelationRef> | undefined
): RelationRef[] {
  return (value ?? [])
    .map((entry) =>
      typeof entry === "string" ? { key: entry.trim() } : { ...entry, key: entry.key.trim() }
    )
    .filter((entry) => entry.key.length > 0);
}

/**
 * Reemplaza las relaciones de un tipo. Cada clave se resuelve contra
 * supplierSku, internalSku o modelNumber (case-insensitive) para que sirva
 * tanto para Sonance (supplierSku) como para Crestron (material number / modelo).
 */
async function replaceRelations(
  tx: Prisma.TransactionClient,
  productId: string,
  kind: ProductRelationKind,
  refs: Array<string | RelationRef> | undefined
): Promise<FieldChange | null> {
  const cleanRefs = toRelationRefs(refs);
  if (cleanRefs.length === 0) return null;
  const keys = Array.from(new Set(cleanRefs.map((ref) => ref.key)));

  const products = await tx.product.findMany({
    where: {
      OR: [
        { supplierSku: { in: keys } },
        { internalSku: { in: keys } },
        { modelNumber: { in: keys, mode: "insensitive" } },
      ],
    },
    select: { id: true, supplierSku: true, internalSku: true, modelNumber: true },
  });
  const byKey = new Map<string, string>();
  for (const product of products) {
    for (const candidate of [product.supplierSku, product.internalSku, product.modelNumber]) {
      if (candidate) byKey.set(candidate.trim().toUpperCase(), product.id);
    }
  }

  const seen = new Set<string>();
  const data: Prisma.AccessoryRelationCreateManyInput[] = [];
  for (const ref of cleanRefs) {
    const accessoryProductId = byKey.get(ref.key.toUpperCase());
    if (!accessoryProductId || accessoryProductId === productId) continue;
    if (seen.has(accessoryProductId)) continue;
    seen.add(accessoryProductId);
    data.push({
      productId,
      accessoryProductId,
      isRequired: false,
      kind,
      quantity: ref.quantity,
    });
  }

  // Mismo conjunto (y cantidades) que ya tenía: no se reescribe ni cuenta como cambio.
  const current = await tx.accessoryRelation.findMany({
    where: { productId, kind },
    select: { accessoryProductId: true, quantity: true },
  });
  const relKey = (id: string, quantity: number | null | undefined) => `${id}:${quantity ?? ""}`;
  const currentKeys = new Set(current.map((row) => relKey(row.accessoryProductId, row.quantity)));
  const nextKeys = new Set(data.map((row) => relKey(row.accessoryProductId, row.quantity)));
  const same = currentKeys.size === nextKeys.size && Array.from(nextKeys).every((k) => currentKeys.has(k));
  if (same) return null;

  await tx.accessoryRelation.deleteMany({ where: { productId, kind } });
  if (data.length > 0) {
    await tx.accessoryRelation.createMany({ data, skipDuplicates: true });
  }
  return relationChange(
    RELATION_FIELDS[kind] ?? `rel${kind}`,
    current.map((row) => row.accessoryProductId),
    data.map((row) => row.accessoryProductId)
  );
}

const RELATION_FIELDS: Partial<Record<ProductRelationKind, string>> = {
  ACCESSORY: "relAccessory",
  CROSS_SELL: "relCrossSell",
  ALSO_PURCHASED: "relAlsoPurchased",
  INCLUDED: "relIncluded",
  MODEL_VARIANT: "relModelVariant",
  RELATED: "relRelated",
  COMPATIBLE: "relCompatible",
};

function jsonChanged(current: unknown, next: unknown): boolean {
  if (next === undefined) return false;
  try {
    return JSON.stringify(current ?? null) !== JSON.stringify(next ?? null);
  } catch {
    return true;
  }
}

/**
 * Borra imágenes de fuentes viejas (ej. Serper) cuando llega una foto oficial y
 * garantiza que quede exactamente una imagen principal.
 */
async function reconcileImages(
  tx: Prisma.TransactionClient,
  productId: string,
  n: NormalizedProduct
): Promise<void> {
  const hasNewImages = !!(n.images && n.images.some((image) => image.url.trim()));
  if (hasNewImages && n.dropImageSources?.length) {
    await tx.productImage.deleteMany({
      where: { productId, source: { in: n.dropImageSources } },
    });
  }
  const images = await tx.productImage.findMany({
    where: { productId },
    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
    select: { id: true, isPrimary: true, source: true },
  });
  if (images.length === 0) return;
  const primaries = images.filter((image) => image.isPrimary);
  if (primaries.length === 1) return;
  const preferredSource = n.images?.find((image) => image.source)?.source;
  const chosen =
    images.find((image) => image.isPrimary && image.source === preferredSource) ??
    images.find((image) => image.source === preferredSource) ??
    images[0];
  await tx.productImage.updateMany({
    where: { productId, id: { not: chosen.id } },
    data: { isPrimary: false },
  });
  await tx.productImage.update({ where: { id: chosen.id }, data: { isPrimary: true } });
}

async function applyAllRelations(
  tx: Prisma.TransactionClient,
  productId: string,
  n: NormalizedProduct
): Promise<FieldChange[]> {
  const changes = [
    await replaceRelations(tx, productId, "ACCESSORY", n.accessorySkus),
    await replaceRelations(tx, productId, "CROSS_SELL", n.crossSellSkus),
    await replaceRelations(tx, productId, "ALSO_PURCHASED", n.alsoPurchasedSkus),
    await replaceRelations(tx, productId, "INCLUDED", n.includedItems),
    await replaceRelations(tx, productId, "MODEL_VARIANT", n.variantKeys),
    await replaceRelations(tx, productId, "RELATED", n.relatedKeys),
    await replaceRelations(tx, productId, "COMPATIBLE", n.compatibleKeys),
  ];
  return changes.filter((change): change is FieldChange => change !== null);
}

type CleanImage = { url: string; alt?: string; isPrimary?: boolean; source: string };

function cleanImages(n: NormalizedProduct): CleanImage[] {
  return (n.images ?? [])
    .filter((image) => image.url.trim())
    .map((image) => ({
      ...image,
      url: image.url.trim(),
      source: nonEmpty(image.source) ?? "supplier",
    }));
}

/**
 * Reemplaza las fotos de cada fuente SOLO si cambiaron (mismas URLs y misma
 * principal = no se toca nada). Devuelve el cambio para el detalle de la corrida.
 */
async function replaceImagesIfChanged(
  tx: Prisma.TransactionClient,
  productId: string,
  n: NormalizedProduct
): Promise<FieldChange | null> {
  const images = cleanImages(n);
  if (images.length === 0) return null;
  const sources = Array.from(new Set(images.map((image) => image.source)));
  const dropSources = (n.dropImageSources ?? []).filter((source) => !sources.includes(source));
  const current = await tx.productImage.findMany({
    where: { productId, source: { in: [...sources, ...dropSources] } },
    select: { url: true, isPrimary: true, source: true },
  });
  const change = imageSetChange(current, images);
  if (!change) return null;
  for (const source of sources) {
    const sourceImages = images.filter((image) => image.source === source);
    const currentOfSource = current.filter((image) => image.source === source);
    if (!imageSetChange(currentOfSource, sourceImages)) continue;
    await tx.productImage.deleteMany({ where: { productId, source } });
    await tx.productImage.createMany({
      data: sourceImages.map((image) => ({
        productId,
        url: image.url,
        alt: nonEmpty(image.alt),
        source,
        isPrimary: image.isPrimary ?? false,
      })),
    });
  }
  return change;
}

export async function applyNormalizedProduct(
  tx: Prisma.TransactionClient,
  n: NormalizedProduct,
  options: ApplyOptions = {}
): Promise<ApplyResult> {
  const matchValue = n.matchValue.trim();
  const name = n.name.trim();
  if (!matchValue) throw new Error("NormalizedProduct.matchValue is required");
  if (!name) throw new Error("NormalizedProduct.name is required");

  const existing = await tx.product.findFirst({
    where: { [n.matchField]: matchValue },
    include: { brand: { select: { name: true } } },
  });
  const brandName = nonEmpty(n.brandName);
  // Con el árbol de Tango cargado, la categoría la decide Soundtec: el proveedor no la pisa
  // (su categoría queda en sourceCategoryPath para clasificar los productos nuevos).
  const categoryName = (await isTangoTreeActive(tx)) ? undefined : nonEmpty(n.categoryName);
  const familyName = nonEmpty(n.familyName);
  let brand: { id: string } | undefined = undefined;
  if (brandName) {
    const brandSlug = slugify(brandName);
    brand =
      (await tx.brand.findFirst({
        where: {
          OR: [
            { name: { equals: brandName, mode: "insensitive" } },
            { slug: brandSlug },
          ],
        },
        select: { id: true },
      })) ?? undefined;
    if (!brand) {
      try {
        brand = await tx.brand.create({
          data: { name: brandName, slug: brandSlug },
          select: { id: true },
        });
      } catch {
        brand =
          (await tx.brand.findFirst({
            where: {
              OR: [
                { name: { equals: brandName, mode: "insensitive" } },
                { slug: brandSlug },
              ],
            },
            select: { id: true },
          })) ?? undefined;
      }
    }
  }
  let category: { id: string } | undefined = undefined;
  if (categoryName) {
    const categorySlug = slugify(categoryName);
    category =
      (await tx.category.findFirst({
        where: {
          OR: [
            { name: { equals: categoryName, mode: "insensitive" } },
            { slug: categorySlug },
          ],
        },
        select: { id: true },
      })) ?? undefined;
    if (!category) {
      try {
        category = await tx.category.create({
          data: { name: categoryName, slug: categorySlug },
          select: { id: true },
        });
      } catch {
        category =
          (await tx.category.findFirst({
            where: {
              OR: [
                { name: { equals: categoryName, mode: "insensitive" } },
                { slug: categorySlug },
              ],
            },
            select: { id: true },
          })) ?? undefined;
      }
    }
  }

  const sharedData = {
    baseCostUsd: finite(n.baseCostUsd),
    currency: nonEmpty(n.currency),
    discountPercent: finite(n.discountPercent),
    stockStatus: n.stockStatus,
    stockQuantity:
      finite(n.stockQuantity) === undefined ? undefined : Math.trunc(n.stockQuantity!),
    availabilityType: nonEmpty(n.availabilityType),
    availabilityMessage: nonEmpty(n.availabilityMessage),
    shortDescription: nonEmpty(n.shortDescription),
    longDescription: nonEmpty(n.longDescription),
    htmlContent: nonEmpty(n.htmlContent),
    modelNumber: nonEmpty(n.modelNumber),
    manufacturerItem: nonEmpty(n.manufacturerItem),
    metaTitle: nonEmpty(n.metaTitle),
    metaDescription: nonEmpty(n.metaDescription),
    metaKeywords: nonEmpty(n.metaKeywords),
    salePriceUsd: finite(n.salePriceUsd),
    salePriceStartsAt: validDate(n.salePriceStartsAt),
    salePriceEndsAt: validDate(n.salePriceEndsAt),
    salePriceLabel: nonEmpty(n.salePriceLabel),
    requiresQuote: typeof n.requiresQuote === "boolean" ? n.requiresQuote : undefined,
    badges: n.badges && n.badges.length > 0 ? jsonValue(n.badges) : undefined,
    weight: finite(n.weight),
    volume: finite(n.volume),
    // Relleno 1×1×1 del proveedor = sin dato (ver sync/dimensions).
    ...realDimensionsCm({ widthCm: finite(n.widthCm), heightCm: finite(n.heightCm), depthCm: finite(n.depthCm) }),
    urlSlug: nonEmpty(n.urlSlug),
    vendorProductUrl: nonEmpty(n.vendorProductUrl),
    videoUrl: nonEmpty(n.videoUrl),
    brandId: brand?.id,
    categoryId: category?.id,
    // Familias retiradas: un destino «familia» de los conectores se guarda como texto (no se asigna ProductFamily).
    familia: nonEmpty(n.familia) ?? familyName,
    tipo: nonEmpty(n.tipo),
    specifications:
      n.specifications && n.specifications.length > 0
        ? jsonValue(n.specifications)
        : undefined,
    documents:
      n.documents && n.documents.length > 0 ? jsonValue(n.documents) : undefined,
    keyFeatures:
      n.keyFeatures && n.keyFeatures.length > 0 ? jsonValue(n.keyFeatures) : undefined,
    isDiscontinued:
      typeof n.isDiscontinued === "boolean" ? n.isDiscontinued : undefined,
    regulatoryModel: nonEmpty(n.regulatoryModel),
    sourceCategoryPath: nonEmpty(n.sourceCategoryPath),
    vendorPublishedAt: validDate(n.vendorPublishedAt),
    sourceMetadata: mergeSourceMetadata(
      (existing as unknown as { sourceMetadata?: unknown } | null)?.sourceMetadata,
      n.raw,
      n.rawKey
    ),
  };
  const data: TimestampedProductUpdateInput = { ...sharedData };

  const originalName = nonEmpty(n.originalName);
  const hasImages = !!(n.images && n.images.some((image) => image.url.trim()));
  const hasRelations =
    (n.accessorySkus?.length ?? 0) > 0 ||
    (n.crossSellSkus?.length ?? 0) > 0 ||
    (n.alsoPurchasedSkus?.length ?? 0) > 0 ||
    (n.includedItems?.length ?? 0) > 0 ||
    (n.variantKeys?.length ?? 0) > 0 ||
    (n.relatedKeys?.length ?? 0) > 0 ||
    (n.compatibleKeys?.length ?? 0) > 0;

  if (existing) {
    const before = snapshotProductScalars(existing as unknown as Record<string, unknown>);
    const existingRecord = existing as unknown as Record<string, unknown>;
    // Solo precio y disponibilidad se pisan; el resto se completa si está vacío (ver field-policy).
    const allowed = applySyncFieldPolicy(existingRecord, sharedData) as Record<string, unknown>;
    for (const key of Object.keys(data)) {
      if (!(key in allowed)) delete (data as Record<string, unknown>)[key];
    }
    data.normalizedName = existing.normalizedName.trim() ? existing.normalizedName : name;
    // Cambios visibles de listas JSON; sourceMetadata (datos crudos del proveedor) se guarda pero no cuenta como cambio.
    const jsonFieldChanges = [
      listChange("specifications", existingRecord.specifications, allowed.specifications, { one: "especificación", many: "especificaciones" }),
      listChange("keyFeatures", existingRecord.keyFeatures, allowed.keyFeatures, { one: "característica", many: "características" }),
      listChange("documents", existingRecord.documents, allowed.documents, { one: "documento", many: "documentos" }),
      listChange("badges", existingRecord.badges, allowed.badges, { one: "insignia", many: "insignias" }),
    ].filter((change): change is FieldChange => change !== null);
    const metadataChanged = jsonChanged(existingRecord.sourceMetadata, allowed.sourceMetadata);
    const hasJsonChanges = jsonFieldChanges.length > 0 || metadataChanged;
    if (originalName && !existing.originalName.trim()) {
      data.originalName = originalName;
    }
    // Ruta del proveedor para futuras equivalencias: solo si el producto no tiene ninguna.
    const supplierPath = nonEmpty(n.supplierCategoryPath);
    if (supplierPath && data.sourceCategoryPath === undefined && !nonEmpty(existing.sourceCategoryPath ?? undefined)) {
      data.sourceCategoryPath = supplierPath;
    }
    data.searchKey = buildProductSearchKey({
      internalSku: n.matchField === "internalSku" ? matchValue : existing.internalSku,
      supplierSku: n.matchField === "supplierSku" ? matchValue : existing.supplierSku,
      normalizedName: name,
      originalName:
        typeof data.originalName === "string" ? data.originalName : existing.originalName,
      modelNumber:
        typeof data.modelNumber === "string" ? data.modelNumber : existing.modelNumber,
      manufacturerItem:
        typeof data.manufacturerItem === "string"
          ? data.manufacturerItem
          : existing.manufacturerItem,
      brandName: brandName ?? existing.brand?.name,
    });
    const changed = changedScalarFields(
      existing as unknown as Record<string, unknown>,
      data as Record<string, unknown>
    );
    const changes = buildFieldChanges(
      existing as unknown as Record<string, unknown>,
      data as Record<string, unknown>
    );
    const priceChanged = changes.some(
      (c) => c.field === "baseCostUsd" || c.field === "salePriceUsd"
    );
    const stockChanged = changes.some(
      (c) => c.field === "stockStatus" || c.field === "stockQuantity"
    );

    if (changed.length === 0 && !hasImages && !hasRelations && !hasJsonChanges) {
      return {
        action: "noop",
        productId: existing.id,
        before: null,
        changes: [],
        priceChanged: false,
        stockChanged: false,
      };
    }

    if (changed.length > 0 || hasJsonChanges) {
      data.fieldUpdatedAt = mergeFieldTimestamps(
        (existing as unknown as { fieldUpdatedAt?: unknown }).fieldUpdatedAt,
        changed,
        new Date().toISOString()
      );
      await tx.product.update({ where: { id: existing.id }, data });
    }

    const imageChange = hasImages ? await replaceImagesIfChanged(tx, existing.id, n) : null;
    await reconcileImages(tx, existing.id, n);
    const relationChanges = await applyAllRelations(tx, existing.id, n);
    await assignSeriesSafely(tx, existing.id);

    const allChanges = compactChanges([
      ...changes,
      ...jsonFieldChanges,
      ...(imageChange ? [imageChange] : []),
      ...relationChanges,
    ]);
    // Solo se tocaron datos internos (fecha de lectura del proveedor, etc.): para el admin no cambió nada.
    if (allChanges.length === 0) {
      return {
        action: "noop",
        productId: existing.id,
        before: null,
        changes: [],
        priceChanged: false,
        stockChanged: false,
      };
    }

    return {
      action: "update",
      productId: existing.id,
      before,
      changes: allChanges,
      priceChanged,
      stockChanged,
    };
  }

  const createData: TimestampedProductCreateInput = {
    ...sharedData,
    [n.matchField]: matchValue,
    normalizedName: name,
    originalName: originalName ?? name,
    baseCostUsd: finite(n.baseCostUsd) ?? 0,
  };
  // Alta: rubro por la tabla de Equivalencias con la ruta del proveedor; si no hay, «Sin categorizar».
  const providerPath = nonEmpty(n.sourceCategoryPath) ?? nonEmpty(n.supplierCategoryPath);
  const rubro = await rubroForNewProduct(tx, {
    source: options.equivalenceSource ?? "sync",
    brandId: brand?.id ?? null,
    sourcePath: providerPath,
  });
  if (rubro) {
    createData.categoryId = rubro.categoryId;
    if (!createData.sourceCategoryPath && rubro.sourceCategoryPath) createData.sourceCategoryPath = rubro.sourceCategoryPath;
  }
  createData.searchKey = buildProductSearchKey({
    internalSku: n.matchField === "internalSku" ? matchValue : undefined,
    supplierSku: n.matchField === "supplierSku" ? matchValue : undefined,
    normalizedName: name,
    originalName: originalName ?? name,
    modelNumber: nonEmpty(n.modelNumber),
    manufacturerItem: nonEmpty(n.manufacturerItem),
    brandName,
  });
  const now = new Date().toISOString();
  const providedFields = SCALAR_PRODUCT_FIELDS.filter(
    (field) => (createData as Record<string, unknown>)[field] !== undefined
  );
  createData.fieldUpdatedAt = mergeFieldTimestamps({}, providedFields, now);
  const created = await tx.product.create({
    data: createData,
    select: { id: true },
  });

  if (hasImages) {
    const images = cleanImages(n);
    for (const source of new Set(images.map((image) => image.source))) {
      const sourceImages = images.filter((image) => image.source === source);
      if (sourceImages.length > 0) {
        await tx.productImage.createMany({
          data: sourceImages.map((image) => ({
            productId: created.id,
            url: image.url,
            alt: nonEmpty(image.alt),
            source,
            isPrimary: image.isPrimary ?? false,
          })),
        });
      }
    }
  }

  await reconcileImages(tx, created.id, n);
  await applyAllRelations(tx, created.id, n);
  await assignSeriesSafely(tx, created.id);

  return {
    action: "create",
    productId: created.id,
    before: null,
    changes: compactChanges(
      providedFields.map((field) => ({
        field,
        from: null,
        to: (createData as Record<string, unknown>)[field] ?? null,
      }))
    ),
    priceChanged: true,
    stockChanged: n.stockStatus != null,
    rubroMatched: rubro ? rubro.matched : undefined,
  };
}

/**
 * Serie del fabricante (ruta de crestron.com, atributo Sonance, prefijo de
 * modelo) para productos que todavía no tienen. Un error acá no frena la sync.
 */
async function assignSeriesSafely(tx: Prisma.TransactionClient, productId: string): Promise<void> {
  try {
    await assignSeriesIfMissing(productId, null, tx);
  } catch (error) {
    console.error("[sync] no se pudo asignar la serie de", productId, error);
  }
}
