"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { cn, formatDate, formatUsd } from "@/lib/utils";
import { approvedPercentFrom, round2 } from "@/lib/cotizador/core";
import { resolveDiscount } from "@/server/actions/cotizador";

export interface DiscountRequestView {
  id: string;
  createdAt: string;
  comment: string;
  quoteId: string;
  quoteNumber: string;
  clientName: string;
  sellerName: string;
  target: { kind: "line"; name: string; code: string | null; quantity: number; listPriceUsd: number; unitPriceUsd: number } | { kind: "quote"; lines: number };
  basePriceUsd: number;
  totalUsd: number;
}

/** Un pedido de descuento: qué pide, sobre qué precio, y aprobar (con % o precio) o rechazar. */
export function DiscountDecision({ request, highlighted }: { request: DiscountRequestView; highlighted: boolean }) {
  const router = useRouter();
  const [mode, setMode] = React.useState<"percent" | "price">("percent");
  const [value, setValue] = React.useState("");
  const [note, setNote] = React.useState("");
  const [busy, setBusy] = React.useState<null | "approve" | "reject">(null);
  const ref = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (highlighted) ref.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [highlighted]);

  const num = Number(value.replace(",", "."));
  const percent = value ? approvedPercentFrom(mode === "percent" ? { mode, percent: num } : { mode, price: num, basePrice: request.basePriceUsd }) : null;
  const preview = percent != null ? round2(request.basePriceUsd * (1 - percent / 100)) : null;
  const isLine = request.target.kind === "line";

  async function decide(decision: "approve" | "reject") {
    setBusy(decision);
    try {
      const res =
        decision === "reject"
          ? await resolveDiscount({ requestId: request.id, decision: "reject", note: note || null })
          : mode === "percent"
            ? await resolveDiscount({ requestId: request.id, decision: "approve", mode: "percent", percent: num, note: note || null })
            : await resolveDiscount({ requestId: request.id, decision: "approve", mode: "price", price: num, note: note || null });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(decision === "approve" ? "Descuento aprobado y aplicado" : "Pedido rechazado");
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  return (
    <div ref={ref} className={cn("rounded-xl border bg-card p-5 shadow-sm", highlighted ? "border-warning ring-2 ring-warning/30" : "border-border")} data-testid="discount-request">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">
            <Link href={`/portal/cotizaciones/${request.quoteId}`} className="font-semibold text-primary hover:underline">
              {request.quoteNumber}
            </Link>{" "}
            · {request.clientName} · lo pide <strong className="text-foreground">{request.sellerName}</strong> · {formatDate(request.createdAt)}
          </p>
          <p className="mt-1 text-base font-semibold">
            {isLine && request.target.kind === "line" ? `${request.target.name}${request.target.code ? ` (${request.target.code})` : ""} · ${request.target.quantity} u.` : `Toda la cotización (${request.target.kind === "quote" ? request.target.lines : 0} productos)`}
          </p>
          <p className="mt-1 rounded-md bg-secondary/60 px-3 py-2 text-[15px]">«{request.comment}»</p>
        </div>
        <div className="text-right text-sm">
          <p className="text-muted-foreground">{isLine ? "Precio unitario hoy" : "Subtotal hoy"}</p>
          <p className="text-xl font-bold tabular-nums">{formatUsd(request.basePriceUsd)}</p>
          {isLine && request.target.kind === "line" && request.target.listPriceUsd > request.target.unitPriceUsd ? (
            <p className="text-xs text-muted-foreground">Lista {formatUsd(request.target.listPriceUsd)}</p>
          ) : null}
          <p className="text-xs text-muted-foreground">Total cotización {formatUsd(request.totalUsd)} + IVA</p>
        </div>
      </div>

      <div className="mt-4 grid gap-3 border-t border-border pt-4 md:grid-cols-[auto_minmax(0,12rem)_minmax(0,1fr)] md:items-end">
        <fieldset className="flex gap-1 rounded-lg border border-border p-1">
          <legend className="sr-only">Cómo fijar el descuento</legend>
          {(["percent", "price"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                setMode(m);
                setValue("");
              }}
              className={cn("h-9 rounded-md px-3 text-sm font-medium", mode === m ? "bg-primary text-primary-foreground" : "hover:bg-secondary")}
            >
              {m === "percent" ? "Porcentaje" : isLine ? "Precio unitario" : "Precio total"}
            </button>
          ))}
        </fieldset>
        <label className="block space-y-1">
          <span className="text-sm font-medium">{mode === "percent" ? "Descuento (%)" : "Precio final (USD, sin IVA)"}</span>
          <input
            inputMode="decimal"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className="h-10 w-full rounded-md border border-input bg-card px-3 text-base shadow-sm"
            placeholder={mode === "percent" ? "Ej. 5" : `Menos de ${request.basePriceUsd}`}
            aria-label={mode === "percent" ? "Porcentaje de descuento" : "Precio final"}
          />
        </label>
        <label className="block space-y-1">
          <span className="text-sm font-medium">Comentario para el vendedor (opcional)</span>
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} className="h-10 w-full rounded-md border border-input bg-card px-3 text-base shadow-sm" />
        </label>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={busy !== null || percent == null}
          onClick={() => void decide("approve")}
          className="inline-flex h-10 items-center gap-2 rounded-md bg-success px-4 text-sm font-semibold text-success-foreground hover:bg-success/90 disabled:opacity-50"
        >
          {busy === "approve" ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          Aprobar{percent != null ? ` ${Number(percent.toFixed(2)).toLocaleString("es-AR")} %` : ""}
        </button>
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => void decide("reject")}
          className="inline-flex h-10 items-center gap-2 rounded-md border border-destructive/40 px-4 text-sm font-semibold text-destructive hover:bg-destructive/5 disabled:opacity-50"
        >
          {busy === "reject" ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          Rechazar
        </button>
        {preview != null ? (
          <span className="text-sm text-muted-foreground">
            Queda en <strong className="text-foreground">{formatUsd(preview)}</strong> {isLine ? "c/u" : "de subtotal"}
          </span>
        ) : value ? (
          <span className="text-sm text-destructive">{mode === "percent" ? "Poné un número entre 0 y 100." : `Tiene que ser menos de ${formatUsd(request.basePriceUsd)}.`}</span>
        ) : null}
      </div>
    </div>
  );
}
