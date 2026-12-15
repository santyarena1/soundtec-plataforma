import { Prisma, type SyncSourceKind } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getConnector, listConnectors } from "./registry";
import { applyNormalizedProduct } from "./upsert";
import { asInputJson, toDiffJson } from "./snapshot";
import type { NormalizedProduct, ProductSourceConnector } from "./types";
import { equivalenceSourceForSync } from "@/lib/new-product-rubro";
import { isTangoTreeActive } from "@/lib/tango-tree-db";
import { hasTimeForBatch } from "./tick";

function uncategorizedFromStats(stats: Prisma.JsonValue | null | undefined): number {
  if (!stats || typeof stats !== "object" || Array.isArray(stats)) return 0;
  const value = (stats as Record<string, Prisma.JsonValue>).uncategorizedNew;
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

export interface ProcessBatchResult {
  done: boolean;
  processed: number;
  total: number;
  nextOffset: number | null;
  created: number;
  updated: number;
  unchanged: number;
  priceChanges: number;
  stockChanges: number;
  errors: number;
  /** Productos nuevos de esta corrida que quedaron en «Sin categorizar» (sin equivalencia de rubro). */
  uncategorizedNew: number;
}

type ExistingProduct = {
  id: string;
  matchValue: string;
  baseCostUsd: Prisma.Decimal;
  stockStatus: NormalizedProduct["stockStatus"];
};

const NON_SCALAR_KEYS = new Set<keyof NormalizedProduct>([
  "raw",
  "images",
  "specifications",
  "documents",
  "accessorySkus",
  "crossSellSkus",
  "alsoPurchasedSkus",
  "includedItems",
  "variantKeys",
  "relatedKeys",
  "compatibleKeys",
  "rawKey",
  "preserveName",
  "brandName",
  "supplierCategoryPath",
]);

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Unknown sync error";
}

function toJson(value: unknown): Prisma.InputJsonValue {
  const serialized = JSON.stringify(value);
  if (serialized === undefined) {
    throw new Error("Sync payload is not JSON serializable");
  }
  return JSON.parse(serialized) as Prisma.InputJsonValue;
}

/**
 * Lo que queda guardado de cada producto en el registro de la corrida: solo lo
 * necesario para mostrarlo en el detalle. Los datos crudos del proveedor ya van
 * al producto (sourceMetadata) y guardarlos acá hizo crecer la tabla a cientos de MB.
 */
function stagedSummary(item: NormalizedProduct): Prisma.InputJsonValue {
  return toJson({ name: item.name, brandName: item.brandName ?? null });
}

const EMPTY_RAW: Prisma.InputJsonValue = {};

function changedFieldsFor(
  item: NormalizedProduct,
  existing: ExistingProduct | undefined
): string[] {
  const changed = new Set<string>();

  if (!existing) {
    changed.add(item.matchField);
    for (const [key, value] of Object.entries(item)) {
      if (value === undefined || NON_SCALAR_KEYS.has(key as keyof NormalizedProduct)) {
        continue;
      }
      if (key === "matchField" || key === "matchValue") continue;
      if (key === "name" || key === "normalizedNameOverride") {
        changed.add("normalizedName");
      } else {
        changed.add(key);
      }
    }
    return Array.from(changed);
  }

  if (item.normalizedNameOverride?.trim()) changed.add("normalizedName");
  if (
    item.baseCostUsd != null &&
    Number(existing.baseCostUsd) !== item.baseCostUsd
  ) {
    changed.add("baseCostUsd");
  }
  if (item.stockStatus != null && existing.stockStatus !== item.stockStatus) {
    changed.add("stockStatus");
  }

  for (const [key, value] of Object.entries(item)) {
    if (value === undefined || NON_SCALAR_KEYS.has(key as keyof NormalizedProduct)) {
      continue;
    }
    if (
      key === "matchField" ||
      key === "matchValue" ||
      key === "name" ||
      key === "normalizedNameOverride" ||
      key === "baseCostUsd" ||
      key === "stockStatus"
    ) {
      continue;
    }
    changed.add(key);
  }

  return Array.from(changed);
}

