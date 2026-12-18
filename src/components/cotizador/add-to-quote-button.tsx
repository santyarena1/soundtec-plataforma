"use client";

import * as React from "react";
import { Check, EyeOff, Loader2, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { useQuoter } from "./quoter-context";

export interface QuoterProductFlags {
  /** «Con 10 % de Hotel Alvear» / «Precio de lista». */
  label: string;
  /** Línea sobria de la tarjeta: «Precio de QA Hotel · 10 % en Crestron». */
  cardLabel: string;
  hiddenForClient: boolean;
  priceHiddenForClient: boolean;
  noPrice: boolean;
}

/**
 * Botón ancho «+ Agregar a la cotización» (o «✓ En la cotización (N) · sumar»).
 * Solo aparece con el Cotizador prendido. Si el cliente no ve el producto, lo
 * dice y no deja agregarlo.
 */
export function AddToQuoteButton({ productId, flags, size = "card", className }: { productId: string; flags?: QuoterProductFlags | null; size?: "card" | "detail"; className?: string }) {
  const quoter = useQuoter();
  const [pending, setPending] = React.useState(false);
  if (!quoter || !quoter.snapshot.on) return null;
  const qty = quoter.quantityOf(productId);
  const clientName = quoter.snapshot.quote?.client?.name ?? "Este cliente";
  const height = size === "detail" ? "min-h-12 text-[17px]" : "min-h-11 text-[15px]";

  if (flags?.hiddenForClient) {
    return (
      <p className={cn("flex items-center justify-center gap-1.5 rounded-lg border border-dashed border-destructive/40 bg-destructive/5 px-3 py-2 text-center text-sm font-medium text-destructive", className)}>
        <EyeOff className="h-4 w-4 shrink-0" aria-hidden /> {clientName} no ve este producto
      </p>
    );
  }
  if (flags?.noPrice) {
    return <p className={cn("rounded-lg border border-dashed border-border px-3 py-2 text-center text-sm text-muted-foreground", className)}>Sin precio: no se puede cotizar</p>;
  }

  return (
    <div className={cn("space-y-1", className)}>
      {flags?.priceHiddenForClient ? <p className="text-center text-xs font-medium text-warning">Ojo: {clientName} lo ve «sin precio» en el portal</p> : null}
      <button
        type="button"
        disabled={pending}
        data-testid="add-to-quote"
        onClick={async () => {
          setPending(true);
          await quoter.add(productId);
          setPending(false);
        }}
        className={cn(
          "flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2 font-semibold leading-tight transition-colors disabled:opacity-70",
          height,
          qty > 0 ? "border border-primary/30 bg-card text-primary hover:bg-primary/5" : "bg-accent text-accent-foreground shadow-sm hover:bg-accent/90"
        )}
      >
        {pending ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden /> : qty > 0 ? <Check className="h-4 w-4 shrink-0" aria-hidden /> : <Plus className="h-4 w-4 shrink-0" aria-hidden />}
        {qty > 0 ? `En la cotización (${qty}) · sumar` : "Agregar a la cotización"}
      </button>
    </div>
  );
}

/** Debajo del precio con el Cotizador prendido: de dónde sale el precio. */
export function QuoterPriceLabel({ label, withIva = false, className }: { label?: string | null; withIva?: boolean; className?: string }) {
  const quoter = useQuoter();
  if (!quoter || !quoter.snapshot.on || !label) return null;
  const text = withIva ? `${label} · + IVA` : label;
  return (
    <p className={cn("line-clamp-2 text-xs leading-snug text-muted-foreground", className)} title={text} data-testid="quoter-price-label">
      {text}
    </p>
  );
}
