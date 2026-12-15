"use client";

import { useState, useTransition } from "react";
import { Loader2, Send } from "lucide-react";
import { toast } from "sonner";
import { useUnsavedValue } from "@/hooks/use-unsaved-changes-guard";
import { Button } from "@/components/ui/button";
import { DIGEST_SECTIONS, type DigestFrequency, type DigestSection } from "@/lib/reports/digest-settings";
import { saveReportMailSettingsAction, sendReportDigestTestAction } from "@/server/actions/reports";

type Staff = { id: string; name: string; email: string; role: string; isActive: boolean };

type FormState = {
  frequency: DigestFrequency;
  sections: DigestSection[];
  /** null = los SUPER_ADMIN (por defecto). */
  userIds: string[] | null;
  extraEmails: string;
  instantNew: boolean;
};

const FREQUENCIES: Array<{ value: DigestFrequency; label: string; hint: string }> = [
  { value: "weekly", label: "Semanal", hint: "Los lunes a las 9, con lo de los últimos 7 días." },
  { value: "daily", label: "Diario", hint: "De lunes a viernes a las 9. El del lunes cubre el fin de semana." },
  { value: "off", label: "Apagado", hint: "No se manda resumen. El aviso de productos nuevos va aparte." },
];

const ROLE_LABEL: Record<string, string> = { SUPER_ADMIN: "Super admin", ADMIN: "Admin", STAFF: "Equipo" };

export function ReportMailForm({ initial, staff, simulated }: { initial: FormState; staff: Staff[]; simulated: boolean }) {
  const [form, setForm] = useState(initial);
  const [saving, startSave] = useTransition();
  const [testing, startTest] = useTransition();
  const { markSaved, isDirty } = useUnsavedValue(form);
  const set = (patch: Partial<FormState>) => setForm((prev) => ({ ...prev, ...patch }));

  const defaultIds = staff.filter((u) => u.role === "SUPER_ADMIN" && u.isActive).map((u) => u.id);
  const selected = form.userIds ?? defaultIds;
  const toggleUser = (id: string) => set({ userIds: selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id] });
  const toggleSection = (key: DigestSection) =>
    set({ sections: form.sections.includes(key) ? form.sections.filter((s) => s !== key) : DIGEST_SECTIONS.map((s) => s.key).filter((k) => k === key || form.sections.includes(k)) });

  const save = () =>
    startSave(async () => {
      const result = await saveReportMailSettingsAction(form);
      if (!result.ok) return void toast.error(result.error);
      markSaved(form);
      toast.success("Guardado.");
    });

  const test = () =>
    startTest(async () => {
      const result = await sendReportDigestTestAction();
      if (!result.ok) return void toast.error(result.error);
      if (result.empty) return void toast.info("No hay novedades para mandar en el período: con esto así, el resumen no sale.");
      toast.success(simulated ? `Prueba guardada como archivo (modo local) para ${result.to}.` : `Te mandamos la prueba a ${result.to}.`);
    });

  return (
    <section className="rounded-lg border border-border bg-card p-5 shadow-card" data-testid="report-mail-form">
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-5">
          <fieldset>
            <legend className="mb-2 text-sm font-semibold">Resumen de novedades</legend>
            <div className="space-y-2">
              {FREQUENCIES.map((f) => (
                <label key={f.value} className="flex cursor-pointer items-start gap-3">
                  <input type="radio" name="frequency" className="mt-1 h-4 w-4 accent-primary" checked={form.frequency === f.value} onChange={() => set({ frequency: f.value })} />
                  <span>
                    <span className="block text-sm font-medium">{f.label}</span>
                    <span className="block text-xs text-muted-foreground">{f.hint}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset disabled={form.frequency === "off"} className={form.frequency === "off" ? "opacity-50" : undefined}>
            <legend className="mb-2 text-sm font-semibold">Qué incluye</legend>
            <p className="mb-2 text-xs text-muted-foreground">Un bloque solo aparece si tiene algo. Si ninguno tiene novedades, ese día no se manda nada.</p>
            <div className="space-y-2">
              {DIGEST_SECTIONS.map((s) => (
                <label key={s.key} className="flex cursor-pointer items-start gap-3">
                  <input type="checkbox" className="mt-1 h-4 w-4 accent-primary" checked={form.sections.includes(s.key)} onChange={() => toggleSection(s.key)} />
                  <span>
                    <span className="block text-sm font-medium">{s.label}</span>
                    <span className="block text-xs text-muted-foreground">{s.hint}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        </div>

        <div className="space-y-5">
          <fieldset>
            <legend className="mb-2 text-sm font-semibold">Aviso de productos nuevos</legend>
            <label className="flex cursor-pointer items-start gap-3">
              <input type="checkbox" className="mt-1 h-4 w-4 accent-primary" checked={form.instantNew} onChange={(e) => set({ instantNew: e.target.checked })} />
              <span>
                <span className="block text-sm font-medium">Mandar un mail cuando una sincronización detecta productos nuevos</span>
                <span className="block text-xs text-muted-foreground">
                  Con la lista por marca (código, nombre y link para aprobar). Cada código se avisa una vez; si corren varias seguidas, llegan juntas, como mucho un mail por hora.
                </span>
              </span>
            </label>
          </fieldset>

          <fieldset>
            <legend className="mb-1 text-sm font-semibold">A quién</legend>
            <p className="mb-2 text-xs text-muted-foreground">
              Vale para el resumen y para el aviso. {form.userIds === null ? "Ahora: los super admin (lo de fábrica)." : null}
            </p>
            <ul className="max-h-64 divide-y divide-border overflow-y-auto rounded-md border border-border">
              {staff.map((u) => (
                <li key={u.id}>
                  <label className={`flex items-center gap-3 px-3 py-2 ${u.isActive ? "cursor-pointer" : "opacity-50"}`}>
                    <input type="checkbox" className="h-4 w-4 accent-primary" checked={selected.includes(u.id)} disabled={!u.isActive} onChange={() => toggleUser(u.id)} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm">{u.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">{u.email}</span>
                    </span>
                    <span className="shrink-0 text-[11px] text-muted-foreground">{u.isActive ? ROLE_LABEL[u.role] ?? u.role : "Inactivo"}</span>
                  </label>
                </li>
              ))}
            </ul>
            <label className="mb-1.5 mt-3 block text-sm font-medium" htmlFor="report-extra">
              Otros mails
            </label>
            <input
              id="report-extra"
              value={form.extraEmails}
              onChange={(e) => set({ extraEmails: e.target.value })}
              placeholder="compras@soundtec.com.ar, ..."
              className="h-10 w-full rounded-md border border-border bg-card px-3 text-sm outline-none focus:border-primary/60"
            />
            <p className="mt-1 text-xs text-muted-foreground">Separados por coma. Ojo: el resumen incluye costos de proveedores.</p>
          </fieldset>
        </div>
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-border pt-4">
        <Button onClick={save} disabled={saving || !isDirty}>
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Guardar
        </Button>
        <Button variant="outline" onClick={test} disabled={testing || isDirty} title={isDirty ? "Guardá primero" : undefined}>
          {testing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Mandarme una prueba
        </Button>
        <span className="text-xs text-muted-foreground">La prueba va solo a tu mail, con «[Prueba]» en el asunto.</span>
      </div>
    </section>
  );
}
