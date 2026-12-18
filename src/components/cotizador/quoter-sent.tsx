"use client";

import Link from "next/link";
import { CheckCircle2, ChevronUp, FilePlus2, Loader2, PencilLine, UserRoundPlus, X } from "lucide-react";
import type { SentNotice } from "@/server/cotizador/quotes";
import { useQuoter } from "./quoter-context";

const BIG_BTN =
  "flex min-h-[3.25rem] w-full items-center gap-3 rounded-lg px-4 py-2.5 text-left text-[15px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 disabled:opacity-60";

/** Pestaña achicada con una cotización recién mandada. */
export function QuoterSentPill({ sent, onOpen }: { sent: SentNotice; onOpen: () => void }) {
  return (
    <>
      <div aria-hidden className="h-20" />
      <button
        type="button"
        onClick={onOpen}
        className="fixed inset-x-3 bottom-[max(4.75rem,calc(env(safe-area-inset-bottom)+4.25rem))] z-40 flex min-h-14 items-center justify-between gap-3 rounded-xl bg-primary px-4 py-2.5 text-left text-primary-foreground shadow-elevated ring-1 ring-black/10 transition-colors hover:bg-primary/95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent md:bottom-6 lg:inset-x-auto lg:right-6"
        data-testid="quoter-pill"
        aria-label={`${sent.number} enviada: elegí cómo seguir`}
      >
        <span className="flex min-w-0 items-center gap-2.5 text-[15px] leading-tight">
          <CheckCircle2 className="h-5 w-5 shrink-0 opacity-90" aria-hidden />
          <span className="min-w-0 truncate">
            <span className="font-semibold">{sent.number} enviada</span>
            <span className="text-primary-foreground/80"> · ¿cómo seguís?</span>
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1 rounded-md bg-white/15 px-2.5 py-1.5 text-sm font-medium">
          Opciones <ChevronUp className="h-4 w-4" aria-hidden />
        </span>
      </button>
    </>
  );
}

/**
 * Contenido del panel cuando la cotización ya se mandó: deja de ser «la que
 * se está armando» y el vendedor elige cómo seguir. Si no elige nada, el
 * próximo «Agregar a la cotización» arranca una nueva para el mismo cliente.
 */
export function QuoterSentBody({ sent, onClose }: { sent: SentNotice; onClose: () => void }) {
  const quoter = useQuoter();
  if (!quoter) return null;
  const { busy } = quoter;
  const clientName = sent.client?.name ?? null;
  return (
    <>
      <header className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Cotización enviada</p>
          <p className="mt-0.5 flex items-center gap-1.5 truncate text-lg font-semibold leading-tight text-primary">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-accent" aria-hidden /> {sent.number} enviada
          </p>
          <Link href={`/portal/cotizaciones/${sent.id}`} className="mt-1 inline-block text-sm font-medium text-accent hover:underline">
            Verla en «Mis cotizaciones»
          </Link>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-md border border-border bg-card px-3 text-sm font-medium text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
        >
          <X className="h-4 w-4" aria-hidden /> Cerrar
        </button>
      </header>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-5 py-5" data-testid="quoter-sent">
        <p className="text-[15px] font-semibold text-foreground">¿Cómo seguís?</p>
        <button type="button" disabled={busy} onClick={() => void quoter.newQuoteSameClient()} className={`${BIG_BTN} bg-accent text-accent-foreground shadow-sm hover:bg-accent/90`}>
          {busy ? <Loader2 className="h-5 w-5 shrink-0 animate-spin" aria-hidden /> : <FilePlus2 className="h-5 w-5 shrink-0" aria-hidden />}
          <span className="min-w-0">
            Nueva cotización
            {clientName ? <span className="block truncate text-[13px] font-normal opacity-90">Para {clientName}</span> : null}
          </span>
        </button>
        <button type="button" disabled={busy} onClick={quoter.openPicker} className={`${BIG_BTN} border border-border bg-card text-foreground hover:bg-secondary`}>
          <UserRoundPlus className="h-5 w-5 shrink-0 text-primary" aria-hidden />
          Nueva cotización para otro cliente
        </button>
        <button type="button" disabled={busy} onClick={() => void quoter.continueSent(sent.id)} className={`${BIG_BTN} border border-border bg-card text-foreground hover:bg-secondary`}>
          <PencilLine className="h-5 w-5 shrink-0 text-primary" aria-hidden />
          <span className="min-w-0">
            Seguir con {sent.number}
            <span className="block text-[13px] font-normal text-muted-foreground">Si la cambiás, hay que volver a enviarla.</span>
          </span>
        </button>
        <p className="pt-1 text-sm leading-relaxed text-muted-foreground">
          Si no elegís nada, el próximo «Agregar a la cotización» arranca una nueva{clientName ? <> para <strong className="font-medium text-foreground">{clientName}</strong></> : null}
          {clientName?.trim().endsWith(".") ? "" : "."}
        </p>
      </div>
    </>
  );
}
