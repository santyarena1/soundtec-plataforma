"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { formatUsd } from "@/lib/utils";
import type { EffectiveStatus } from "@/lib/cotizador/core";
import type { PriceChange } from "@/server/cotizador/quotes";
import { changeStatus, duplicate, giveAccount, reopen, updatePrices } from "@/server/actions/cotizador";
import { showToast } from "@/components/portal/portal-toaster";
import { useQuoter } from "@/components/cotizador/quoter-context";

type Busy = null | string;

function useRunner() {
  const router = useRouter();
  const [busy, setBusy] = React.useState<Busy>(null);
  async function run<T extends { ok: boolean; error?: string }>(key: string, fn: () => Promise<T>, onOk?: (res: T) => void) {
    setBusy(key);
    try {
      const res = await fn();
      if (!res.ok) showToast({ type: "error", title: res.error ?? "No se pudo guardar." });
      else {
        onOk?.(res);
        router.refresh();
      }
    } catch {
      showToast({ type: "error", title: "No se pudo guardar. Revisá la conexión." });
    } finally {
      setBusy(null);
    }
  }
  return { busy, run, router };
}

/** Cómo terminó, cliente, seguir cargando y duplicar. */
export function QuoteSideActions({
  quoteId,
  status,
  mine,
  editable,
  hasClient,
  canGiveAccount,
  clientName,
}: {
  quoteId: string;
  status: EffectiveStatus;
  mine: boolean;
  editable: boolean;
  hasClient: boolean;
  canGiveAccount: boolean;
  clientName: string | null;
}) {
  const quoter = useQuoter();
  const { busy, run, router } = useRunner();
  const btn = "flex h-12 w-full items-center justify-center gap-2 rounded-lg border border-border bg-card text-[15px] font-semibold hover:bg-secondary disabled:opacity-50";
  const spin = (key: string) => (busy === key ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null);

  return (
    <section className="space-y-3 rounded-2xl border border-border bg-card p-5 shadow-card">
      <h2 className="text-lg font-semibold">¿Cómo terminó?</h2>
      <p className="text-sm text-muted-foreground">Lo marcás vos cuando el cliente te responde.</p>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={busy !== null || status === "ACCEPTED"}
          onClick={() => void run("acc", () => changeStatus(quoteId, "ACCEPTED"))}
          className="flex h-12 items-center justify-center gap-2 rounded-lg bg-accent text-[15px] font-semibold text-accent-foreground hover:bg-accent/90 disabled:opacity-50"
        >
          {spin("acc")} Aceptada
        </button>
        <button
          type="button"
          disabled={busy !== null || status === "NOT_ADVANCED"}
          onClick={() => void run("no", () => changeStatus(quoteId, "NOT_ADVANCED"))}
          className="flex h-12 items-center justify-center gap-2 rounded-lg border-2 border-destructive/40 bg-card text-[15px] font-semibold text-destructive hover:bg-destructive/5 disabled:opacity-50"
        >
          {spin("no")} No avanzó
        </button>
        <button
          type="button"
          disabled={busy !== null || status === "ON_HOLD"}
          onClick={() => void run("hold", () => changeStatus(quoteId, "ON_HOLD"))}
          className="col-span-2 flex h-12 items-center justify-center gap-2 rounded-lg border border-border bg-card text-[15px] font-semibold hover:bg-secondary disabled:opacity-50"
        >
          {spin("hold")} En espera
        </button>
      </div>
      {status === "ACCEPTED" || status === "NOT_ADVANCED" || status === "ON_HOLD" ? (
        <button type="button" disabled={busy !== null} onClick={() => void run("back", () => changeStatus(quoteId, "SENT"))} className="text-[15px] font-medium text-primary hover:underline">
          {spin("back")} Volver a «Enviada»
        </button>
      ) : null}

      <div className="space-y-2 border-t border-border pt-3">
        {mine && editable ? (
          <>
            {status === "DRAFT" ? (
            <button
              type="button"
              disabled={busy !== null}
              onClick={() =>
                void run("client", () => reopen(quoteId), () => {
                  quoter?.openPicker();
                })
              }
              className={btn}
            >
              {spin("client")} {hasClient ? "Cambiar cliente" : "Elegir cliente"}
            </button>
            ) : null}
            <button type="button" disabled={busy !== null} onClick={() => void run("reopen", () => reopen(quoteId), () => window.location.assign("/portal/products"))} className={btn}>
              {spin("reopen")} Seguir cargando productos
            </button>
          </>
        ) : null}
        <button type="button" disabled={busy !== null} onClick={() => void run("dup", () => duplicate(quoteId), (res) => router.push(`/portal/cotizaciones/${(res as unknown as { id: string }).id}`))} className={btn}>
          {spin("dup")} Duplicar (la misma para otro cliente)
        </button>
        {canGiveAccount ? (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() =>
              void run("acct", () => giveAccount(quoteId), (res) =>
                showToast({
                  type: "success",
                  title: `${clientName ?? "El cliente"} ya tiene cuenta en el portal`,
                  description: (res as unknown as { invited: boolean }).invited ? "Le llegó la invitación por mail." : "Cargale un mail en su ficha para invitarlo.",
                })
              )
            }
            className={btn}
          >
            {spin("acct")} Darle cuenta en el portal
          </button>
        ) : null}
      </div>
    </section>
  );
}

/** Mandada y con precios que cambiaron desde entonces: qué cambió y «Actualizar precios». */
export function PriceChangesBanner({ quoteId, changes }: { quoteId: string; changes: PriceChange[] }) {
  const { busy, run } = useRunner();
  return (
    <section className="rounded-2xl border-2 border-warning/40 bg-warning/5 p-5">
      <p className="text-[16px] font-semibold text-foreground">Los precios cambiaron desde que la armaste</p>
      <ul className="mt-2 space-y-1 text-[15px]">
        {changes.slice(0, 8).map((c) => (
          <li key={c.itemId}>
            {c.name}: <span className="line-through text-muted-foreground">{formatUsd(c.beforeUsd)}</span> → <strong>{formatUsd(c.afterUsd)}</strong>
          </li>
        ))}
        {changes.length > 8 ? <li className="text-muted-foreground">y {changes.length - 8} más</li> : null}
      </ul>
      <p className="mt-2 text-sm text-muted-foreground">El cliente sigue viendo los precios con los que se la mandaste hasta que la actualices.</p>
      <button
        type="button"
        disabled={busy !== null}
        onClick={() => void run("upd", () => updatePrices(quoteId), () => showToast({ type: "success", title: "Precios actualizados" }))}
        className="mt-3 inline-flex h-11 items-center gap-2 rounded-lg bg-primary px-5 text-[15px] font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
      >
        {busy === "upd" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
        Actualizar precios
      </button>
    </section>
  );
}
