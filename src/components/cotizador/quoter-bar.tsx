"use client";

import Link from "next/link";
import { FileText, Loader2, Power, UserRound } from "lucide-react";
import { useQuoter } from "./quoter-context";

/** Mismo alto y letra que «Modo admin» (ButtonLink sm): el encabezado no se desarma. */
const HEADER_BTN =
  "inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:opacity-60 sm:px-3";

/** Botón del encabezado del portal (solo equipo con el Cotizador). */
export function QuoterHeaderButton() {
  const quoter = useQuoter();
  if (!quoter) return null;
  const { snapshot, busy } = quoter;
  if (snapshot.on) {
    return (
      <button
        type="button"
        onClick={() => void quoter.turnOff()}
        disabled={busy}
        className={`${HEADER_BTN} bg-primary text-primary-foreground hover:bg-primary/90`}
        title="El Cotizador está prendido. Tocá para apagarlo (la cotización queda guardada)."
        aria-label="Cotizador prendido: apagar"
      >
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <FileText className="h-3.5 w-3.5" aria-hidden />}
        Cotizador
        <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-primary-foreground/90" />
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={() => void quoter.turnOn()}
      disabled={busy}
      className={`${HEADER_BTN} border border-border bg-card text-foreground hover:bg-secondary`}
      title="Armá una cotización con los precios de un cliente"
    >
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <FileText className="h-3.5 w-3.5" aria-hidden />}
      Cotizador
    </button>
  );
}

/** Franja fija debajo del encabezado: para quién son los precios. */
export function QuoterStrip() {
  const quoter = useQuoter();
  if (!quoter || !quoter.snapshot.on) return null;
  const quote = quoter.snapshot.quote;
  // Recién mandada una: los precios siguen siendo de ese cliente hasta que se elija otro.
  const client = quote?.client ?? quoter.snapshot.sent?.client ?? null;
  return (
    <div className="sticky top-14 z-20 border-b border-border bg-card shadow-sm sm:top-16" data-testid="quoter-strip">
      <div className="bg-secondary/40">
      <div className="container-page 2xl:max-w-[96rem] flex flex-col gap-2 py-2 sm:flex-row sm:items-center sm:gap-4 sm:py-2.5">
        <div className="min-w-0 flex-1 text-sm leading-snug sm:text-[15px]">
          <p className="truncate sm:whitespace-normal">
            <span className="font-semibold text-primary">Cotizador{quote ? ` · ${quote.number}` : ""}</span>
            <span className="text-muted-foreground"> · Precios para: </span>
            <strong className="font-semibold text-foreground">{client ? client.name : "nadie todavía"}</strong>
          </p>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground sm:text-sm">
            <span>{client ? (client.portalClientId ? client.conditions : "Sin cuenta en el portal: precio de lista") : "Precio de lista"}</span>
            {client?.otherSeller && client.ownerName ? (
              <span className="rounded-full bg-warning/10 px-2 py-0.5 text-xs font-medium text-warning">Cliente de {client.ownerName}</span>
            ) : null}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={quoter.openPicker}
            className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-md border border-border bg-card px-3 text-sm font-medium text-foreground hover:bg-secondary sm:flex-none"
          >
            <UserRound className="h-4 w-4" aria-hidden />
            {client ? "Cambiar cliente" : "Elegir cliente"}
          </button>
          <Link href="/portal/cotizaciones" className="hidden h-9 items-center rounded-md px-3 text-sm font-medium text-foreground hover:bg-secondary md:inline-flex">
            Mis cotizaciones
          </Link>
          <button
            type="button"
            onClick={() => void quoter.turnOff()}
            disabled={quoter.busy}
            className="inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-sm font-medium text-muted-foreground hover:bg-secondary hover:text-foreground"
          >
            <Power className="h-4 w-4" aria-hidden />
            <span className="sm:hidden">Cerrar</span>
            <span className="hidden sm:inline">Cerrar Cotizador</span>
          </button>
        </div>
      </div>
      </div>
    </div>
  );
}
