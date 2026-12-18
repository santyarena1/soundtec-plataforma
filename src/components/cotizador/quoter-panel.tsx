"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronUp, Download, FileText, ImageOff, Loader2, Minus, Plus, X } from "lucide-react";
import { optimizedImage } from "@/lib/image-url";
import { cn, formatUsd } from "@/lib/utils";
import { quoterPanelHiddenOn } from "@/lib/cotizador/core";
import { useQuoter } from "./quoter-context";
import { QuoterSentBody, QuoterSentPill } from "./quoter-sent";

const PANEL_CLASS = cn(
  "fixed z-50 flex flex-col overflow-hidden border-border bg-card",
  // Celular/tablet: hoja desde abajo.
  "inset-x-0 bottom-0 max-h-[88dvh] rounded-t-2xl border shadow-2xl",
  // Compu: lateral derecho de 400 px debajo del encabezado, encima del catálogo.
  "lg:inset-x-auto lg:bottom-0 lg:right-0 lg:top-16 lg:z-40 lg:max-h-none lg:w-[25rem] lg:rounded-none lg:border-0 lg:border-l lg:shadow-[-12px_0_32px_-12px_rgba(15,23,42,0.25)]"
);

/**
 * Panel del Cotizador.
 *
 * - Achicado: una pestaña grande abajo a la derecha «Cotización · 3 productos · USD … + IVA».
 * - Abierto en la compu: panel lateral derecho de 400 px, debajo del encabezado, que se
 *   superpone al catálogo con sombra (el catálogo NO se reacomoda y sigue scrolleando
 *   por debajo); el panel tiene su propio scroll y un «Cerrar» claro.
 * - Abierto en celular/tablet: hoja desde abajo con fondo oscuro.
 *
 * Agregar productos no lo abre ni lo cierra: queda como estaba (avisa con un toast).
 */