async function loadExistingProducts(
  matchField: "internalSku" | "supplierSku",
  matchValues: string[]
): Promise<Map<string, ExistingProduct>> {
  if (matchValues.length === 0) return new Map();

  if (matchField === "internalSku") {
    const products = await prisma.product.findMany({
      where: { internalSku: { in: matchValues } },
      select: {
        id: true,
        internalSku: true,
        baseCostUsd: true,
        stockStatus: true,
      },
    });
    return new Map(
      products
        .filter((product) => !!product.internalSku)
        .map((product) => [
          product.internalSku!,
          {
            id: product.id,
            matchValue: product.internalSku!,
            baseCostUsd: product.baseCostUsd,
            stockStatus: product.stockStatus,
          },
        ])
    );
  }

  const products = await prisma.product.findMany({
    where: { supplierSku: { in: matchValues } },
    select: {
      id: true,
      supplierSku: true,
      baseCostUsd: true,
      stockStatus: true,
    },
  });
  return new Map(
    products
      .filter((product) => !!product.supplierSku)
      .map((product) => [
        product.supplierSku!,
        {
          id: product.id,
          matchValue: product.supplierSku!,
          baseCostUsd: product.baseCostUsd,
          stockStatus: product.stockStatus,
        },
      ])
  );
}

export async function startRun(
  slug: string,
  mode: "preview" | "apply",
  trigger: "MANUAL" | "CRON" = "MANUAL"
): Promise<{ runId: string }> {
  const connector = getConnector(slug);
  if (!connector) throw new Error(`Unknown sync connector: ${slug}`);

  const run = await prisma.syncRun.create({
    data: {
      source: connector.source as SyncSourceKind,
      status: "RUNNING",
      trigger,
      mode,
      totalItems: 0,
      processed: 0,
    },
    select: { id: true },
  });
  return { runId: run.id };
}

