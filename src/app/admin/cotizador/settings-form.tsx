"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { formatCotrNumber } from "@/lib/cotizador/core";
import { saveSettings } from "@/server/actions/cotizador";

/** Próximo número COTR, días de validez y condiciones por defecto. */
export function CotizadorSettingsForm({ initial, suggestion }: { initial: { nextNumber: number; validityDays: number; terms: string }; suggestion: string }) {
  const router = useRouter();
  const [form, setForm] = React.useState({ nextNumber: String(initial.nextNumber), validityDays: String(initial.validityDays), terms: initial.terms });
  const [saving, setSaving] = React.useState(false);
  const next = Number(form.nextNumber);

  return (
    <form
      className="space-y-4 rounded-xl border border-border bg-card p-5"
      onSubmit={async (e) => {
        e.preventDefault();
        setSaving(true);
        try {
          const res = await saveSettings({ nextNumber: Number(form.nextNumber), validityDays: Number(form.validityDays), terms: form.terms });
          if (!res.ok) toast.error(res.error);
          else {
            toast.success("Configuración guardada");
            router.refresh();
          }
        } finally {
          setSaving(false);
        }
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block space-y-1">
          <span className="text-sm font-medium">Próximo número</span>
          <input inputMode="numeric" value={form.nextNumber} onChange={(e) => setForm((f) => ({ ...f, nextNumber: e.target.value.replace(/\D/g, "") }))} className="h-10 w-full rounded-md border border-input bg-card px-3 text-base shadow-sm" />
          <span className="block text-xs text-muted-foreground">
            La próxima cotización va a ser la <strong>{next >= 1 ? formatCotrNumber(next) : "—"}</strong>. {suggestion} Es aparte de las COT del admin.
          </span>
        </label>
        <label className="block space-y-1">
          <span className="text-sm font-medium">Validez por defecto (días)</span>
          <input inputMode="numeric" value={form.validityDays} onChange={(e) => setForm((f) => ({ ...f, validityDays: e.target.value.replace(/\D/g, "") }))} className="h-10 w-full rounded-md border border-input bg-card px-3 text-base shadow-sm" />
          <span className="block text-xs text-muted-foreground">La «Validez de la cotización» de cada cotización nueva. El vendedor la puede cambiar.</span>
        </label>
      </div>
      <label className="block space-y-1">
        <span className="text-sm font-medium">Condiciones por defecto</span>
        <textarea rows={6} value={form.terms} onChange={(e) => setForm((f) => ({ ...f, terms: e.target.value }))} className="w-full rounded-md border border-input bg-card px-3 py-2 text-sm leading-relaxed shadow-sm" />
        <span className="block text-xs text-muted-foreground">Forma de pago, plazo de entrega, validez y «+ IVA». Cada renglón sale como un punto en el link, el PDF y el mail. Cambiarlo no toca las cotizaciones ya armadas.</span>
      </label>
      <button type="submit" disabled={saving} className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-60">
        {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
        Guardar configuración
      </button>
    </form>
  );
}
