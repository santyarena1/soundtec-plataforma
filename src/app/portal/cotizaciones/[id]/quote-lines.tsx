"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { BadgePercent, ImageOff, Loader2, Minus, Plus } from "lucide-react";
import { Modal } from "@/components/ui/dialog";
import { optimizedImage } from "@/lib/image-url";
import { cn, formatUsd } from "@/lib/utils";
import type { QuoteTotals } from "@/lib/cotizador/core";
import type { PanelLine } from "@/server/cotizador/quotes";
import { askForDiscount, changeQuantity, removeLine, saveLineNote } from "@/server/actions/cotizador";
import { showToast } from "@/components/portal/portal-toaster";

export interface RequestView {
  id: string;
  target: string;
  comment: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  percent: number | null;
  by: string;
  decidedBy: string | null;
  note: string | null;
  at: string;
}

const pct = (n: number) => `${Number(n.toFixed(2)).toLocaleString("es-AR")} %`;

/** Líneas de la cotización completa: cantidad, quitar, nota por línea y «Pedir descuento». */
export function QuoteLines({
  quoteId,
  lines,
  totals,
  editable,
  pendingItemIds,
  requests,
}: {
  quoteId: string;
  lines: PanelLine[];
  totals: QuoteTotals;
  editable: boolean;
  pendingItemIds: Array<string | null>;
  requests: RequestView[];
}) {
  const router = useRouter();
  const [busy, setBusy] = React.useState<string | null>(null);
  const [asking, setAsking] = React.useState<{ itemId: string | null; label: string } | null>(null);

  async function run(key: string, fn: () => Promise<{ ok: boolean; error?: string }>) {
    setBusy(key);
    try {
      const res = await fn();
      if (!res.ok) showToast({ type: "error", title: res.error ?? "No se pudo guardar." });
      else router.refresh();
    } finally {
      setBusy(null);
    }
  }

  const quotePending = pendingItemIds.includes(null);

  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-4">
        <h2 className="text-lg font-semibold">Productos</h2>
        {editable ? (
          <a href="/portal/products" className="text-[15px] font-semibold text-success hover:underline">
            + Agregar más desde el catálogo
          </a>
        ) : null}
      </div>

      {lines.length === 0 ? (
        <p className="px-5 py-10 text-center text-[16px] text-muted-foreground">Todavía no tiene productos. Prendé el Cotizador y agregalos desde el catálogo.</p>
      ) : (
        <ul className="divide-y divide-border">
          {lines.map((line) => {
            const linePending = pendingItemIds.includes(line.id);
            return (
              <li key={line.id} className="flex gap-4 px-5 py-4" data-testid="quote-line">
                <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-white p-1 sm:h-20 sm:w-20">
                  {line.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={optimizedImage(line.imageUrl, 256) ?? line.imageUrl} alt="" className="h-full w-full object-contain" loading="lazy" />
                  ) : (
                    <ImageOff className="h-6 w-6 text-muted-foreground/40" aria-hidden />
                  )}
                </div>
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{[line.brand, line.code].filter(Boolean).join(" · ")}</p>
                      <p className="text-[17px] font-semibold leading-snug">{line.name}</p>
                      <p className="mt-0.5 text-[14px] text-muted-foreground">
                        {line.approvedDiscountPercent ? (
                          <>
                            <span className="line-through">{formatUsd(line.unitPriceUsd)}</span>{" "}
                            <span className="font-semibold text-success">{formatUsd(line.unitFinalUsd)} c/u · descuento aprobado {pct(line.approvedDiscountPercent)}</span>
                          </>
                        ) : (
                          <>
                            {formatUsd(line.unitFinalUsd)} c/u{line.conditionLabel ? ` · ${line.conditionLabel}` : ""}
                          </>
                        )}
                      </p>
                    </div>
                    <p className="text-lg font-bold tabular-nums">{formatUsd(line.subtotalUsd)}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {editable ? (
                      <div className="flex items-center rounded-lg border border-border">
                        <button
                          type="button"
                          aria-label={`Una unidad menos de ${line.name}`}
                          disabled={busy !== null || line.quantity <= 1}
                          onClick={() => void run(line.id, () => changeQuantity(line.id, line.quantity - 1))}
                          className="flex h-11 w-11 items-center justify-center hover:bg-secondary disabled:opacity-40"
                        >
                          <Minus className="h-4 w-4" />
                        </button>
                        <QuantityInput value={line.quantity} disabled={busy !== null} onCommit={(q) => void run(line.id, () => changeQuantity(line.id, q))} label={line.name} />
                        <button
                          type="button"
                          aria-label={`Una unidad más de ${line.name}`}
                          disabled={busy !== null}
                          onClick={() => void run(line.id, () => changeQuantity(line.id, line.quantity + 1))}
                          className="flex h-11 w-11 items-center justify-center hover:bg-secondary disabled:opacity-40"
                        >
                          <Plus className="h-4 w-4" />
                        </button>
                      </div>
                    ) : (
                      <span className="text-[15px]">Cantidad: <strong>{line.quantity}</strong></span>
                    )}
                    {busy === line.id ? <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-hidden /> : null}
                    {editable ? (
                      <>
                        {linePending ? (
                          <span className="rounded-md bg-warning/10 px-2.5 py-1.5 text-sm font-medium text-warning">Descuento pedido · esperando aprobación</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setAsking({ itemId: line.id, label: line.name })}
                            className="inline-flex h-11 items-center gap-1.5 rounded-lg border border-border px-3 text-[15px] font-medium hover:bg-secondary"
                          >
                            <BadgePercent className="h-4 w-4" aria-hidden /> Pedir descuento
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy !== null}
                          onClick={() => void run(line.id, () => removeLine(line.id))}
                          className="ml-auto inline-flex h-11 items-center rounded-lg px-3 text-[15px] font-medium text-destructive hover:bg-destructive/10"
                        >
                          Quitar
                        </button>
                      </>
                    ) : null}
                  </div>
                  <LineNote itemId={line.id} initial={line.note ?? ""} editable={editable} />
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <div className="space-y-1.5 border-t-2 border-border bg-secondary/30 px-5 py-4">
        {totals.discountUsd > 0 ? (
          <>
            <p className="flex justify-between text-[15px]"><span>Subtotal</span><span className="tabular-nums">{formatUsd(totals.subtotalUsd)}</span></p>
            <p className="flex justify-between text-[15px] text-success"><span>Descuento aprobado ({pct(totals.discountPercent)})</span><span className="tabular-nums">− {formatUsd(totals.discountUsd)}</span></p>
          </>
        ) : null}
        <p className="flex items-baseline justify-between gap-3">
          <span className="text-lg font-semibold">Total</span>
          <span><span className="text-2xl font-bold tabular-nums">{formatUsd(totals.totalUsd)}</span> <span className="text-[15px] font-semibold text-muted-foreground">+ IVA</span></span>
        </p>
        {editable && lines.length ? (
          <div className="pt-2">
            {quotePending ? (
              <p className="rounded-md bg-warning/10 px-3 py-2 text-[15px] font-medium text-warning">Descuento para toda la cotización pedido · esperando aprobación. La podés mandar así o esperar.</p>
            ) : (
              <button
                type="button"
                onClick={() => setAsking({ itemId: null, label: "toda la cotización" })}
                className="inline-flex h-11 items-center gap-1.5 rounded-lg border border-border bg-card px-4 text-[15px] font-semibold hover:bg-secondary"
              >
                <BadgePercent className="h-4 w-4" aria-hidden /> Pedir descuento para toda la cotización
              </button>
            )}
          </div>
        ) : null}
      </div>

      {requests.length ? (
        <div className="border-t border-border px-5 py-4">
          <h3 className="text-[15px] font-semibold">Pedidos de descuento</h3>
          <ul className="mt-2 space-y-2">
            {requests.map((r) => (
              <li key={r.id} className="rounded-lg border border-border px-3 py-2 text-[15px]">
                <p>
                  <strong>{r.target}</strong> · «{r.comment}» <span className="text-muted-foreground">(lo pidió {r.by})</span>
                </p>
                <p
                  className={cn(
                    "mt-0.5 text-sm font-medium",
                    r.status === "PENDING" ? "text-warning" : r.status === "APPROVED" ? "text-success" : "text-destructive"
                  )}
                >
                  {r.status === "PENDING"
                    ? "Esperando aprobación de un administrador"
                    : r.status === "APPROVED"
                      ? `Aprobado: ${pct(r.percent ?? 0)} por ${r.decidedBy}${r.note ? ` · «${r.note}»` : ""}`
                      : `Rechazado por ${r.decidedBy ?? "—"}${r.note ? ` · «${r.note}»` : ""}`}
                </p>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <DiscountRequestDialog quoteId={quoteId} target={asking} onClose={() => setAsking(null)} onDone={() => router.refresh()} />
    </section>
  );
}

function QuantityInput({ value, disabled, onCommit, label }: { value: number; disabled: boolean; onCommit: (q: number) => void; label: string }) {
  const [text, setText] = React.useState(String(value));
  React.useEffect(() => setText(String(value)), [value]);
  const commit = () => {
    const n = Math.trunc(Number(text));
    if (!Number.isFinite(n) || n < 1) {
      setText(String(value));
      return;
    }
    if (n !== value) onCommit(Math.min(9999, n));
  };
  return (
    <input
      aria-label={`Cantidad de ${label}`}
      inputMode="numeric"
      value={text}
      disabled={disabled}
      onChange={(e) => setText(e.target.value.replace(/\D/g, ""))}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
      }}
      className="h-11 w-14 border-x border-border bg-card text-center text-[17px] font-bold tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
    />
  );
}

function LineNote({ itemId, initial, editable }: { itemId: string; initial: string; editable: boolean }) {
  const [open, setOpen] = React.useState(Boolean(initial));
  const [text, setText] = React.useState(initial);
  const [state, setState] = React.useState<"idle" | "saving" | "saved">("idle");
  if (!editable) return initial ? <p className="text-[15px] italic text-foreground/75">Nota: {initial}</p> : null;
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="text-[15px] font-medium text-primary hover:underline">
        + Nota para esta línea
      </button>
    );
  return (
    <label className="block">
      <span className="text-sm text-muted-foreground">Nota para el cliente (sale en el PDF){state === "saving" ? " · guardando…" : state === "saved" ? " · guardada" : ""}</span>
      <textarea
        value={text}
        rows={2}
        maxLength={500}
        onChange={(e) => {
          setText(e.target.value);
          setState("idle");
        }}
        onBlur={async () => {
          if (text === initial) return;
          setState("saving");
          const res = await saveLineNote(itemId, text).catch(() => ({ ok: false as const, error: "No se pudo guardar la nota." }));
          if (!res.ok) {
            showToast({ type: "error", title: res.error });
            setState("idle");
          } else setState("saved");
        }}
        className="mt-1 w-full rounded-md border border-input bg-card px-3 py-2 text-[15px] shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
        placeholder="Ej. incluye soporte de pared"
      />
    </label>
  );
}

function DiscountRequestDialog({
  quoteId,
  target,
  onClose,
  onDone,
}: {
  quoteId: string;
  target: { itemId: string | null; label: string } | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [comment, setComment] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (target) {
      setComment("");
      setError(null);
    }
  }, [target]);
  if (!target) return null;
  return (
    <Modal
      open
      onClose={onClose}
      title="Pedir descuento"
      description={<span className="text-[15px]">Para {target.itemId ? <strong>{target.label}</strong> : "toda la cotización"}. Lo aprueba un administrador; te avisamos acá.</span>}
      footer={
        <>
          <button type="button" onClick={onClose} className="h-11 rounded-lg px-4 text-[15px] font-medium text-muted-foreground hover:bg-secondary">
            Cancelar
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={async () => {
              setSaving(true);
              setError(null);
              const res = await askForDiscount({ quoteId, itemId: target.itemId, comment }).catch(() => ({ ok: false as const, error: "No se pudo mandar el pedido." }));
              setSaving(false);
              if (!res.ok) {
                setError(res.error);
                return;
              }
              showToast({ type: "success", title: "Pedido enviado a los administradores", description: "Mientras tanto la podés mandar sin el descuento o esperar." });
              onClose();
              onDone();
            }}
            className="inline-flex h-11 items-center gap-2 rounded-lg bg-success px-5 text-[15px] font-semibold text-success-foreground hover:bg-success/90 disabled:opacity-60"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Mandar pedido
          </button>
        </>
      }
    >
      <label className="block space-y-1.5">
        <span className="text-[15px] font-semibold">¿Por qué?</span>
        <textarea
          autoFocus
          rows={4}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          maxLength={1000}
          placeholder="Ej. compra 10 unidades y la competencia le pasó un 8 % menos"
          className="w-full rounded-md border border-input bg-card px-3 py-2 text-base shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
        />
      </label>
      {error ? <p className="mt-2 rounded-md bg-destructive/10 px-3 py-2 text-[15px] text-destructive">{error}</p> : null}
    </Modal>
  );
}
