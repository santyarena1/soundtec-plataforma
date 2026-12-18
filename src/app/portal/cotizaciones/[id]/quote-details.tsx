"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { saveQuoteDetails } from "@/server/actions/cotizador";
import { showToast } from "@/components/portal/portal-toaster";

/** Vencimiento, observaciones y condiciones (salen en el link, el PDF y el mail). */
export function QuoteDetailsForm({ quoteId, editable, validUntil, notes, terms }: { quoteId: string; editable: boolean; validUntil: string; notes: string; terms: string }) {
  const router = useRouter();
  const [form, setForm] = React.useState({ validUntil, notes, terms });
  const [saving, setSaving] = React.useState(false);
  const dirty = form.validUntil !== validUntil || form.notes !== notes || form.terms !== terms;

  React.useEffect(() => setForm({ validUntil, notes, terms }), [validUntil, notes, terms]);

  async function save() {
    setSaving(true);
    try {
      const res = await saveQuoteDetails({ quoteId, validUntil: form.validUntil || null, notes: form.notes, terms: form.terms });
      if (!res.ok) showToast({ type: "error", title: res.error });
      else {
        showToast({ type: "success", title: "Cambios guardados" });
        router.refresh();
      }
    } finally {
      setSaving(false);
    }
  }

  const area = "w-full rounded-md border border-input bg-card px-3 py-2 text-[15px] leading-relaxed shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:bg-secondary/40";

  return (
    <section className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-card">
      <h2 className="text-lg font-semibold">Vencimiento y condiciones</h2>
      <label className="block max-w-xs space-y-1.5">
        <span className="text-[15px] font-semibold">Validez de la cotización (hasta el)</span>
        <input
          type="date"
          value={form.validUntil}
          disabled={!editable}
          onChange={(e) => setForm((f) => ({ ...f, validUntil: e.target.value }))}
          className="h-11 w-full rounded-md border border-input bg-card px-3 text-base shadow-sm disabled:bg-secondary/40"
        />
      </label>
      <label className="block space-y-1.5">
        <span className="text-[15px] font-semibold">Observaciones para el cliente</span>
        <textarea rows={3} value={form.notes} disabled={!editable} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} className={area} placeholder="Ej. el precio incluye la configuración en el lugar" />
      </label>
      <label className="block space-y-1.5">
        <span className="text-[15px] font-semibold">Condiciones</span>
        <span className="block text-sm text-muted-foreground">Arranca con el texto que dejó un administrador. Cada renglón sale como un punto.</span>
        <textarea rows={5} value={form.terms} disabled={!editable} onChange={(e) => setForm((f) => ({ ...f, terms: e.target.value }))} className={area} />
      </label>
      {editable ? (
        <div className="flex items-center gap-3">
          <button
            type="button"
            disabled={!dirty || saving}
            onClick={() => void save()}
            className="inline-flex h-11 items-center gap-2 rounded-lg bg-primary px-5 text-[15px] font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Guardar cambios
          </button>
          {dirty ? <span className="text-[15px] text-warning">Tenés cambios sin guardar</span> : null}
        </div>
      ) : null}
    </section>
  );
}
