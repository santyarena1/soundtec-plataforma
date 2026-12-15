"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Download, Loader2, Search, Undo2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { confirmDialog } from "@/components/ui/confirm-dialog";
import { UncategorizedNewNotice } from "@/components/admin/uncategorized-new-notice";
import { fieldLabel, formatChangeValue } from "@/services/sync/change-diff";
import { runResultText, runStatusLabel, runTone } from "@/lib/sync-run-summary";
import type { RunDetailRow, RunFilter } from "@/server/sync/run-detail";
import type { StoredDetection } from "@/services/sync/new-detection";
import { readJson } from "../../_lib/client";
import { DetectedPanel } from "./_detected";

type Tab = RunFilter | "nuevos";

export interface SerializedRunDetail {
  run: {
    id: string;
    source: string;
    mode: string;
    status: string;
    created: number;
    updated: number;
    unchanged: number;
    errors: number;
    processed: number;
    totalItems: number;
    stats: unknown;
  };
  counts: Record<"all" | "updated" | "created" | "noop" | "errors" | "price", number>;
  fields: Array<{ field: string; count: number }>;
  rows: RunDetailRow[];
  totalRows: number;
  page: number;
  pageSize: number;
  detection: StoredDetection | null;
  canRollback: boolean;
  detailExpired: boolean;
}

const ROW_RESULT: Record<string, { label: string; tone: "success" | "primary" | "muted" | "destructive" | "warning" }> = {
  create: { label: "Creado", tone: "success" },
  update: { label: "Actualizado", tone: "primary" },
  noop: { label: "Sin cambios", tone: "muted" },
};

function rowResult(row: RunDetailRow) {
  if (row.status === "error") return { label: "Con error", tone: "destructive" as const };
  if (row.status === "rolled_back") return { label: "Revertido", tone: "warning" as const };
  return ROW_RESULT[row.action] ?? { label: row.action, tone: "muted" as const };
}

function initialTab(detail: SerializedRunDetail): Tab {
  if (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("ver") === "nuevos" && detail.detection) return "nuevos";
  if (detail.counts.updated > 0) return "updated";
  if (detail.counts.created > 0) return "created";
  if (detail.detection?.items.some((item) => item.status === "pending")) return "nuevos";
  if (detail.counts.errors > 0) return "errors";
  return "all";
}

function uncategorizedOf(stats: unknown): number {
  if (!stats || typeof stats !== "object") return 0;
  const value = (stats as Record<string, unknown>).uncategorizedNew;
  return typeof value === "number" ? value : 0;
}

