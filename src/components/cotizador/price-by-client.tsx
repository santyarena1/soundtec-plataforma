"use client";

import * as React from "react";
import { ChevronDown, EyeOff, Loader2, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn, formatUsd } from "@/lib/utils";
import { pricesByClient, quoteForClient, type ClientPriceRow } from "@/server/actions/cotizador";
import { showToast } from "@/components/portal/portal-toaster";
import { useQuoter } from "./quoter-context";

/**
 * Ficha del producto (equipo): «Precio por cliente». Cerrada al entrar; al
 * abrirla pide los precios (aparte, para no hacer más lenta la ficha). Los
 * clientes del vendedor primero y un buscador para el resto.
 */
export function PriceByClientBox({ productId }: { productId: string }) {
  const quoter = useQuoter();
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [rows, setRows] = React.useState<ClientPriceRow[] | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [quoting, setQuoting] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    const t = window.setTimeout(async () => {
      const res = await pricesByClient(productId, query).catch(() => ({ ok: false as const, error: "No se pudieron cargar los precios. Revisá la conexión." }));
      if (cancelled) return;
      setLoading(false);
      if (!res.ok) setError(res.error);
      else {
        setError(null);
        setRows(res.rows);
      }
    }, query ? 300 : 0);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [open, query, productId]);

  async function cotizar(row: ClientPriceRow) {
    setQuoting(row.clientId);
    try {
      const res = await quoteForClient(row.clientId, productId);
      if (!res.ok) {
        showToast({ type: "error", title: res.error });
        return;
      }
      quoter?.replace(res.snapshot, { refresh: true });
      showToast({ type: "success", title: `Agregado: ${res.name}`, description: `Cotización para ${row.name}.` });
    } finally {
      setQuoting(null);
    }
  }

  return (
    <div className="rounded-lg border border-border bg-card">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-[15px] font-semibold text-foreground hover:bg-secondary/60"
      >
        <span>Precio por cliente</span>
        <ChevronDown className={cn("h-5 w-5 text-muted-foreground transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open ? (
        <div className="space-y-3 border-t border-border px-4 py-3">
          <label className="relative block">
            <span className="sr-only">Buscar cliente</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar otro cliente por nombre o CUIT" className="h-11 pl-9 text-base md:text-[15px]" />
          </label>
          {error ? <p className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p> : null}
          {loading && !rows ? (
            <p className="flex items-center gap-2 py-3 text-[15px] text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Calculando precios…
            </p>
          ) : rows && rows.length === 0 ? (
            <p className="py-2 text-[15px] text-muted-foreground">{query ? "No encontramos clientes con eso." : "No tenés clientes a tu cargo. Buscá uno arriba."}</p>
          ) : (
            <ul className={cn("divide-y divide-border", loading && "opacity-60")} aria-busy={loading}>
              {(rows ?? []).map((row) => (
                <li key={row.clientId} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[15px] font-semibold">{row.name}</p>
                    <p className="text-[13px] text-muted-foreground">
                      {row.conditions}
                      {!row.mine && row.ownerName ? ` · cliente de ${row.ownerName}` : ""}
                    </p>
                    {row.hiddenForClient ? (
                      <p className="mt-0.5 inline-flex items-center gap-1 text-[13px] font-medium text-destructive">
                        <EyeOff className="h-3.5 w-3.5" aria-hidden /> No ve este producto
                      </p>
                    ) : row.priceHiddenForClient ? (
                      <p className="mt-0.5 text-[13px] font-medium text-warning">Lo ve sin precio en el portal</p>
                    ) : null}
                  </div>
                  <div className="text-right">
                    <p className="text-[16px] font-bold tabular-nums">{row.finalPriceUsd > 0 ? formatUsd(row.finalPriceUsd) : "Sin precio"}</p>
                    <p className="text-[12px] text-muted-foreground">+ IVA</p>
                  </div>
                  {quoter ? (
                    <button
                      type="button"
                      disabled={row.hiddenForClient || row.finalPriceUsd <= 0 || quoting !== null}
                      onClick={() => void cotizar(row)}
                      className="inline-flex h-11 items-center gap-1.5 rounded-lg bg-accent px-4 text-[15px] font-semibold text-accent-foreground hover:bg-accent/90 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {quoting === row.clientId ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                      Cotizar
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}
