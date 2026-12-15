"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, ChevronDown, ChevronUp, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { confirmDialog } from "@/components/ui/confirm-dialog";
import { SYNC_CHANNELS, SYNC_PROVIDERS, type SyncChannel } from "@/lib/sync-sources";
import { runResultText } from "@/lib/sync-run-summary";
import type { SyncSourceSchedule } from "@/services/sync/schedule";
import { readJson, runWithPolling, type ChannelOverview, type RunSummary } from "./_lib/client";
import { ChannelRow, type LiveRun } from "./_components/channel-row";
import { SourceSettings } from "./_components/source-settings";

type Notice = { tone: "success" | "error"; text: string; runId?: string } | null;

const REFRESH_WHILE_RUNNING_MS = 10_000;

/** Pantalla de sincronizaciones: una tarjeta por proveedor con sus fuentes. */
export function SyncBoard() {
  const [channels, setChannels] = useState<Record<string, ChannelOverview> | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<Notice>(null);
  const [live, setLive] = useState<{ slug: string; run: LiveRun } | null>(null);
  const [rollingBackId, setRollingBackId] = useState<string | null>(null);
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const mounted = useRef(true);

  const load = useCallback(async () => {
    try {
      const data = await readJson<{ ok: boolean; channels?: Record<string, ChannelOverview>; error?: string }>(await fetch("/api/admin/sync/overview", { cache: "no-store" }));
      if (mounted.current) setChannels(data.channels ?? {});
    } catch (error) {
      if (mounted.current) setNotice({ tone: "error", text: error instanceof Error ? error.message : "No se pudo cargar el estado." });
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void load();
    return () => {
      mounted.current = false;
    };
  }, [load]);

  // Mientras alguna corre sola (cron) o la dejaron corriendo en otra pestaña, se actualiza el avance.
  const anyRunning = !!channels && Object.values(channels).some((channel) => channel.running);
  useEffect(() => {
    if (!anyRunning || live) return;
    const timer = setInterval(() => void load(), REFRESH_WHILE_RUNNING_MS);
    return () => clearInterval(timer);
  }, [anyRunning, live, load]);

  async function handleRun(channel: SyncChannel, mode: "preview" | "apply") {
    if (
      mode === "apply" &&
      !(await confirmDialog({ message: `Se van a escribir los cambios de ${channel.via} en los productos. Después podés ver el detalle y revertirlo. ¿Seguimos?`, confirmLabel: "Sincronizar" }))
    ) {
      return;
    }
    setNotice(null);
    setLive({ slug: channel.slug, run: { runId: null, mode, summary: null } });
    try {
      const result = await runWithPolling(channel.slug, mode, (runId, summary) => setLive({ slug: channel.slug, run: { runId, mode, summary } }));
      const text = runResultText({ status: "COMPLETED", mode, ...result.summary });
      setNotice({ tone: "success", text: `${mode === "preview" ? "Prueba terminada (no se tocó nada)" : "Sincronización terminada"} · ${channel.via}: ${text}.`, runId: result.runId });
    } catch (error) {
      setNotice({ tone: "error", text: error instanceof Error ? error.message : "La sincronización falló." });
    } finally {
      setLive(null);
      await load();
    }
  }

  async function handleRollback(run: RunSummary) {
    if (
      !(await confirmDialog({
        message: "Los productos vuelven a como estaban antes de esta corrida. Los que se crearon en ella se ocultan (no se borran). ¿Revertir?",
        tone: "danger",
        confirmLabel: "Revertir",
      }))
    ) {
      return;
    }
    setRollingBackId(run.id);
    setNotice(null);
    try {
      const data = await readJson<{ ok: boolean; restored?: number; deactivated?: number; skipped?: number; error?: string }>(
        await fetch(`/api/admin/sync/run/${run.id}/rollback`, { method: "POST" })
      );
      setNotice({ tone: "success", text: `Revertida: ${data.restored ?? 0} productos restaurados y ${data.deactivated ?? 0} creados ocultos.`, runId: run.id });
    } catch (error) {
      setNotice({ tone: "error", text: error instanceof Error ? error.message : "No se pudo revertir." });
    } finally {
      setRollingBackId(null);
      await load();
    }
  }

  async function handleSaveSchedule(channel: SyncChannel, next: SyncSourceSchedule): Promise<boolean> {
    if (!channels) return false;
    setSavingSchedule(true);
    try {
      const full = Object.fromEntries(SYNC_CHANNELS.map((item) => [item.slug, item.slug === channel.slug ? next : channels[item.slug]?.schedule]));
      await readJson<{ ok: boolean; error?: string }>(
        await fetch("/api/admin/sync/schedule", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(full) })
      );
      setNotice({ tone: "success", text: `Programación de ${channel.via} guardada.` });
      await load();
      return true;
    } catch (error) {
      setNotice({ tone: "error", text: error instanceof Error ? error.message : "No se pudo guardar la programación." });
      return false;
    } finally {
      setSavingSchedule(false);
    }
  }

  const busy = live !== null;

  return (
    <div className="space-y-4">
      {notice ? (
        <div
          role="status"
          className={`flex items-start gap-2 rounded-md border px-4 py-3 text-sm ${notice.tone === "success" ? "border-success/40 bg-success/10" : "border-destructive/40 bg-destructive/10 text-destructive"}`}
        >
          {notice.tone === "success" ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" /> : <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />}
          <p className="flex-1">
            {notice.text}
            {notice.runId ? (
              <>
                {" "}
                <Link href={`/admin/sync/corridas/${notice.runId}`} className="font-medium text-accent hover:underline">
                  Ver detalle
                </Link>
              </>
            ) : null}
          </p>
          <button type="button" className="text-xs text-muted-foreground hover:text-foreground" onClick={() => setNotice(null)}>
            Cerrar
          </button>
        </div>
      ) : null}

      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">Cada proveedor con lo que trae, cómo le fue la última vez y cuándo vuelve a correr.</p>
        <Button size="sm" variant="ghost" disabled={loading} onClick={() => void load()}>
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Actualizar
        </Button>
      </div>

      {loading && !channels ? (
        <p className="flex items-center gap-2 py-10 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Cargando sincronizaciones…
        </p>
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {SYNC_PROVIDERS.map((provider) => (
            <Card key={provider.key} data-testid={`provider-${provider.key}`}>
              <CardContent className="p-5">
                <div className="mb-4 border-b border-border pb-3">
                  <h2 className="heading-3">{provider.name}</h2>
                  {provider.brands ? <p className="text-xs text-muted-foreground">{provider.brands}</p> : null}
                  {provider.note ? <p className="mt-1 text-xs text-muted-foreground" data-testid={`provider-note-${provider.key}`}>{provider.note}</p> : null}
                </div>
                <div className="divide-y divide-border">
                  {provider.channels.map((channel) => {
                    const key = channel.type === "sync" ? channel.slug : channel.key;
                    return (
                      <ChannelRow
                        key={key}
                        channel={channel}
                        overview={channels?.[key]}
                        live={live && live.slug === key ? live.run : null}
                        busy={busy}
                        rollingBackId={rollingBackId}
                        savingSchedule={savingSchedule}
                        onRun={(target, mode) => void handleRun(target, mode)}
                        onRollback={(run) => void handleRollback(run)}
                        onSaveSchedule={handleSaveSchedule}
                      />
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <div className="rounded-md border border-border">
        <button type="button" className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-medium hover:bg-secondary/50" onClick={() => setShowSettings((value) => !value)}>
          <span>
            Usuarios, contraseñas y categorías de los portales
            <span className="block text-xs font-normal text-muted-foreground">Crestron (Xtrabone), Sonance y SoundTube: acceso, destino de categoría y traducciones.</span>
          </span>
          {showSettings ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>
        {showSettings ? (
          <div className="border-t border-border p-3">
            <SourceSettings />
          </div>
        ) : null}
      </div>
    </div>
  );
}
