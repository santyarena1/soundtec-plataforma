import type { SyncSourceKind } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSetting, setSetting } from "@/lib/settings";
import { isDueAt } from "./tick";

export type ScheduledSource = "crestron" | "crestron-web" | "sonance" | "soundtube" | "hall-research-web" | "catalog-web";

export interface SyncSourceSchedule {
  enabled: boolean;
  everyHours: number;
  atHourArg: number | null;
}

export interface SyncScheduleConfig {
  crestron: SyncSourceSchedule;
  "crestron-web": SyncSourceSchedule;
  sonance: SyncSourceSchedule;
  soundtube: SyncSourceSchedule;
  "hall-research-web": SyncSourceSchedule;
  "catalog-web": SyncSourceSchedule;
}

const SCHEDULE_KEY = "sync.schedule";

export const DEFAULT_SCHEDULE: SyncScheduleConfig = {
  crestron: { enabled: true, everyHours: 168, atHourArg: 8 },
  "crestron-web": { enabled: false, everyHours: 168, atHourArg: 4 },
  sonance: { enabled: true, everyHours: 168, atHourArg: 6 },
  soundtube: { enabled: true, everyHours: 168, atHourArg: 7 },
  "hall-research-web": { enabled: false, everyHours: 168, atHourArg: 5 },
  // Webs de fabricantes sin conector: una vez por semana, de madrugada (solo detecta, no escribe productos).
  "catalog-web": { enabled: true, everyHours: 168, atHourArg: 3 },
};

function normalizedSource(
  value: unknown,
  fallback: SyncSourceSchedule
): SyncSourceSchedule {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ...fallback };
  }
  const source = value as Record<string, unknown>;
  const everyHours =
    typeof source.everyHours === "number" &&
    Number.isFinite(source.everyHours) &&
    source.everyHours > 0
      ? Math.min(8760, Math.max(1, source.everyHours))
      : fallback.everyHours;
  const atHourArg =
    source.atHourArg === null
      ? null
      : typeof source.atHourArg === "number" &&
          Number.isInteger(source.atHourArg) &&
          source.atHourArg >= 0 &&
          source.atHourArg <= 23
        ? source.atHourArg
        : fallback.atHourArg;
  return {
    enabled:
      typeof source.enabled === "boolean"
        ? source.enabled
        : fallback.enabled,
    everyHours,
    atHourArg,
  };
}

export async function getSchedule(): Promise<SyncScheduleConfig> {
  try {
    const raw = await getSetting(SCHEDULE_KEY, "");
    if (!raw) {
      return {
        crestron: { ...DEFAULT_SCHEDULE.crestron },
        "crestron-web": { ...DEFAULT_SCHEDULE["crestron-web"] },
        sonance: { ...DEFAULT_SCHEDULE.sonance },
        soundtube: { ...DEFAULT_SCHEDULE.soundtube },
        "hall-research-web": { ...DEFAULT_SCHEDULE["hall-research-web"] },
        "catalog-web": { ...DEFAULT_SCHEDULE["catalog-web"] },
      };
    }
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      crestron: normalizedSource(
        parsed?.crestron,
        DEFAULT_SCHEDULE.crestron
      ),
      "crestron-web": normalizedSource(
        parsed?.["crestron-web"],
        DEFAULT_SCHEDULE["crestron-web"]
      ),
      sonance: normalizedSource(
        parsed?.sonance,
        DEFAULT_SCHEDULE.sonance
      ),
      soundtube: normalizedSource(parsed?.soundtube, DEFAULT_SCHEDULE.soundtube),
      "hall-research-web": normalizedSource(parsed?.["hall-research-web"], DEFAULT_SCHEDULE["hall-research-web"]),
      "catalog-web": normalizedSource(parsed?.["catalog-web"], DEFAULT_SCHEDULE["catalog-web"]),
    };
  } catch {
    return {
      crestron: { ...DEFAULT_SCHEDULE.crestron },
      "crestron-web": { ...DEFAULT_SCHEDULE["crestron-web"] },
      sonance: { ...DEFAULT_SCHEDULE.sonance },
      soundtube: { ...DEFAULT_SCHEDULE.soundtube },
      "hall-research-web": { ...DEFAULT_SCHEDULE["hall-research-web"] },
      "catalog-web": { ...DEFAULT_SCHEDULE["catalog-web"] },
    };
  }
}

export async function saveSchedule(cfg: SyncScheduleConfig): Promise<void> {
  await setSetting(SCHEDULE_KEY, JSON.stringify(cfg));
}

/** Le toca una corrida nueva (ver isDueAt: hora ART elegida y margen sobre el intervalo). */
export function isDue(
  source: ScheduledSource,
  cfg: SyncScheduleConfig,
  nowUtcMs: number,
  lastRunMs: number | null
): boolean {
  return isDueAt(cfg[source], nowUtcMs, lastRunMs);
}

/** Inicio de la última corrida aplicada completa: el intervalo se cuenta de inicio a inicio. */
export async function lastCompletedRunMs(
  source: ScheduledSource
): Promise<number | null> {
  const sourceKind: Record<ScheduledSource, SyncSourceKind> = {
    crestron: "CRESTRON",
    "crestron-web": "CRESTRON_WEB",
    "hall-research-web": "HALL_RESEARCH_WEB",
    "catalog-web": "CATALOG_WEB",
    sonance: "SONANCE",
    soundtube: "SOUNDTUBE",
  };
  const run = await prisma.syncRun.findFirst({
    // Solo cuenta una aplicación real: una vista previa manual no reemplaza la corrida programada.
    where: { source: sourceKind[source], status: "COMPLETED", mode: "apply" },
    orderBy: { startedAt: "desc" },
    select: { startedAt: true },
  });
  return run?.startedAt?.getTime() ?? null;
}
