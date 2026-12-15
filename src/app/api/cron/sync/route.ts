import { NextRequest, NextResponse } from "next/server";
import type { SyncSourceKind } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { runToCompletion, startRun } from "@/services/sync/pipeline";
import {
  getSchedule,
  isDue,
  lastCompletedRunMs,
} from "@/services/sync/schedule";
import { syncTickAction } from "@/services/sync/tick";
import { pruneSyncDetail } from "@/services/sync/retention";

export const maxDuration = 300;
/** Se dejan ~50 s de margen al corte de Vercel (300 s) para cerrar el lote y responder. */
const TIME_BUDGET_MS = 250_000;
export const dynamic = "force-dynamic";

const SOURCE_KIND: Record<"crestron" | "crestron-web" | "sonance" | "soundtube" | "hall-research-web" | "catalog-web", SyncSourceKind> = {
  crestron: "CRESTRON",
  "crestron-web": "CRESTRON_WEB",
  "hall-research-web": "HALL_RESEARCH_WEB",
  "catalog-web": "CATALOG_WEB",
  sonance: "SONANCE",
  soundtube: "SOUNDTUBE",
};

type SyncSource = keyof typeof SOURCE_KIND;

const RUN_COUNTERS_SELECT = {
  status: true,
  totalItems: true,
  processed: true,
  matched: true,
  created: true,
  updated: true,
  priceChanges: true,
  stockChanges: true,
  errors: true,
  error: true,
  finishedAt: true,
} as const;

/** Corrida aplicándose que quedó a medias (el cron la retoma en cada tick hasta terminar). */
async function unfinishedApplyRun(source: SyncSource) {
  return prisma.syncRun.findFirst({
    where: { source: SOURCE_KIND[source], mode: "apply", status: { in: ["RUNNING", "APPLYING"] } },
    orderBy: { startedAt: "desc" },
    select: { id: true },
  });
}

async function executeSource(
  source: SyncSource,
  mode: "preview" | "apply",
  deadlineMs: number
) {
  const existing = await prisma.syncRun.findFirst({
    where: {
      source: SOURCE_KIND[source],
      status: { in: ["RUNNING", "APPLYING", "PREVIEW_READY"] },
    },
    orderBy: { startedAt: "desc" },
    select: { id: true },
  });
  const resumed = !!existing;
  const runId = existing
    ? existing.id
    : (await startRun(source, mode, "CRON")).runId;

  await runToCompletion(runId, undefined, undefined, { deadlineMs });
  const counters = await prisma.syncRun.findUnique({
    where: { id: runId },
    select: RUN_COUNTERS_SELECT,
  });
  if (!counters) {
    throw new Error(`Sync run not found after processing: ${runId}`);
  }
  return { runId, resumed, counters };
}

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  const authorization = req.headers.get("authorization");
  if (!cronSecret || authorization !== `Bearer ${cronSecret}`) {
    return NextResponse.json(
      { ok: false, error: "Unauthorized" },
      { status: 401 }
    );
  }

  const deadlineMs = Date.now() + TIME_BUDGET_MS;
  try {
    const sourceParam = req.nextUrl.searchParams.get("source");
    if (
      sourceParam !== null &&
      sourceParam !== "crestron" &&
      sourceParam !== "sonance"
    ) {
      return NextResponse.json(
        { ok: false, error: "source must be crestron or sonance" },
        { status: 400 }
      );
    }
    if (sourceParam !== null) {
      const modeParam = req.nextUrl.searchParams.get("mode") ?? "apply";
      if (modeParam !== "preview" && modeParam !== "apply") {
        return NextResponse.json(
          { ok: false, error: "mode must be preview or apply" },
          { status: 400 }
        );
      }
      const result = await executeSource(sourceParam, modeParam, deadlineMs);
      return NextResponse.json({
        ok: true,
        runId: result.runId,
        resumed: result.resumed,
        ...result.counters,
      });
    }

    const schedule = await getSchedule();
    const nowUtcMs = Date.now();
    const sources: SyncSource[] = ["crestron", "crestron-web", "sonance", "soundtube", "hall-research-web", "catalog-web"];
    const results = [];
    for (const source of sources) {
      try {
        if (Date.now() >= deadlineMs) {
          results.push({ source, ran: false, reason: "no_time" });
          continue;
        }
        const enabled = schedule[source].enabled;
        const hasUnfinishedRun = enabled && !!(await unfinishedApplyRun(source));
        const due = enabled && !hasUnfinishedRun && isDue(source, schedule, nowUtcMs, await lastCompletedRunMs(source));
        const action = syncTickAction({ enabled, due, hasUnfinishedRun });
        if (action === "skip") {
          results.push({
            source,
            ran: false,
            reason: enabled ? "not_due" : "disabled",
          });
          continue;
        }
        const result = await executeSource(source, "apply", deadlineMs);
        results.push({
          source,
          ran: true,
          runId: result.runId,
          resumed: result.resumed,
          counters: result.counters,
        });
      } catch (sourceError) {
        results.push({
          source,
          ran: true,
          error:
            sourceError instanceof Error
              ? sourceError.message
              : "Unknown sync error",
        });
      }
    }
    // Registro acotado: detalle por producto de los últimos 60 días, sin datos crudos.
    const retention = Date.now() < deadlineMs ? await pruneSyncDetail().catch((pruneError) => ({ error: pruneError instanceof Error ? pruneError.message : String(pruneError) })) : null;
    return NextResponse.json({ ok: true, mode: "scheduler", results, retention });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown sync error";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
