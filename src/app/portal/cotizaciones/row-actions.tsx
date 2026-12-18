"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import type { EffectiveStatus } from "@/lib/cotizador/core";
import { changeStatus, duplicate, reopen } from "@/server/actions/cotizador";
import { showToast } from "@/components/portal/portal-toaster";

type Busy = null | "dup" | "reopen" | "status";

/** Abrir, seguir cargando en el catálogo, duplicar y marcar cómo terminó. */
export function QuoteRowActions({ id, status, mine, canEdit }: { id: string; status: EffectiveStatus; mine: boolean; canEdit: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState<Busy>(null);

  async function act(kind: Exclude<Busy, null>, fn: () => Promise<{ ok: true } | { ok: false; error: string }>, done: () => void) {
    setBusy(kind);
    try {
      const res = await fn();
      if (!res.ok) showToast({ type: "error", title: res.error });
      else done();
    } finally {
      setBusy(null);
    }
  }

  const btn = "inline-flex h-11 items-center gap-1.5 rounded-lg border border-border bg-card px-4 text-[15px] font-semibold hover:bg-secondary disabled:opacity-50";

  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3">
      <Link href={`/portal/cotizaciones/${id}`} className="inline-flex h-11 items-center rounded-lg bg-primary px-4 text-[15px] font-semibold text-primary-foreground hover:bg-primary/90">
        Abrir
      </Link>
      {mine && status !== "ACCEPTED" ? (
        <button type="button" className={btn} disabled={busy !== null} onClick={() => void act("reopen", () => reopen(id), () => window.location.assign("/portal/products"))}>
          {busy === "reopen" ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          Seguir cargando
        </button>
      ) : null}
      <button
        type="button"
        className={btn}
        disabled={busy !== null}
        onClick={() =>
          void act(
            "dup",
            async () => {
              const res = await duplicate(id);
              if (res.ok) router.push(`/portal/cotizaciones/${res.id}`);
              return res.ok ? { ok: true } : res;
            },
            () => showToast({ type: "success", title: "Copia lista: ahora podés cambiarle el cliente o los productos." })
          )
        }
      >
        {busy === "dup" ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
        Duplicar
      </button>
      {canEdit ? (
      <label className="ml-auto flex items-center gap-2 text-[15px]">
        <span className="text-muted-foreground">Marcar:</span>
        <select
          aria-label="Marcar cómo terminó"
          disabled={busy !== null}
          value=""
          onChange={(e) => {
            const value = e.target.value as "ACCEPTED" | "NOT_ADVANCED" | "ON_HOLD" | "SENT";
            if (!value) return;
            void act("status", () => changeStatus(id, value), () => router.refresh());
          }}
          className="h-11 rounded-lg border border-border bg-card px-3 text-[15px] font-medium"
        >
          <option value="">Elegí…</option>
          <option value="ACCEPTED">Aceptada</option>
          <option value="NOT_ADVANCED">No avanzó</option>
          <option value="ON_HOLD">En espera</option>
          {status === "ACCEPTED" || status === "NOT_ADVANCED" || status === "ON_HOLD" ? <option value="SENT">Volver a «Enviada»</option> : null}
        </select>
      </label>
      ) : null}
    </div>
  );
}
