/**
 * Aprobación de «nuevos detectados»: crea los productos elegidos (sin precio,
 * «Consultá precio», rubro por equivalencia o «Sin categorizar») o los descarta
 * para que no vuelvan a aparecer. Lo creado queda en el registro de la misma
 * corrida, así que se ve en su detalle y se puede revertir con ella.
 */

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { equivalenceSourceForSync } from "@/lib/new-product-rubro";
import { listConnectors } from "./registry";
import { applyNormalizedProduct } from "./upsert";
import { toDiffJson } from "./snapshot";
import { addIgnoredNew } from "./ignored-new";
import { markDetected, normalizeCode, readStoredDetection, type StoredDetection } from "./new-detection";

/** Distribuidor que se asigna a los productos creados desde cada fuente (si existe en el sistema). */
const DISTRIBUTOR_BY_SOURCE: Partial<Record<string, string>> = { HALL_RESEARCH_WEB: "Hall Research" };

export interface ApproveResult {
  ok: boolean;
  created: number;
  failed: Array<{ sku: string; error: string }>;
  uncategorizedNew: number;
  error?: string;
}

function toJson(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value ?? null)) as Prisma.InputJsonValue;
}

async function loadRun(runId: string) {
  const run = await prisma.syncRun.findUnique({ where: { id: runId }, select: { id: true, source: true, stats: true } });
  if (!run) return null;
  return { run, detection: readStoredDetection(run.stats) };
}

async function saveDetection(runId: string, stats: Prisma.JsonValue | null, detection: StoredDetection, extra: Prisma.SyncRunUpdateInput = {}) {
  const base = stats && typeof stats === "object" && !Array.isArray(stats) ? (stats as Record<string, Prisma.JsonValue>) : {};
  await prisma.syncRun.update({ where: { id: runId }, data: { ...extra, stats: toJson({ ...base, newDetected: detection }) } });
}

export async function createDetectedProducts(runId: string, skus: string[]): Promise<ApproveResult> {
  const loaded = await loadRun(runId);
  if (!loaded) return { ok: false, created: 0, failed: [], uncategorizedNew: 0, error: "No encontré esa sincronización." };
  const { run, detection } = loaded;
  if (!detection) return { ok: false, created: 0, failed: [], uncategorizedNew: 0, error: "Esta sincronización no tiene productos nuevos detectados." };
  const connector = listConnectors().find((candidate) => candidate.source === run.source);
  if (!connector?.buildNewProducts) return { ok: false, created: 0, failed: [], uncategorizedNew: 0, error: "Esta fuente no permite crear productos desde acá." };

  const wanted = new Set(skus.map(normalizeCode));
  const pending = detection.items.filter((item) => item.status === "pending" && wanted.has(normalizeCode(item.sku))).map((item) => item.sku);
  if (pending.length === 0) return { ok: false, created: 0, failed: [], uncategorizedNew: 0, error: "No hay productos pendientes con esos códigos." };

  const products = await connector.buildNewProducts(pending);
  const built = new Set(products.map((product) => normalizeCode(product.matchValue)));
  const failed: ApproveResult["failed"] = pending
    .filter((sku) => !built.has(normalizeCode(sku)))
    .map((sku) => ({ sku, error: "Ya no está en la web del proveedor." }));
  const distributorName = DISTRIBUTOR_BY_SOURCE[run.source];
  const distributor = distributorName
    ? await prisma.distributor.findFirst({ where: { name: { equals: distributorName, mode: "insensitive" } }, select: { id: true } })
    : null;
  const equivalenceSource = equivalenceSourceForSync(run.source);

  const updates: Array<{ sku: string; status: "created"; productId: string }> = [];
  let created = 0;
  let uncategorizedNew = 0;
  for (const product of products) {
    try {
      const applied = await prisma.$transaction(async (tx) => {
        const result = await applyNormalizedProduct(tx, product, { equivalenceSource });
        if (result.action === "create" && distributor) {
          await tx.product.update({ where: { id: result.productId }, data: { distributorId: distributor.id } });
        }
        return result;
      });
      updates.push({ sku: product.matchValue, status: "created", productId: applied.productId });
      if (applied.action !== "create") continue;
      created++;
      if (applied.rubroMatched === false) uncategorizedNew++;
      await prisma.syncStagedProduct.create({
        data: {
          syncRunId: run.id,
          matchValue: product.matchValue,
          rawJson: {},
          normalizedJson: toJson({ name: product.name, brandName: product.brandName ?? null, approvedFromDetected: true }),
          diffJson: toJson(toDiffJson({ priceChanged: false, stockChanged: false, changes: applied.changes })),
          action: "create",
          status: "applied",
          productId: applied.productId,
        },
      });
    } catch (error) {
      failed.push({ sku: product.matchValue, error: error instanceof Error ? error.message : "No se pudo crear." });
    }
  }

  const fresh = await loadRun(run.id);
  const latest = fresh?.detection ?? detection;
  const base = fresh?.run.stats ?? run.stats;
  const baseObj = base && typeof base === "object" && !Array.isArray(base) ? (base as Record<string, unknown>) : {};
  const prevUncategorized = typeof baseObj.uncategorizedNew === "number" ? baseObj.uncategorizedNew : 0;
  await saveDetection(
    run.id,
    toJson({ ...baseObj, uncategorizedNew: prevUncategorized + uncategorizedNew }) as Prisma.JsonValue,
    markDetected(latest, updates),
    { created: { increment: created } }
  );
  return { ok: failed.length === 0, created, failed, uncategorizedNew, error: failed.length ? `${failed.length} no se pudieron crear.` : undefined };
}

export async function ignoreDetectedProducts(runId: string, skus: string[]): Promise<{ ok: boolean; ignored: number; error?: string }> {
  const loaded = await loadRun(runId);
  if (!loaded?.detection) return { ok: false, ignored: 0, error: "Esta sincronización no tiene productos nuevos detectados." };
  const connector = listConnectors().find((candidate) => candidate.source === loaded.run.source);
  const wanted = new Set(skus.map(normalizeCode));
  const targets = loaded.detection.items.filter((item) => item.status === "pending" && wanted.has(normalizeCode(item.sku))).map((item) => item.sku);
  if (targets.length === 0) return { ok: false, ignored: 0, error: "No hay productos pendientes con esos códigos." };
  if (connector) await addIgnoredNew(connector.slug, targets);
  await saveDetection(
    loaded.run.id,
    loaded.run.stats,
    markDetected(
      loaded.detection,
      targets.map((sku) => ({ sku, status: "ignored" as const }))
    )
  );
  return { ok: true, ignored: targets.length };
}
