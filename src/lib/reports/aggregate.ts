/**
 * Agregados de Reportes que se arman en memoria a partir de lo que guardan
 * las sincronizaciones (puro, con tests): nuevos detectados por marca, cambios
 * de costo por producto y movimientos de stock.
 */
import { normalizeCode, type StoredDetection } from "@/services/sync/new-detection";
import type { BrandPriceCount, CostChange, PendingNewGroup, PriceChangeSummary, ProductRef, StockMove, StockSummary } from "./types";

/** Cuántos ítems se listan en cada ranking. */
export const REPORT_TOP = 8;

export type DetectionRun = {
  runId: string;
  source: string;
  sourceLabel: string;
  startedAt: Date;
  detection: StoredDetection | null;
};

/**
 * Pendientes de aprobar por marca. De cada fuente vale la última corrida que
 * guardó detección (las anteriores quedaron viejas: lo que se aprobó o
 * descartó ya no vuelve a salir).
 */
export function groupPendingNew(runs: DetectionRun[]): PendingNewGroup[] {
  const latest = new Map<string, DetectionRun>();
  for (const run of runs) {
    if (!run.detection) continue;
    const current = latest.get(run.source);
    if (!current || current.startedAt.getTime() < run.startedAt.getTime()) latest.set(run.source, run);
  }
  const groups = new Map<string, PendingNewGroup>();
  for (const run of Array.from(latest.values())) {
    for (const item of run.detection!.items) {
      if (item.status !== "pending") continue;
      const brand = item.brand?.trim() || run.sourceLabel;
      const key = `${run.runId}|${brand.toLowerCase()}`;
      const group = groups.get(key) ?? { brand, count: 0, runId: run.runId, sourceLabel: run.sourceLabel, samples: [] };
      group.count += 1;
      if (group.samples.length < 3) group.samples.push(item.sku);
      groups.set(key, group);
    }
  }
  return Array.from(groups.values()).sort((a, b) => b.count - a.count || a.brand.localeCompare(b.brand));
}

export type CostRow = ProductRef & { from: number; to: number; at: Date };

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Un producto que cambió dos veces en el período cuenta una vez: del primer «antes» al último «después». */
function netByProduct<T extends { productId: string; at: Date; from: unknown; to: unknown }>(rows: T[]): T[] {
  const byProduct = new Map<string, T[]>();
  for (const row of rows) byProduct.set(row.productId, [...(byProduct.get(row.productId) ?? []), row]);
  return Array.from(byProduct.values()).map((list) => {
    const sorted = [...list].sort((a, b) => a.at.getTime() - b.at.getTime());
    const last = sorted[sorted.length - 1]!;
    return { ...last, from: sorted[0]!.from };
  });
}

export function summarizeCostChanges(rows: CostRow[], top = REPORT_TOP): PriceChangeSummary {
  const valid = rows.filter((r) => Number.isFinite(r.from) && Number.isFinite(r.to) && r.from > 0 && r.to > 0);
  const changes: CostChange[] = netByProduct(valid)
    .filter((c) => c.from !== c.to)
    .map((c) => ({ ...c, pct: round1(((c.to - c.from) / c.from) * 100) }));
  const ups = changes.filter((c) => c.to > c.from);
  const downs = changes.filter((c) => c.to < c.from);
  const avg = (list: CostChange[]) => (list.length ? round1(list.reduce((s, c) => s + c.pct, 0) / list.length) : null);
  const brands = new Map<string, BrandPriceCount>();
  for (const c of changes) {
    const brand = c.brand?.trim() || "Sin marca";
    const entry = brands.get(brand) ?? { brand, ups: 0, downs: 0 };
    if (c.to > c.from) entry.ups += 1;
    else entry.downs += 1;
    brands.set(brand, entry);
  }
  return {
    ups: ups.length,
    downs: downs.length,
    avgUpPct: avg(ups),
    avgDownPct: avg(downs),
    byBrand: Array.from(brands.values()).sort((a, b) => b.ups + b.downs - (a.ups + a.downs) || a.brand.localeCompare(b.brand)),
    biggestUps: [...ups].sort((a, b) => b.pct - a.pct).slice(0, top),
    biggestDowns: [...downs].sort((a, b) => a.pct - b.pct).slice(0, top),
  };
}

export type StockRow = ProductRef & { from: string | null; to: string | null; at: Date };

const OUT = "OUT_OF_STOCK";
const AVAILABLE = new Set(["IN_STOCK", "LOW_STOCK"]);

/**
 * Quedaron sin stock (estaban con algo y terminaron en «sin stock») y
 * volvieron (estaban sin stock y terminaron disponibles). Lo demás
 * (a pedido, desconocido) no es una novedad para revisar.
 */
export function classifyStockMoves(rows: StockRow[], top = REPORT_TOP): StockSummary {
  const net = netByProduct(rows.map((r) => ({ ...r, from: r.from ?? "UNKNOWN", to: r.to ?? "UNKNOWN" })));
  const wentOut: StockMove[] = net.filter((r) => r.to === OUT && r.from !== OUT && r.from !== "UNKNOWN");
  const cameBack: StockMove[] = net.filter((r) => r.from === OUT && AVAILABLE.has(r.to));
  const recent = (list: StockMove[]) => [...list].sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, top);
  return { wentOut: recent(wentOut), cameBack: recent(cameBack), wentOutCount: wentOut.length, cameBackCount: cameBack.length };
}

/** Clave estable de un nuevo detectado para no avisarlo dos veces. */
export function detectedKey(source: string, sku: string): string {
  return `${source}:${normalizeCode(sku)}`;
}

const UUID_LIKE = /^[0-9a-f]{8}-[0-9a-f]{4}-/i;

/**
 * «AT-HDVS-150 · Switcher HDMI» o solo el nombre: en Soundtec el nombre suele
 * ser el código, y el código interno a veces es un id del proveedor (uuid o
 * número de Tango) que no le dice nada a nadie.
 */
export function productLabel(p: { sku: string | null; name: string }): string {
  const sku = p.sku?.trim();
  if (!sku || UUID_LIKE.test(sku) || /^\d+$/.test(sku) || p.name.toUpperCase().includes(sku.toUpperCase())) return p.name;
  return `${sku} · ${p.name}`;
}