export async function processBatch(
  runId: string,
  batchSize = 50
): Promise<ProcessBatchResult> {
  const run = await prisma.syncRun.findUnique({ where: { id: runId } });
  if (!run) throw new Error(`Sync run not found: ${runId}`);

  if (["COMPLETED", "FAILED", "CANCELLED", "ROLLED_BACK"].includes(run.status)) {
    return {
      done: true,
      processed: run.processed,
      total: run.totalItems,
      nextOffset: null,
      created: run.created,
      updated: run.updated,
      unchanged: run.unchanged,
      priceChanges: run.priceChanges,
      stockChanges: run.stockChanges,
      errors: run.errors,
      uncategorizedNew: uncategorizedFromStats(run.stats),
    };
  }

  // Reserva: si otro proceso (el cron o una corrida manual) ya está con este lote,
  // no se procesa dos veces. La reserva vence sola si el proceso se corta.
  const leaseMs = 4 * 60_000;
  const claimed = await prisma.syncRun.updateMany({
    where: { id: run.id, processed: run.processed, OR: [{ leaseUntil: null }, { leaseUntil: { lt: new Date() } }] },
    data: { leaseUntil: new Date(Date.now() + leaseMs) },
  });
  if (claimed.count === 0) {
    return {
      done: false,
      processed: run.processed,
      total: run.totalItems,
      nextOffset: run.processed,
      created: run.created,
      updated: run.updated,
      unchanged: run.unchanged,
      priceChanges: run.priceChanges,
      stockChanges: run.stockChanges,
      errors: run.errors,
      uncategorizedNew: uncategorizedFromStats(run.stats),
    };
  }

  try {
    const connector = listConnectors().find(
      (candidate) => candidate.source === run.source
    );
    if (!connector) {
      throw new Error(`No connector registered for source: ${run.source}`);
    }

    const fetched = await connector.fetchNormalized({
      offset: run.processed,
      batchSize,
    });

    if (run.mode === "apply" && connector.translateItems) {
      try {
        await connector.translateItems(fetched.items);
      } catch (translationError) {
        const translationMessage = `Translation failed: ${errorMessage(translationError)}`;
        await prisma.syncRun
          .update({
            where: { id: run.id },
            data: { error: translationMessage },
          })
          .catch(() => undefined);
      }
    }

    if (run.totalItems === 0 && fetched.total > 0) {
      const currentStats =
        run.stats && typeof run.stats === "object" && !Array.isArray(run.stats)
          ? (run.stats as Record<string, Prisma.JsonValue>)
          : {};
      await prisma.syncRun.update({
        where: { id: run.id },
        data: {
          totalItems: fetched.total,
          stats: fetched.brandCounts
            ? toJson({ ...currentStats, brandCounts: fetched.brandCounts })
            : toJson(currentStats),
        },
      });
    }

    const matchValues = Array.from(
      new Set(fetched.items.map((item) => item.matchValue.trim()).filter(Boolean))
    );
    const existingByMatch = await loadExistingProducts(
      connector.matchField,
      matchValues
    );

    // Con el árbol de Tango la categoría del proveedor no se aplica (ver upsert): no se cuenta como cambio.
    const categoryLocked = await isTangoTreeActive(prisma);
    const rows = fetched.items.map((rawItem) => {
      const item = categoryLocked && rawItem.categoryName !== undefined ? { ...rawItem, categoryName: undefined } : rawItem;
      const existing = existingByMatch.get(item.matchValue.trim());
      const priceChanged =
        !!existing &&
        item.baseCostUsd != null &&
        Number(existing.baseCostUsd) !== item.baseCostUsd;
      const stockChanged =
        !!existing &&
        item.stockStatus != null &&
        existing.stockStatus !== item.stockStatus;
      return {
        item,
        existing,
        action: existing ? ("update" as const) : ("create" as const),
        priceChanged,
        stockChanged,
        changedFields: changedFieldsFor(item, existing),
      };
    });

    const matched = rows.filter((row) => !!row.existing).length;
    let created = 0;
    let updated = 0;
    let unchanged = 0;
    let priceChanges = 0;
    let stockChanges = 0;
    let errors = 0;
    let uncategorizedNew = 0;
    const equivalenceSource = equivalenceSourceForSync(connector.source);

    if (run.mode === "apply") {
      for (const row of rows) {
        try {
          const applied = await prisma.$transaction((tx) =>
            applyNormalizedProduct(tx, row.item, { equivalenceSource })
          );
          if (applied.action === "create") created++;
          if (applied.action === "create" && applied.rubroMatched === false) uncategorizedNew++;
          else if (applied.action === "update") updated++;
          else unchanged++;
          if (applied.priceChanged) priceChanges++;
          if (applied.stockChanged) stockChanges++;

          await prisma.syncStagedProduct.create({
            data: {
              syncRunId: run.id,
              matchValue: row.item.matchValue,
              rawJson: EMPTY_RAW,
              normalizedJson: stagedSummary(row.item),
              beforeJson: applied.action === "update" && applied.before ? asInputJson(applied.before) : undefined,
              diffJson: toJson(
                toDiffJson({
                  priceChanged: applied.priceChanged,
                  stockChanged: applied.stockChanged,
                  changes: applied.changes,
                })
              ),
              action: applied.action,
              status: "applied",
              productId: applied.productId,
            },
          });
        } catch (error) {
          errors++;
          await prisma.syncStagedProduct.create({
            data: {
              syncRunId: run.id,
              matchValue: row.item.matchValue,
              rawJson: EMPTY_RAW,
              normalizedJson: stagedSummary(row.item),
              diffJson: toJson({
                priceChanged: row.priceChanged,
                stockChanged: row.stockChanged,
                changedFields: row.changedFields,
                changes: [],
              }),
              action: row.action,
              status: "error",
              error: errorMessage(error),
            },
          });
        }
      }
    } else {
      created = rows.filter((row) => row.action === "create").length;
      updated = rows.filter((row) => row.action === "update").length;
      priceChanges = rows.filter((row) => row.priceChanged).length;
      stockChanges = rows.filter((row) => row.stockChanged).length;
      if (rows.length > 0) {
        await prisma.syncStagedProduct.createMany({
          data: rows.map((row) => ({
            syncRunId: run.id,
            matchValue: row.item.matchValue,
            rawJson: EMPTY_RAW,
            normalizedJson: stagedSummary(row.item),
            diffJson: toJson({
              priceChanged: row.priceChanged,
              stockChanged: row.stockChanged,
              changedFields: row.changedFields,
              changes: [],
            }),
            action: row.action,
            status: "pending",
          })),
        });
      }
    }

    const completed = fetched.done;
    if (completed) await storeNewDetection(run.id, connector);
    const nextProcessed =
      fetched.nextOffset ??
      (completed ? fetched.total : run.processed + fetched.items.length);
    const processedIncrement = Math.max(0, nextProcessed - run.processed);
    // Altas sin equivalencia de rubro: se acumulan en stats para avisar al final de la corrida.
    let statsWithUncategorized: Prisma.InputJsonValue | undefined;
    if (uncategorizedNew > 0) {
      const current = (await prisma.syncRun.findUnique({ where: { id: run.id }, select: { stats: true } }))?.stats;
      const base = current && typeof current === "object" && !Array.isArray(current) ? (current as Record<string, Prisma.JsonValue>) : {};
      statsWithUncategorized = toJson({ ...base, uncategorizedNew: uncategorizedFromStats(current) + uncategorizedNew });
    }
    const updatedRun = await prisma.syncRun.update({
      where: { id: run.id },
      data: {
        stats: statsWithUncategorized,
        totalItems: run.totalItems === 0 ? fetched.total : undefined,
        processed: { increment: processedIncrement },
        matched: { increment: matched },
        created: { increment: created },
        updated: { increment: updated },
        unchanged: { increment: unchanged },
        priceChanges: { increment: priceChanges },
        stockChanges: { increment: stockChanges },
        errors: { increment: errors },
        status: completed
          ? "COMPLETED"
          : run.mode === "apply"
            ? "APPLYING"
            : "PREVIEW_READY",
        finishedAt: completed ? new Date() : undefined,
        leaseUntil: null,
      },
    });

    return {
      done: completed,
      processed: updatedRun.processed,
      total: updatedRun.totalItems,
      nextOffset: fetched.nextOffset,
      created: updatedRun.created,
      updated: updatedRun.updated,
      unchanged: updatedRun.unchanged,
      priceChanges: updatedRun.priceChanges,
      stockChanges: updatedRun.stockChanges,
      errors: updatedRun.errors,
      uncategorizedNew: uncategorizedFromStats(updatedRun.stats),
    };
  } catch (error) {
    const message = errorMessage(error);
    await prisma.syncRun
      .update({
        where: { id: run.id },
        data: { status: "FAILED", error: message, finishedAt: new Date() },
      })
      .catch(() => undefined);
    throw error;
  }
}