export function RunDetailView({ runId, initial, friendlyError }: { runId: string; initial: SerializedRunDetail; friendlyError: string | null }) {
  const [detail, setDetail] = useState<SerializedRunDetail>(initial);
  const [tab, setTab] = useState<Tab>("all");
  const [q, setQ] = useState("");
  const [field, setField] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rollingBack, setRollingBack] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const firstLoad = useRef(true);

  useEffect(() => setTab(initialTab(initial)), [initial]);

  const query = useCallback(
    (overrides: { tab?: Tab; q?: string; field?: string | null; page?: number } = {}) => {
      const params = new URLSearchParams();
      const t = overrides.tab ?? tab;
      params.set("filter", t === "nuevos" ? "all" : t);
      const text = (overrides.q ?? q).trim();
      if (text) params.set("q", text);
      const f = overrides.field === undefined ? field : overrides.field;
      if (f) params.set("field", f);
      params.set("page", String(overrides.page ?? page));
      params.set("pageSize", "50");
      return params;
    },
    [tab, q, field, page]
  );

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await readJson<SerializedRunDetail & { ok: boolean; error?: string }>(await fetch(`/api/admin/sync/run/${runId}?${query()}`, { cache: "no-store" }));
      setDetail(data);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "No se pudo cargar el detalle.");
    } finally {
      setLoading(false);
    }
  }, [runId, query]);

  // Recarga al cambiar solapa, campo o página; la búsqueda espera un instante a que termines de escribir.
  useEffect(() => {
    if (firstLoad.current) {
      firstLoad.current = false;
      if (tab === "all" && !q && !field && page === 1) return;
    }
    if (tab === "nuevos") return;
    const timer = setTimeout(() => void reload(), q ? 300 : 0);
    return () => clearTimeout(timer);
  }, [tab, field, page, q, reload]);

  async function rollback() {
    if (!(await confirmDialog({ message: "Los productos vuelven a como estaban antes de esta corrida. Los creados en ella se ocultan (no se borran). ¿Revertir?", tone: "danger", confirmLabel: "Revertir" }))) return;
    setRollingBack(true);
    setMessage(null);
    try {
      const data = await readJson<{ ok: boolean; restored?: number; deactivated?: number; error?: string }>(await fetch(`/api/admin/sync/run/${runId}/rollback`, { method: "POST" }));
      setMessage(`Revertida: ${data.restored ?? 0} productos restaurados y ${data.deactivated ?? 0} creados ocultos.`);
      await reload();
    } catch (rollbackError) {
      setMessage(rollbackError instanceof Error ? rollbackError.message : "No se pudo revertir.");
    } finally {
      setRollingBack(false);
    }
  }

  const pendingNew = detail.detection?.items.filter((item) => item.status === "pending").length ?? 0;
  const tabs: Array<{ key: Tab; label: string; count: number; hidden?: boolean }> = [
    { key: "updated", label: detail.run.mode === "preview" ? "Cambiarían" : "Actualizados", count: detail.counts.updated },
    { key: "created", label: detail.run.mode === "preview" ? "Se crearían" : "Creados", count: detail.counts.created },
    { key: "nuevos", label: "Nuevos detectados", count: pendingNew, hidden: !detail.detection },
    { key: "price", label: "Con cambio de precio", count: detail.counts.price, hidden: detail.counts.price === 0 },
    { key: "noop", label: "Sin cambios", count: detail.counts.noop },
    { key: "errors", label: "Con error", count: detail.counts.errors },
    { key: "all", label: "Todos", count: detail.counts.all },
  ];
  const totalPages = Math.max(1, Math.ceil(detail.totalRows / detail.pageSize));
  const exportHref = `/api/admin/sync/run/${runId}/export?${query({ page: 1 })}`;
  const summaryRun = { ...detail.run, newDetected: pendingNew };

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="space-y-3 p-5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={runTone(detail.run)}>{runStatusLabel(detail.run.status, detail.run.mode)}</Badge>
            <p className="text-lg font-semibold" data-testid="run-result">{runResultText(summaryRun)}</p>
          </div>
          {friendlyError ? <p className="text-sm text-destructive">{friendlyError}</p> : null}
          {detail.detailExpired ? (
            <p className="text-sm text-muted-foreground">El detalle producto por producto se guarda 60 días; de esta corrida queda solo el resumen.</p>
          ) : null}
          {detail.counts.all === 0 && !detail.detailExpired && detail.run.processed > 0 ? (
            <p className="text-sm text-muted-foreground">Esta corrida no guardó el detalle por producto.</p>
          ) : null}
          <UncategorizedNewNotice count={uncategorizedOf(detail.run.stats)} />
          {detail.fields.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5 text-xs" data-testid="field-chips">
              <span className="text-muted-foreground">Qué cambió:</span>
              {detail.fields.map((item) => (
                <button
                  key={item.field}
                  type="button"
                  onClick={() => {
                    setTab("updated");
                    setPage(1);
                    setField(field === item.field ? null : item.field);
                  }}
                  className={`rounded-full border px-2.5 py-0.5 transition-colors ${field === item.field ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-secondary"}`}
                >
                  {fieldLabel(item.field)} <span className="tabular-nums opacity-70">{item.count}</span>
                </button>
              ))}
            </div>
          ) : null}
          {message ? <p className="text-sm">{message}</p> : null}
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" className="flex flex-wrap gap-1">
          {tabs
            .filter((item) => !item.hidden)
            .map((item) => (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={tab === item.key}
                onClick={() => {
                  setTab(item.key);
                  setPage(1);
                  if (item.key !== "updated") setField(null);
                }}
                className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${tab === item.key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-secondary hover:text-foreground"}`}
              >
                {item.label} <span className="tabular-nums opacity-80">{item.count.toLocaleString("es-AR")}</span>
              </button>
            ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <a href={exportHref} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-card px-3 text-xs font-medium hover:bg-secondary" download>
            <Download className="h-3.5 w-3.5" />
            Descargar CSV
          </a>
          {detail.canRollback ? (
            <Button size="sm" variant="outline" disabled={rollingBack} onClick={() => void rollback()}>
              {rollingBack ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Undo2 className="h-3.5 w-3.5" />}
              Revertir esta corrida
            </Button>
          ) : null}
        </div>
      </div>

      {tab === "nuevos" && detail.detection ? (
        <DetectedPanel runId={runId} detection={detail.detection} onChanged={() => void reload()} />
      ) : (
        <Card>
          <CardContent className="p-0">
            <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
              <div className="relative min-w-[220px] flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={q}
                  onChange={(event) => {
                    setQ(event.target.value);
                    setPage(1);
                  }}
                  placeholder="Buscar por código o nombre"
                  className="pl-9"
                  aria-label="Buscar producto"
                />
              </div>
              {field ? (
                <button type="button" className="text-xs font-medium text-accent hover:underline" onClick={() => setField(null)}>
                  Solo «{fieldLabel(field)}» · quitar
                </button>
              ) : null}
              {loading ? <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /> : null}
            </div>
            {error ? <p className="px-4 py-3 text-sm text-destructive">{error}</p> : null}
            {detail.rows.length === 0 ? (
              <p className="py-10 text-center text-sm text-muted-foreground">No hay productos con este filtro.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm" data-testid="run-rows">
                  <thead className="border-b border-border bg-muted/40">
                    <tr className="text-left text-[11px] uppercase tracking-wider text-muted-foreground">
                      <th className="px-4 py-2.5">Producto</th>
                      <th className="px-4 py-2.5">Resultado</th>
                      <th className="px-4 py-2.5">Qué cambió (antes → después)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {detail.rows.map((row) => {
                      const result = rowResult(row);
                      return (
                        <tr key={row.id} className="align-top hover:bg-muted/20">
                          <td className="px-4 py-2.5">
                            {row.productId ? (
                              <Link href={`/admin/products/${row.productId}`} className="font-mono text-xs font-semibold text-accent hover:underline">
                                {row.matchValue}
                              </Link>
                            ) : (
                              <span className="font-mono text-xs font-semibold">{row.matchValue}</span>
                            )}
                            {row.productName && row.productName !== row.matchValue ? <p className="max-w-[280px] text-xs text-muted-foreground">{row.productName}</p> : null}
                            {row.productActive === false ? <p className="text-[11px] text-muted-foreground">oculto</p> : null}
                          </td>
                          <td className="px-4 py-2.5">
                            <Badge tone={result.tone}>{result.label}</Badge>
                          </td>
                          <td className="px-4 py-2.5 text-xs">
                            {row.error ? (
                              <span className="text-destructive">{row.error}</span>
                            ) : row.changes.length > 0 ? (
                              <ul className="space-y-1">
                                {row.changes.map((change, index) => (
                                  <li key={`${change.field}-${index}`}>
                                    <span className="font-medium">{fieldLabel(change.field)}:</span>{" "}
                                    {row.action === "create" ? null : (
                                      <>
                                        <span className="text-muted-foreground line-through decoration-destructive/50">{formatChangeValue(change.field, change.from)}</span> →{" "}
                                      </>
                                    )}
                                    <span>{formatChangeValue(change.field, change.to)}</span>
                                  </li>
                                ))}
                              </ul>
                            ) : row.action === "noop" ? (
                              <span className="text-muted-foreground">Lo que trajo el proveedor ya estaba igual.</span>
                            ) : (
                              <span className="text-muted-foreground">{(detail.run.mode === "preview" ? "Cambiaría" : "Cambió") + " algo que no tiene detalle (corrida anterior a este registro)."}</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {totalPages > 1 ? (
              <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-3 text-xs">
                <span className="text-muted-foreground">
                  {detail.totalRows.toLocaleString("es-AR")} productos · página {detail.page} de {totalPages}
                </span>
                <span className="flex gap-2">
                  <Button size="sm" variant="outline" disabled={page <= 1 || loading} onClick={() => setPage(page - 1)}>
                    Anterior
                  </Button>
                  <Button size="sm" variant="outline" disabled={page >= totalPages || loading} onClick={() => setPage(page + 1)}>
                    Siguiente
                  </Button>
                </span>
              </div>
            ) : null}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
