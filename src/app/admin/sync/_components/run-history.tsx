"use client";

import Link from "next/link";
import { Loader2, Undo2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { runResultText, runStatusLabel, runTone } from "@/lib/sync-run-summary";
import { formatWhen, type RunSummary } from "../_lib/client";

interface Props {
  runs: RunSummary[];
  busy: boolean;
  rollingBackId: string | null;
  onRollback: (run: RunSummary) => void;
}

/** Últimas corridas de una fuente, con su resultado en palabras y acceso al detalle. */
export function RunHistory({ runs, busy, rollingBackId, onRollback }: Props) {
  if (runs.length === 0) return <p className="py-3 text-xs text-muted-foreground">Todavía no corrió nunca.</p>;
  return (
    <ul className="divide-y divide-border rounded-md border border-border" data-testid="run-history">
      {runs.map((run) => (
        <li key={run.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-xs">
          <span className="w-28 shrink-0 tabular-nums text-muted-foreground">{formatWhen(run.startedAt)}</span>
          <Badge tone={runTone(run)}>{runStatusLabel(run.status, run.mode)}</Badge>
          <span className="text-muted-foreground">{run.trigger === "CRON" ? "automática" : "manual"}</span>
          <span className="min-w-0 flex-1 text-foreground">
            {runResultText(run)}
            {run.fileName ? <span className="text-muted-foreground"> · {run.fileName}</span> : null}
            {run.error ? <span className="block text-destructive">{run.error}</span> : null}
          </span>
          <span className="flex shrink-0 gap-1">
            <Link href={`/admin/sync/corridas/${run.id}`} className="rounded-md px-2 py-1 font-medium text-accent hover:bg-secondary">
              Ver detalle
            </Link>
            {run.canRollback ? (
              <Button size="sm" variant="ghost" disabled={busy || rollingBackId !== null} onClick={() => onRollback(run)} title="Vuelve los productos a como estaban antes de esta corrida">
                {rollingBackId === run.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Undo2 className="h-3.5 w-3.5" />}
                Revertir
              </Button>
            ) : null}
          </span>
        </li>
      ))}
    </ul>
  );
}
