"use client";

import { useState } from "react";
import Link from "next/link";
import { CalendarClock, ChevronDown, ChevronUp, FlaskConical, Loader2, Play, Upload } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { runResultText, runStatusLabel, runTone } from "@/lib/sync-run-summary";
import type { ListChannel, SyncChannel } from "@/lib/sync-sources";
import type { SyncSourceSchedule } from "@/services/sync/schedule";
import { formatWhen, frequencyText, type BatchSummary, type ChannelOverview, type RunSummary } from "../_lib/client";
import { RunHistory } from "./run-history";
import { ScheduleEditor } from "./schedule-editor";

export interface LiveRun {
  runId: string | null;
  mode: "preview" | "apply";
  summary: BatchSummary | null;
}

interface Props {
  channel: SyncChannel | ListChannel;
  overview: ChannelOverview | undefined;
  live: LiveRun | null;
  busy: boolean;
  rollingBackId: string | null;
  savingSchedule: boolean;
  onRun: (channel: SyncChannel, mode: "preview" | "apply") => void;
  onRollback: (run: RunSummary) => void;
  onSaveSchedule: (channel: SyncChannel, next: SyncSourceSchedule) => Promise<boolean>;
}

function Progress({ processed, total }: { processed: number; total: number }) {
  const percent = total > 0 ? Math.min(100, Math.round((processed / total) * 100)) : 0;
  return (
    <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full bg-primary transition-[width] duration-300" style={{ width: `${total > 0 ? percent : 8}%` }} />
    </div>
  );
}

function LastRunLine({ run }: { run: RunSummary }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
      <span className="text-muted-foreground">Última:</span>
      <span className="tabular-nums">{formatWhen(run.startedAt)}</span>
      <Badge tone={runTone(run)}>{runStatusLabel(run.status, run.mode)}</Badge>
      <span className="font-medium" data-testid="last-run-result">{runResultText(run)}</span>
      <Link href={`/admin/sync/corridas/${run.id}`} className="text-xs font-medium text-accent hover:underline">
        Ver detalle
      </Link>
      {run.error ? <p className="w-full text-xs text-destructive">{run.error}</p> : null}
    </div>
  );
}

/** Una fuente (portal, web o lista): qué trae, cómo le fue, cuándo vuelve a correr y qué se puede hacer. */
export function ChannelRow({ channel, overview, live, busy, rollingBackId, savingSchedule, onRun, onRollback, onSaveSchedule }: Props) {
  const [showHistory, setShowHistory] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState(false);
  const lastRun = overview?.lastRun ?? null;
  const running = overview?.running ?? null;
  const isSync = channel.type === "sync";
  const liveSummary = live?.summary ?? null;
  const pendingNew = lastRun?.newDetected ?? 0;
  const testId = isSync ? channel.slug : channel.key;

  return (
    <div className="space-y-3 py-4 first:pt-0 last:pb-0" data-testid={`channel-${testId}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold">{channel.via}</p>
          <p className="text-xs text-muted-foreground">{channel.brings}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {isSync ? (
            <>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => onRun(channel, "preview")} title="Muestra qué cambiaría sin tocar ningún producto">
                {live?.mode === "preview" && !liveSummary?.done ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FlaskConical className="h-3.5 w-3.5" />}
                Probar sin aplicar
              </Button>
              <Button size="sm" disabled={busy || !!running} onClick={() => onRun(channel, "apply")}>
                {live?.mode === "apply" && !liveSummary?.done ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                Sincronizar ahora
              </Button>
            </>
          ) : (
            <ButtonLink href={channel.uploadHref} size="sm">
              <Upload className="h-3.5 w-3.5" />
              Subir lista nueva
            </ButtonLink>
          )}
        </div>
      </div>

      {live && liveSummary && !liveSummary.done ? (
        <div className="space-y-1.5 rounded-md border border-primary/30 bg-primary/5 p-3" data-testid="live-progress">
          <p className="text-xs font-medium">
            {live.mode === "preview" ? "Probando" : "Sincronizando"}: {liveSummary.processed.toLocaleString("es-AR")}
            {liveSummary.total ? ` de ${liveSummary.total.toLocaleString("es-AR")}` : ""} {isSync ? channel.unit ?? "productos" : "productos"}
          </p>
          <Progress processed={liveSummary.processed} total={liveSummary.total} />
          <p className="text-xs text-muted-foreground">{runResultText({ status: "COMPLETED", mode: live.mode, ...liveSummary })}</p>
        </div>
      ) : running ? (
        <div className="space-y-1.5 rounded-md border border-primary/30 bg-primary/5 p-3">
          <p className="text-xs font-medium">{running.trigger === "CRON" ? "Corriendo sola" : "En curso"}: {runResultText(running)}</p>
          <Progress processed={running.processed} total={running.totalItems} />
        </div>
      ) : null}

      {lastRun ? (
        <LastRunLine run={lastRun} />
      ) : (
        <p className="text-sm text-muted-foreground">{isSync ? "Todavía no corrió nunca." : channel.recordsRuns ? "Todavía no se subió ninguna lista desde que se guarda el historial." : "Las subidas de esta lista se ven en su pantalla."}</p>
      )}

      {pendingNew > 0 && lastRun ? (
        <Link
          href={`/admin/sync/corridas/${lastRun.id}?ver=nuevos`}
          className="flex items-center justify-between gap-3 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm hover:bg-amber-500/15"
          data-testid="pending-new"
        >
          <span>
            <span className="font-semibold">{pendingNew} productos</span> están en la web del fabricante y no en el sistema.
          </span>
          <span className="shrink-0 font-medium text-accent">Revisar y aprobar</span>
        </Link>
      ) : null}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {isSync && overview?.schedule ? (
          <span className="inline-flex items-center gap-1">
            <CalendarClock className="h-3.5 w-3.5" />
            {overview.schedule.enabled ? (
              <>
                Automática {frequencyText(overview.schedule.everyHours, overview.schedule.atHourArg)} · próxima {formatWhen(overview.nextRunAt)}
              </>
            ) : (
              "No corre sola"
            )}
            <button type="button" className="ml-1 font-medium text-accent hover:underline" onClick={() => setEditingSchedule((value) => !value)}>
              Cambiar
            </button>
          </span>
        ) : null}
        {overview && overview.history.length > 0 ? (
          <button type="button" className="inline-flex items-center gap-1 font-medium text-foreground hover:underline" onClick={() => setShowHistory((value) => !value)}>
            {showHistory ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            Historial ({overview.history.length})
          </button>
        ) : null}
        {!isSync && !channel.recordsRuns ? (
          <Link href={channel.uploadHref} className="font-medium text-accent hover:underline">
            Ver la lista actual
          </Link>
        ) : null}
      </div>

      {isSync && editingSchedule && overview?.schedule ? (
        <ScheduleEditor
          value={overview.schedule}
          saving={savingSchedule}
          onCancel={() => setEditingSchedule(false)}
          onSave={async (next) => {
            if (await onSaveSchedule(channel, next)) setEditingSchedule(false);
          }}
        />
      ) : null}

      {showHistory && overview ? <RunHistory runs={overview.history} busy={busy} rollingBackId={rollingBackId} onRollback={onRollback} /> : null}
    </div>
  );
}
