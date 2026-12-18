"use client";

import Link from "next/link";
import { FileText, Loader2, Power, UserRound } from "lucide-react";
import { useQuoter } from "./quoter-context";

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
        className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md bg-success px-2.5 text-sm font-semibold text-success-foreground shadow-sm transition-colors hover:bg-success/90 disabled:opacity-70 sm:px-3"
        title="El Cotizador está prendido. Tocá para apagarlo (la cotización queda guardada)."
      >
        <FileText className="h-4 w-4" aria-hidden />
        <span className="hidden sm:inline">Cotizador prendido</span>
        <span className="sm:hidden">Cotizador</span>
        <span className="ml-1 hidden rounded bg-white/20 px-1.5 py-0.5 text-xs font-medium lg:inline">Apagar</span>
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={() => void quoter.turnOn()}
      disabled={busy}
      className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border-2 border-success/70 bg-card px-2.5 text-sm font-semibold text-success transition-colors hover:bg-success/10 disabled:opacity-70 sm:px-3"
      title="Armá una cotización con los precios de un cliente"
    >
      {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <FileText className="h-4 w-4" aria-hidden />}
      Cotizador
    </button>
  );
}

/** Franja fija debajo del encabezado: para quién son los precios. */
export function QuoterStrip() {
  const quoter = useQuoter();
  if (!quoter || !quoter.snapshot.on) return null;
  const quote = quoter.snapshot.quote;
  const client = quote?.client ?? null;
  return (
    <div className="sticky top-14 z-20 border-b border-success/30 bg-card shadow-sm sm:top-16" data-testid="quoter-strip">
      <div className="bg-success/[0.07]">
      <div className="container-page 2xl:max-w-[96rem] flex flex-col gap-2 py-2 sm:flex-row sm:items-center sm:gap-4 sm:py-2.5">
        <div className="min-w-0 flex-1 text-[15px] leading-snug">
          <p className="truncate sm:whitespace-normal">
            <span className="font-semibold text-success">Cotizador{quote ? ` · ${quote.number}` : ""}</span>
            <span className="text-muted-foreground"> · Precios para: </span>
            <strong className="font-semibold text-foreground">{client ? client.name : "nadie todavía"}</strong>
          </p>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px] text-foreground/80 sm:text-[15px]">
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
            className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-md border border-success/40 bg-card px-3.5 text-sm font-semibold text-success hover:bg-success/10 sm:flex-none"
          >
            <UserRound className="h-4 w-4" aria-hidden />
            {client ? "Cambiar cliente" : "Elegir cliente"}
          </button>
          <Link href="/portal/cotizaciones" className="hidden h-10 items-center rounded-md px-3 text-sm font-medium text-foreground hover:bg-secondary md:inline-flex">
            Mis cotizaciones
          </Link>
          <button
            type="button"
            onClick={() => void quoter.turnOff()}
            disabled={quoter.busy}
            className="inline-flex h-10 items-center gap-1.5 rounded-md px-3 text-sm font-medium text-muted-foreground hover:bg-secondary hover:text-foreground"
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
