"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ExternalLink, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { confirmDialog } from "@/components/ui/confirm-dialog";
import { UncategorizedNewNotice } from "@/components/admin/uncategorized-new-notice";
import type { DetectedNewItem, StoredDetection } from "@/services/sync/new-detection";
import { readJson } from "../../_lib/client";

interface Props {
  runId: string;
  detection: StoredDetection;
  onChanged: () => void;
}

const STATUS: Record<DetectedNewItem["status"], { label: string; tone: "warning" | "success" | "muted" }> = {
  pending: { label: "Para revisar", tone: "warning" },
  created: { label: "Creado", tone: "success" },
  ignored: { label: "Descartado", tone: "muted" },
};

/**
 * Productos que están en la web del fabricante y no en el sistema. Se crean
 * solo los que elija el admin: sin precio («Consultá precio») hasta que llegue
 * la lista, con rubro por equivalencia o en «Sin categorizar».
 */
export function DetectedPanel({ runId, detection, onChanged }: Props) {
  const [items, setItems] = useState(detection.items);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState("");
  const [working, setWorking] = useState<"create" | "ignore" | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [uncategorized, setUncategorized] = useState(0);

  // Al recargar el detalle llegan los productos creados con su ficha.
  useEffect(() => setItems(detection.items), [detection]);

  const visible = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    return items.filter((item) => !needle || `${item.sku} ${item.name ?? ""} ${item.brand ?? ""} ${item.category ?? ""}`.toLowerCase().includes(needle));
  }, [items, filter]);
  const pendingVisible = visible.filter((item) => item.status === "pending");
  const allChecked = pendingVisible.length > 0 && pendingVisible.every((item) => selected.has(item.sku));

  function toggle(sku: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(sku)) next.delete(sku);
      else next.add(sku);
      return next;
    });
  }

  async function act(action: "create" | "ignore") {
    const skus = Array.from(selected);
    if (skus.length === 0) return;
    const text =
      action === "create"
        ? `Se crean ${skus.length} productos con los datos de la web, sin precio («Consultá precio») hasta que llegue la lista de precios. El rubro sale de Equivalencias; si no hay, quedan en Sin categorizar. ¿Crear?`
        : `${skus.length} productos dejan de ofrecerse como nuevos (no se crea nada). ¿Descartar?`;
    if (!(await confirmDialog({ message: text, confirmLabel: action === "create" ? "Crear" : "Descartar", tone: action === "ignore" ? "danger" : "default" }))) return;
    setWorking(action);
    setMessage(null);
    try {
      const response = await fetch(`/api/admin/sync/run/${runId}/detected`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, skus }) });
      const data = await readJson<{ ok: boolean; created?: number; ignored?: number; failed?: Array<{ sku: string; error: string }>; uncategorizedNew?: number; error?: string }>(response);
      const failedSkus = new Set((data.failed ?? []).map((failure) => failure.sku.toUpperCase()));
      const done = skus.filter((sku) => !failedSkus.has(sku.toUpperCase()));
      setItems((current) => current.map((item) => (done.includes(item.sku) ? { ...item, status: action === "create" ? "created" : "ignored" } : item)));
      setSelected(new Set());
      setUncategorized(data.uncategorizedNew ?? 0);
      const failedText = data.failed?.length ? ` No se pudieron crear: ${data.failed.map((failure) => `${failure.sku} (${failure.error})`).join(", ")}.` : "";
      setMessage({ ok: true, text: action === "create" ? `Listo: ${data.created ?? 0} productos creados.${failedText}` : `Listo: ${data.ignored ?? 0} descartados.` });
      onChanged();
    } catch (error) {
      setMessage({ ok: false, text: error instanceof Error ? error.message : "No se pudo completar." });
    } finally {
      setWorking(null);
    }
  }

  return (
    <Card data-testid="detected-panel">
      <CardContent className="space-y-4 p-5">
        <div className="space-y-1 text-sm">
          <p>
            Estos productos están publicados en la web del fabricante y no existen en el sistema. La sincronización no los crea sola: elegí cuáles querés sumar.
          </p>
          <p className="text-xs text-muted-foreground">
            Se crean visibles como «Consultá precio» (sin costo) hasta que los traiga la lista de precios, que los reconoce por el código y les carga el costo.
            {detection.hidden ? ` No se muestran ${detection.hidden} que el fabricante tiene ocultos en su web.` : ""}
            {detection.families ? ` Tampoco ${detection.families} páginas de familia sin un modelo concreto.` : ""}
            {detection.ignored ? ` ${detection.ignored} descartados antes.` : ""}
          </p>
        </div>

        {detection.brands && detection.brands.length > 0 ? (
          <div className="overflow-x-auto rounded-md border border-border" data-testid="detected-brands">
            <table className="w-full text-xs">
              <thead className="bg-muted/50 text-left text-muted-foreground">
                <tr>
                  <th className="px-3 py-2">Marca</th>
                  <th className="px-3 py-2 text-right">En la web</th>
                  <th className="px-3 py-2 text-right">En el sistema</th>
                  <th className="px-3 py-2 text-right">Nuevos</th>
                  <th className="px-3 py-2">Afuera y por qué</th>
                </tr>
              </thead>
              <tbody>
                {detection.brands.map((row) => (
                  <tr key={row.brand} className="border-t border-border align-top">
                    <td className="px-3 py-2 font-medium">
                      {row.brand}
                      <span className="block font-normal text-muted-foreground">{row.site.replace(/^https?:\/\/(www\.)?/, "")}</span>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{row.inWeb}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{row.inSystem}</td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">{row.detected}</td>
                    <td className="px-3 py-2 text-muted-foreground">
                      {row.error ? <span className="block text-destructive">{row.error}</span> : null}
                      {row.excluded.length > 0 ? row.excluded.map((entry) => `${entry.count} ${entry.reason}`).join(" · ") : row.error ? null : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}

        {detection.variants.length > 0 ? (
          <details className="rounded-md border border-border px-3 py-2 text-xs">
            <summary className="cursor-pointer font-medium">{detection.variants.length} series que ya tenemos cargadas por modelo (no se ofrecen)</summary>
            <ul className="mt-2 space-y-0.5 text-muted-foreground">
              {detection.variants.map((variant) => (
                <li key={variant.sku}>
                  <span className="font-mono text-foreground">{variant.sku}</span> → {variant.existing.join(", ")}
                </li>
              ))}
            </ul>
          </details>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          <Input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Filtrar por código, nombre, marca o categoría" className="max-w-sm" aria-label="Filtrar nuevos detectados" />
          <span className="flex-1" />
          <Button size="sm" variant="ghost" disabled={selected.size === 0 || working !== null} onClick={() => void act("ignore")}>
            {working === "ignore" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            Descartar
          </Button>
          <Button size="sm" disabled={selected.size === 0 || working !== null} onClick={() => void act("create")}>
            {working === "create" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            Crear {selected.size > 0 ? selected.size : ""} seleccionados
          </Button>
        </div>
        {message ? <p className={`text-sm ${message.ok ? "text-success" : "text-destructive"}`}>{message.text}</p> : null}
        <UncategorizedNewNotice count={uncategorized} />

        {visible.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">No hay productos nuevos en la web.</p>
        ) : (
          <div className="overflow-x-auto rounded-md border border-border">
            <table className="w-full text-sm">
              <thead className="border-b border-border bg-muted/40">
                <tr className="text-left text-[11px] uppercase tracking-wider text-muted-foreground">
                  <th className="w-10 px-3 py-2.5">
                    <input
                      type="checkbox"
                      aria-label="Elegir todos"
                      checked={allChecked}
                      disabled={pendingVisible.length === 0}
                      onChange={() => setSelected(allChecked ? new Set() : new Set(pendingVisible.map((item) => item.sku)))}
                    />
                  </th>
                  <th className="px-3 py-2.5">Producto</th>
                  <th className="px-3 py-2.5">Marca</th>
                  <th className="px-3 py-2.5">Categoría en la web</th>
                  <th className="px-3 py-2.5">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {visible.map((item) => (
                  <tr key={item.sku} className="align-top hover:bg-muted/20" data-testid="detected-row">
                    <td className="px-3 py-2.5">
                      <input type="checkbox" aria-label={`Elegir ${item.sku}`} disabled={item.status !== "pending"} checked={selected.has(item.sku)} onChange={() => toggle(item.sku)} />
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-start gap-3">
                        {item.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={item.imageUrl} alt="" width={48} height={48} loading="lazy" className="h-12 w-12 shrink-0 rounded border border-border bg-white object-contain" />
                        ) : null}
                        <div>
                          <p className="font-mono text-xs font-semibold">{item.sku}</p>
                          {item.name ? <p className="text-xs text-muted-foreground">{item.name}</p> : null}
                          {item.url ? (
                            <a href={item.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[11px] text-accent hover:underline">
                              Ver en la web <ExternalLink className="h-3 w-3" />
                            </a>
                          ) : null}
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-xs">{item.brand ?? "—"}</td>
                    <td className="px-3 py-2.5 text-xs">{item.category ?? "—"}</td>
                    <td className="px-3 py-2.5">
                      <Badge tone={STATUS[item.status].tone}>{STATUS[item.status].label}</Badge>
                      {item.status === "created" && item.productId ? (
                        <Link href={`/admin/products/${item.productId}`} className="mt-1 block text-[11px] text-accent hover:underline">
                          Abrir ficha
                        </Link>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
