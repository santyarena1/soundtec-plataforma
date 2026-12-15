/**
 * Estado de cada fuente para la pantalla de sincronizaciones: última corrida,
 * próxima automática, corrida en curso, nuevos detectados pendientes e historial.
 */

import type { SyncRun, SyncSourceKind } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSchedule, type SyncSourceSchedule } from "@/services/sync/schedule";
import { nextDueAt } from "@/services/sync/tick";
import { pendingCount, readStoredDetection } from "@/services/sync/new-detection";
import { friendlySyncError } from "@/lib/sync-run-summary";
import { HALL_PRICE_LIST_ORIGIN, SYNC_CHANNELS, type SyncSlug } from "@/lib/sync-sources";

const HISTORY = 10;
const ACTIVE = ["RUNNING", "APPLYING", "PENDING"];

export interface RunSummary {
  id: string;
  mode: string;
  status: string;
  trigger: string;
  totalItems: number;
  processed: number;
  created: number;
  updated: number;
  unchanged: number;
  errors: number;
  priceChanges: number;
  newDetected: number;
  startedAt: string;
  finishedAt: string | null;
  rolledBackAt: string | null;
  error: string | null;
  canRollback: boolean;
  fileName?: string;
}

export interface ChannelOverview {
  key: string;
  lastRun: RunSummary | null;
  running: RunSummary | null;
  nextRunAt: string | null;
  schedule: SyncSourceSchedule | null;
  history: RunSummary[];
}

function summarize(run: SyncRun): RunSummary {
  const detection = readStoredDetection(run.stats);
  const stats = run.stats && typeof run.stats === "object" && !Array.isArray(run.stats) ? (run.stats as Record<string, unknown>) : {};
  return {
    id: run.id,
    mode: run.mode,
    status: run.status,
    trigger: run.trigger,
    totalItems: run.totalItems,
    processed: run.processed,
    created: run.created,
    updated: run.updated,
    unchanged: run.unchanged,
    errors: run.errors,
    priceChanges: run.priceChanges,
    newDetected: pendingCount(detection),
    startedAt: run.startedAt.toISOString(),
    finishedAt: run.finishedAt?.toISOString() ?? null,
    rolledBackAt: run.rolledBackAt?.toISOString() ?? null,
    error: friendlySyncError(run.error),
    canRollback: run.mode === "apply" && run.status === "COMPLETED" && !run.rolledBackAt && run.updated + run.created > 0,
    fileName: typeof stats.fileName === "string" ? stats.fileName : undefined,
  };
}

async function channelHistory(kind: SyncSourceKind, extra: object = {}): Promise<SyncRun[]> {
  return prisma.syncRun.findMany({ where: { source: kind, ...extra }, orderBy: { startedAt: "desc" }, take: HISTORY });
}

export async function loadSyncOverview(now: Date = new Date()): Promise<Record<string, ChannelOverview>> {
  const schedule = await getSchedule();
  const out: Record<string, ChannelOverview> = {};

  await Promise.all(
    SYNC_CHANNELS.map(async (channel) => {
      const runs = await channelHistory(channel.kind as SyncSourceKind);
      const lastApplied = await prisma.syncRun.findFirst({
        where: { source: channel.kind as SyncSourceKind, status: "COMPLETED", mode: "apply" },
        orderBy: { startedAt: "desc" },
        select: { startedAt: true },
      });
      const sched = schedule[channel.slug as SyncSlug];
      const running = runs.find((run) => ACTIVE.includes(run.status)) ?? null;
      out[channel.slug] = {
        key: channel.slug,
        lastRun: runs[0] ? summarize(runs[0]) : null,
        running: running ? summarize(running) : null,
        nextRunAt: nextDueAt(sched, now.getTime(), lastApplied?.startedAt.getTime() ?? null)?.toISOString() ?? null,
        schedule: sched,
        history: runs.map(summarize),
      };
    })
  );

  const listRuns = await channelHistory("EXCEL", { stats: { path: ["origin"], equals: HALL_PRICE_LIST_ORIGIN } });
  out["hall-price-list"] = {
    key: "hall-price-list",
    lastRun: listRuns[0] ? summarize(listRuns[0]) : null,
    running: null,
    nextRunAt: null,
    schedule: null,
    history: listRuns.map(summarize),
  };
  return out;
}
