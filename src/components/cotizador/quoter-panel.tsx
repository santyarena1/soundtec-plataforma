"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown, ChevronUp, Download, FileText, ImageOff, Loader2, Minus, Plus } from "lucide-react";
import { optimizedImage } from "@/lib/image-url";
import { cn, formatUsd } from "@/lib/utils";
import { useQuoter } from "./quoter-context";

/**
 * Panel flotante del Cotizador: abajo a la derecha en la compu (440 px), a
 * pantalla completa desde abajo en el celular. Letra grande y botones de 44 px
 * para gente grande. Se guarda solo en cada cambio.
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

export function QuoterPanel() {
  const quoter = useQuoter();
  const pathname = usePathname();
  const phone = useIsPhone();
  // En el celular y la tablet el panel ocupa la pantalla: arranca achicado y se abre cuando el vendedor quiere.
  const [phoneOpen, setPhoneOpen] = React.useState(false);
  if (!quoter || !quoter.snapshot.on) return null;
  // En la cotización completa el panel sobra: ahí está todo.
  if (pathname.startsWith("/portal/cotizaciones/")) return null;
  const { snapshot, busy } = quoter;
  const quote = snapshot.quote;
  const count = quote?.lines.length ?? 0;
  const total = quote?.totals.totalUsd ?? 0;
  const collapsed = phone ? !phoneOpen : snapshot.collapsed;
  const setCollapsed = (value: boolean) => (phone ? setPhoneOpen(!value) : quoter.setCollapsed(value));

  if (collapsed) {
    return (
      <>
        <div aria-hidden className="h-20" />
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          className="fixed inset-x-3 bottom-[max(4.75rem,calc(env(safe-area-inset-bottom)+4.25rem))] z-40 flex min-h-14 items-center justify-between gap-3 rounded-2xl bg-success px-5 py-3 text-left text-success-foreground shadow-2xl ring-1 ring-black/10 md:bottom-6 lg:inset-x-auto lg:right-6 lg:w-[30rem]"
          data-testid="quoter-pill"
        >
          <span className="flex min-w-0 items-center gap-2 text-[16px] font-semibold">
            <FileText className="h-5 w-5 shrink-0" aria-hidden />
            <span className="truncate">
              <span className="hidden sm:inline">Cotización </span>({count}) · {formatUsd(total)} + IVA
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-1 rounded-lg bg-white/20 px-3 py-1.5 text-sm font-semibold">
            Abrir <ChevronUp className="h-4 w-4" aria-hidden />
          </span>
        </button>
      </>
    );
  }

  return (
    <>
      {/* En la compu el panel abierto no tapa el catálogo: el contenido le deja lugar a la derecha. */}
      {!phone ? (
        <style>{`@media (min-width:1024px){#portal-main{padding-right:30rem}#portal-main [data-catalog-grid]{grid-template-columns:repeat(2,minmax(0,1fr))}}@media (min-width:1700px){#portal-main [data-catalog-grid]{grid-template-columns:repeat(3,minmax(0,1fr))}}`}</style>
      ) : null}
      <div aria-hidden className="h-24" />
      {phone ? <div aria-hidden onClick={() => setCollapsed(true)} className="fixed inset-0 z-50 bg-black/40" /> : null}
      <section
        aria-label="Cotización en armado"
        data-testid="quoter-panel"
        className="fixed inset-x-0 bottom-0 z-50 flex max-h-[88dvh] flex-col overflow-hidden rounded-t-2xl border border-success/40 bg-card shadow-2xl lg:inset-x-auto lg:bottom-6 lg:right-6 lg:max-h-[calc(100dvh-9rem)] lg:w-[27.5rem] lg:rounded-2xl"
      >
        <header className="flex items-start justify-between gap-3 bg-success px-5 py-3.5 text-success-foreground">
          <div className="min-w-0">
            <p className="text-[20px] font-bold leading-tight sm:text-[22px]">{quote ? <>Cotización <span className="whitespace-nowrap">{quote.number}</span></> : "Cotización nueva"}</p>
            <p className="mt-0.5 text-[15px] text-success-foreground/90">
              {count === 0 ? "Todavía sin productos" : `${count} ${count === 1 ? "producto" : "productos"}`} · se guarda sola
            </p>
          </div>
          <button
            type="button"
            onClick={() => setCollapsed(true)}
            className="inline-flex h-11 shrink-0 items-center gap-1 rounded-lg bg-white/15 px-3.5 text-[15px] font-semibold hover:bg-white/25"
          >
            Achicar <ChevronDown className="h-4 w-4" aria-hidden />
          </button>
        </header>

        <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-3 text-[15px]">
          <p className="min-w-0 truncate">
            <span className="text-muted-foreground">Cliente: </span>
            <strong className="font-semibold">{quote?.client?.name ?? "sin elegir"}</strong>
          </p>
          <button type="button" onClick={quoter.openPicker} className="shrink-0 text-[15px] font-semibold text-success hover:underline">
            {quote?.client ? "Cambiar cliente" : "Elegir cliente"}
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {count === 0 ? (
            <p className="px-5 py-8 text-center text-[16px] leading-relaxed text-muted-foreground">
              Tocá <strong className="text-foreground">«+ Agregar a la cotización»</strong> en cada producto del catálogo y va apareciendo acá.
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
                    <p className="mt-0.5 text-[13px] text-muted-foreground">
                      {[line.code, `${formatUsd(line.unitFinalUsd)} c/u`].filter(Boolean).join(" · ")}
                    </p>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <div className="flex items-center rounded-lg border border-border">
                        <button
                          type="button"
                          aria-label={`Una unidad menos de ${line.name}`}
                          disabled={busy || line.quantity <= 1}
                          onClick={() => void quoter.setQuantity(line.id, line.quantity - 1)}
                          className="flex h-11 w-11 items-center justify-center text-foreground hover:bg-secondary disabled:opacity-40"
                        >
                          <Minus className="h-4 w-4" />
                        </button>
                        <span className="w-9 text-center text-[17px] font-bold tabular-nums" aria-label="Cantidad">
                          {line.quantity}
                        </span>
                        <button
                          type="button"
                          aria-label={`Una unidad más de ${line.name}`}
                          disabled={busy}
                          onClick={() => void quoter.setQuantity(line.id, line.quantity + 1)}
                          className="flex h-11 w-11 items-center justify-center text-foreground hover:bg-secondary disabled:opacity-40"
                        >
                          <Plus className="h-4 w-4" />
                        </button>
                      </div>
                      <div className="text-right">
                        <p className="text-[16px] font-bold tabular-nums">{formatUsd(line.subtotalUsd)}</p>
                        <button type="button" disabled={busy} onClick={() => void quoter.remove(line.id)} className="text-[14px] font-medium text-destructive hover:underline disabled:opacity-50">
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

        <footer className="space-y-2.5 border-t border-border px-5 py-4" style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}>
          {quote?.pendingDiscounts ? (
            <p className="rounded-md bg-warning/10 px-3 py-2 text-[14px] font-medium text-warning">Descuento pedido · esperando aprobación</p>
          ) : null}
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-[16px] text-muted-foreground">Total</span>
            <span className="text-right">
              <span className="text-[26px] font-bold tabular-nums leading-none">{formatUsd(total)}</span>
              <span className="ml-1.5 text-[16px] font-semibold text-muted-foreground">+ IVA</span>
            </span>
          </div>
          {quote ? (
            <Link
              href={`/portal/cotizaciones/${quote.id}`}
              aria-disabled={count === 0}
              className={cn(
                "flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-success text-[17px] font-semibold text-success-foreground shadow-sm hover:bg-success/90",
                count === 0 && "pointer-events-none opacity-50"
              )}
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
              Ver cotización completa y enviar
            </Link>
          ) : null}
          <div className="grid grid-cols-2 gap-2">
            {quote && count > 0 ? (
              <a
                href={`/api/cotizador/${quote.id}/pdf`}
                className="flex h-11 items-center justify-center gap-1.5 rounded-lg border border-border bg-card text-[15px] font-semibold hover:bg-secondary"
              >
                <Download className="h-4 w-4" aria-hidden /> Descargar PDF
              </a>
            ) : (
              <span className="flex h-11 items-center justify-center rounded-lg border border-dashed border-border text-[15px] text-muted-foreground">Descargar PDF</span>
            )}
            <Link href="/portal/cotizaciones" className="flex h-11 items-center justify-center rounded-lg border border-border bg-card text-[15px] font-semibold hover:bg-secondary">
              Mis cotizaciones
            </Link>
          </div>
          {count > 0 ? (
            <button type="button" disabled={busy} onClick={() => void quoter.newQuote()} className="w-full pt-1 text-center text-[15px] font-medium text-primary hover:underline disabled:opacity-50">
              Empezar otra cotización (esta queda guardada)
            </button>
          ) : null}
        </footer>
      </section>
    </>
  );
}