function useIsPhone(): boolean {
  const [phone, setPhone] = React.useState(false);
  React.useEffect(() => {
    const mq = window.matchMedia("(max-width: 1023px)");
    const update = () => setPhone(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return phone;
}

function productsWord(count: number): string {
  if (count === 0) return "sin productos";
  return `${count} ${count === 1 ? "producto" : "productos"}`;
}

export function QuoterPanel() {
  const quoter = useQuoter();
  const pathname = usePathname();
  const phone = useIsPhone();
  // En el celular y la tablet el panel ocupa la pantalla: arranca achicado y se abre cuando el vendedor quiere.
  const [phoneOpen, setPhoneOpen] = React.useState(false);
  const hidden = !quoter || !quoter.snapshot.on || quoterPanelHiddenOn(pathname);
  const collapsed = hidden ? true : phone ? !phoneOpen : quoter.snapshot.collapsed;
  const setCollapsed = React.useCallback(
    (value: boolean) => (phone ? setPhoneOpen(!value) : quoter?.setCollapsed(value)),
    [phone, quoter]
  );

  // Escape cierra el panel abierto.
  React.useEffect(() => {
    if (collapsed) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setCollapsed(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [collapsed, setCollapsed]);

  // En «Mis cotizaciones» y en la cotización completa el panel sobra (ver quoterPanelHiddenOn).
  if (hidden || !quoter) return null;
  const { snapshot, busy } = quoter;
  const quote = snapshot.quote;
  const count = quote?.lines.length ?? 0;
  const total = quote?.totals.totalUsd ?? 0;
  // Recién mandada: sale del panel y se elige cómo seguir.
  const sent = quote ? null : snapshot.sent;

  if (collapsed && sent) return <QuoterSentPill sent={sent} onOpen={() => setCollapsed(false)} />;

  if (sent) {
    return (
      <>
        {phone ? <div aria-hidden onClick={() => setCollapsed(true)} className="fixed inset-0 z-50 bg-black/40" /> : null}
        <section aria-label="Cotización enviada" data-testid="quoter-panel" className={PANEL_CLASS}>
          <QuoterSentBody sent={sent} onClose={() => setCollapsed(true)} />
        </section>
      </>
    );
  }

  if (collapsed) {
    return (
      <>
        {/* Lugar al pie para que la pestaña no tape lo último de la página. */}
        <div aria-hidden className="h-20" />
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          className="fixed inset-x-3 bottom-[max(4.75rem,calc(env(safe-area-inset-bottom)+4.25rem))] z-40 flex min-h-14 items-center justify-between gap-3 rounded-xl bg-primary px-4 py-2.5 text-left text-primary-foreground shadow-elevated ring-1 ring-black/10 transition-colors hover:bg-primary/95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent md:bottom-6 lg:inset-x-auto lg:right-6"
          data-testid="quoter-pill"
          aria-label={`Abrir la cotización: ${productsWord(count)}, ${formatUsd(total)} más IVA`}
        >
          <span className="flex min-w-0 items-center gap-2.5">
            <FileText className="h-5 w-5 shrink-0 opacity-90" aria-hidden />
            {/* Celular: dos renglones (el total siempre entero). Compu: un renglón. */}
            <span className="flex min-w-0 flex-col text-[15px] leading-tight sm:flex-row sm:items-baseline sm:gap-1.5">
              <span className="min-w-0 truncate">
                <span className="font-semibold">Cotización</span>
                <span className="text-primary-foreground/80"> · {productsWord(count)}</span>
                <span className="hidden text-primary-foreground/80 sm:inline"> ·</span>
              </span>
              <span className="shrink-0 whitespace-nowrap">
                <span className="font-semibold tabular-nums">{formatUsd(total)}</span>
                <span className="text-primary-foreground/80"> + IVA</span>
              </span>
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-1 rounded-md bg-white/15 px-2.5 py-1.5 text-sm font-medium">
            Abrir <ChevronUp className="h-4 w-4" aria-hidden />
          </span>
        </button>
      </>
    );
  }

  return (
    <>
      {phone ? <div aria-hidden onClick={() => setCollapsed(true)} className="fixed inset-0 z-50 bg-black/40" /> : null}
      <section
        aria-label="Cotización en armado"
        data-testid="quoter-panel"
        className={PANEL_CLASS}
      >
        <header className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
          <div className="min-w-0">
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Cotización</p>
            <p className="mt-0.5 truncate text-lg font-semibold leading-tight text-primary">{quote ? quote.number : "Nueva"}</p>
            <p className="mt-0.5 text-sm text-muted-foreground">{count === 0 ? "Todavía sin productos" : productsWord(count)} · se guarda sola</p>
          </div>
          <button
            type="button"
            onClick={() => setCollapsed(true)}
            className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-md border border-border bg-card px-3 text-sm font-medium text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
          >
            <X className="h-4 w-4" aria-hidden /> Cerrar
          </button>
        </header>

        <div className="flex items-center justify-between gap-3 border-b border-border bg-secondary/40 px-5 py-2.5 text-sm">
          <p className="min-w-0 truncate">
            <span className="text-muted-foreground">Cliente: </span>
            <strong className="font-semibold text-foreground">{quote?.client?.name ?? "sin elegir"}</strong>
          </p>
          <button type="button" onClick={quoter.openPicker} className="shrink-0 text-sm font-semibold text-accent hover:underline">
            {quote?.client ? "Cambiar" : "Elegir cliente"}
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {count === 0 ? (
            <p className="px-5 py-8 text-center text-[15px] leading-relaxed text-muted-foreground">
              Tocá <strong className="text-foreground">«Agregar a la cotización»</strong> en cada producto del catálogo y va apareciendo acá.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {quote!.lines.map((line) => (
                <li key={line.id} className="flex gap-3 px-5 py-3.5">
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-white p-1">
                    {line.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={optimizedImage(line.imageUrl, 256) ?? line.imageUrl} alt="" className="h-full w-full object-contain" loading="lazy" />
                    ) : (
                      <ImageOff className="h-5 w-5 text-muted-foreground/50" aria-hidden />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 text-[15px] font-semibold leading-snug" title={line.name}>
                      {line.name}
                    </p>
                    <p className="mt-0.5 text-[13px] text-muted-foreground">{[line.code, `${formatUsd(line.unitFinalUsd)} c/u`].filter(Boolean).join(" · ")}</p>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <div className="flex items-center rounded-md border border-border">
                        <button
                          type="button"
                          aria-label={`Una unidad menos de ${line.name}`}
                          disabled={busy || line.quantity <= 1}
                          onClick={() => void quoter.setQuantity(line.id, line.quantity - 1)}
                          className="flex h-10 w-10 items-center justify-center text-foreground hover:bg-secondary disabled:opacity-40"
                        >
                          <Minus className="h-4 w-4" />
                        </button>
                        <span className="w-9 text-center text-base font-semibold tabular-nums" aria-label="Cantidad">
                          {line.quantity}
                        </span>
                        <button
                          type="button"
                          aria-label={`Una unidad más de ${line.name}`}
                          disabled={busy}
                          onClick={() => void quoter.setQuantity(line.id, line.quantity + 1)}
                          className="flex h-10 w-10 items-center justify-center text-foreground hover:bg-secondary disabled:opacity-40"
                        >
                          <Plus className="h-4 w-4" />
                        </button>
                      </div>
                      <div className="text-right">
                        <p className="text-[15px] font-semibold tabular-nums">{formatUsd(line.subtotalUsd)}</p>
                        <button type="button" disabled={busy} onClick={() => void quoter.remove(line.id)} className="text-[13px] font-medium text-muted-foreground hover:text-destructive hover:underline disabled:opacity-50">
                          Quitar
                        </button>
                      </div>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <footer className="space-y-2.5 border-t border-border bg-card px-5 py-4" style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}>
          {quote?.sentBefore ? <p className="rounded-md bg-warning/10 px-3 py-2 text-sm font-medium text-warning">{quote.number} ya se mandó: si la cambiás, volvé a enviarla.</p> : null}
          {quote?.pendingDiscounts ? <p className="rounded-md bg-warning/10 px-3 py-2 text-sm font-medium text-warning">Descuento pedido · esperando aprobación</p> : null}
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-[15px] text-muted-foreground">Total</span>
            <span className="text-right">
              <span className="text-2xl font-semibold tabular-nums leading-none text-foreground">{formatUsd(total)}</span>
              <span className="ml-1.5 text-sm font-medium text-muted-foreground">+ IVA</span>
            </span>
          </div>
          {quote ? (
            <Link
              href={`/portal/cotizaciones/${quote.id}`}
              aria-disabled={count === 0}
              className={cn(
                "flex h-11 w-full items-center justify-center gap-2 rounded-md bg-accent text-[15px] font-semibold text-accent-foreground shadow-sm hover:bg-accent/90",
                count === 0 && "pointer-events-none opacity-50"
              )}
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
              Ver cotización completa y enviar
            </Link>
          ) : null}
          <div className="grid grid-cols-2 gap-2">
            {quote && count > 0 ? (
              <a href={`/api/cotizador/${quote.id}/pdf`} className="flex h-10 items-center justify-center gap-1.5 rounded-md border border-border bg-card text-sm font-medium hover:bg-secondary">
                <Download className="h-4 w-4" aria-hidden /> Descargar PDF
              </a>
            ) : (
              <span className="flex h-10 items-center justify-center rounded-md border border-dashed border-border text-sm text-muted-foreground">Descargar PDF</span>
            )}
            <Link href="/portal/cotizaciones" className="flex h-10 items-center justify-center rounded-md border border-border bg-card text-sm font-medium hover:bg-secondary">
              Mis cotizaciones
            </Link>
          </div>
          {count > 0 ? (
            <button type="button" disabled={busy} onClick={() => void quoter.newQuote()} className="w-full pt-0.5 text-center text-sm font-medium text-primary hover:underline disabled:opacity-50">
              Empezar otra cotización (esta queda guardada)
            </button>
          ) : null}
        </footer>
      </section>
    </>
  );
}
