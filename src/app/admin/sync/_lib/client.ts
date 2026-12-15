"use client";

import type { ChannelOverview, RunSummary } from "@/server/sync/overview";
import type { SyncSlug } from "@/lib/sync-sources";

export type { ChannelOverview, RunSummary };

export interface BatchSummary {
  done: boolean;
  processed: number;
  total: number;
  created: number;
  updated: number;
  unchanged: number;
  errors: number;
}

export async function readJson<T extends { ok: boolean; error?: string }>(response: Response): Promise<T> {
  let data: T;
  try {
    data = (await response.json()) as T;
  } catch {
    throw new Error(`El servidor respondió algo inesperado (HTTP ${response.status}). Probá de nuevo.`);
  }
  if (!response.ok || !data.ok) throw new Error(data.error ?? `Error del servidor (HTTP ${response.status}).`);
  return data;
}

function toSummary(data: Partial<BatchSummary>): BatchSummary {
  return {
    done: data.done === true,
    processed: Number(data.processed) || 0,
    total: Number(data.total) || 0,
    created: Number(data.created) || 0,
    updated: Number(data.updated) || 0,
    unchanged: Number(data.unchanged) || 0,
    errors: Number(data.errors) || 0,
  };
}

/** Arranca una corrida y procesa sus lotes desde el navegador (el cron retoma si se corta). */
export async function runWithPolling(
  slug: SyncSlug,
  mode: "preview" | "apply",
  onProgress: (runId: string, summary: BatchSummary) => void
): Promise<{ runId: string; summary: BatchSummary }> {
  const start = await readJson<Partial<BatchSummary> & { ok: boolean; runId?: string; error?: string }>(
    await fetch(`/api/admin/sync/${slug}/start`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode }) })
  );
  if (!start.runId) throw new Error("El servidor no devolvió el número de la corrida.");
  let summary = toSummary(start);
  onProgress(start.runId, summary);
  for (let steps = 0; !summary.done; steps++) {
    if (steps >= 500) throw new Error("La corrida es muy larga para seguirla desde acá: sigue sola con la sincronización automática.");
    const step = await readJson<Partial<BatchSummary> & { ok: boolean; error?: string }>(await fetch(`/api/admin/sync/run/${start.runId}/step`, { method: "POST" }));
    summary = toSummary(step);
    onProgress(start.runId, summary);
  }
  return { runId: start.runId, summary };
}

export function formatWhen(value: string | null | undefined, now: Date = new Date()): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const sameDay = date.toDateString() === now.toDateString();
  const yesterday = new Date(now.getTime() - 86_400_000).toDateString() === date.toDateString();
  const time = date.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" });
  if (sameDay) return `hoy ${time}`;
  if (yesterday) return `ayer ${time}`;
  const tomorrow = new Date(now.getTime() + 86_400_000).toDateString() === date.toDateString();
  if (tomorrow) return `mañana ${time}`;
  return `${date.toLocaleDateString("es-AR", { weekday: "short", day: "numeric", month: "short" })} ${time}`;
}

export function frequencyText(everyHours: number, atHourArg: number | null): string {
  const hour = atHourArg == null ? "" : ` a las ${atHourArg} h`;
  if (everyHours === 1) return "cada hora";
  if (everyHours === 24) return `todos los días${hour}`;
  if (everyHours === 168) return `una vez por semana${hour}`;
  return `cada ${everyHours} horas${hour}`;
}