/**
 * Al terminar la corrida: lo que la web del proveedor publica y no tenemos queda
 * como «nuevos detectados» (no se crea nada). Un error acá no tira la corrida.
 */
async function storeNewDetection(runId: string, connector: ProductSourceConnector): Promise<void> {
  if (!connector.detectNew) return;
  try {
    const detection = await connector.detectNew();
    const current = (await prisma.syncRun.findUnique({ where: { id: runId }, select: { stats: true } }))?.stats;
    const base = current && typeof current === "object" && !Array.isArray(current) ? (current as Record<string, Prisma.JsonValue>) : {};
    await prisma.syncRun.update({
      where: { id: runId },
      data: { stats: toJson({ ...base, newDetected: { checkedAt: new Date().toISOString(), ...detection } }) },
    });
  } catch (error) {
    console.error("[sync] no se pudieron detectar productos nuevos", runId, error);
  }
}

export async function runToCompletion(
  runId: string,
  batchSize = 25,
  maxBatches = 200,
  options?: { deadlineMs?: number }
): Promise<void> {
  const limit = Math.max(0, Math.trunc(maxBatches));
  let previous = -1;
  let slowestBatchMs = 0;
  for (let batch = 0; batch < limit; batch++) {
    // Con tope de tiempo (cron): no arranca un lote que Vercel cortaría a la mitad; sigue en el próximo tick.
    if (options?.deadlineMs && !hasTimeForBatch(Date.now(), options.deadlineMs, slowestBatchMs)) return;
    const batchStart = Date.now();
    const result = await processBatch(runId, batchSize);
    slowestBatchMs = Math.max(slowestBatchMs, Date.now() - batchStart);
    if (result.done) return;
    // Sin avance: otro proceso tiene reservado el lote (o el proveedor no devolvió nada). Se corta acá.
    if (result.processed === previous) return;
    previous = result.processed;
  }
}
