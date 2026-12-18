"use client";

import * as React from "react";
import { Building2, Loader2, Search, UserPlus, UserRound } from "lucide-react";
import { Modal } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { DUPLICATE_REASON_LABEL } from "@/lib/cotizador/core";
import { createClientQuick, searchClients } from "@/server/actions/cotizador";
import type { ClientOption, DuplicateMatch } from "@/server/cotizador/clients";
import { showToast } from "@/components/portal/portal-toaster";
import { useQuoter } from "./quoter-context";

/** «¿Para quién es la cotización?»: buscar entre los clientes, alta rápida o elegir después. */
export function ClientPicker() {
  const quoter = useQuoter();
  const [mode, setMode] = React.useState<"search" | "new">("search");
  React.useEffect(() => {
    if (quoter?.pickerOpen) setMode("search");
  }, [quoter?.pickerOpen]);
  if (!quoter) return null;
  return (
    <Modal
      open={quoter.pickerOpen}
      onClose={quoter.closePicker}
      size="lg"
      title={mode === "new" ? "Cliente nuevo" : "¿Para quién es la cotización?"}
      description={mode === "new" ? "Con el nombre y un WhatsApp o mail alcanza. Lo demás es opcional." : "Los precios del catálogo pasan a ser los de ese cliente, con sus descuentos."}
    >
      {mode === "new" ? <NewClientForm onBack={() => setMode("search")} /> : <SearchClients onNew={() => setMode("new")} />}
    </Modal>
  );
}

function SearchClients({ onNew }: { onNew: () => void }) {
  const quoter = useQuoter()!;
  const [query, setQuery] = React.useState("");
  const [results, setResults] = React.useState<ClientOption[] | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const t = window.setTimeout(async () => {
      const res = await searchClients(query).catch(() => ({ ok: false as const, error: "No se pudo buscar. Revisá la conexión." }));
      if (cancelled) return;
      setLoading(false);
      if (!res.ok) setError(res.error);
      else {
        setError(null);
        setResults(res.clients);
      }
    }, query ? 280 : 0);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [query]);

  const current = quoter.snapshot.quote?.client?.id ?? null;

  return (
    <div className="space-y-4">
      <label className="relative block">
        <span className="sr-only">Buscar cliente</span>
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscá por nombre, empresa, CUIT o mail"
          className="h-12 pl-11 text-base md:text-base"
        />
      </label>

      <div className="grid gap-2 sm:grid-cols-2">
        <button
          type="button"
          onClick={onNew}
          className="flex h-12 items-center justify-center gap-2 rounded-lg bg-success text-base font-semibold text-success-foreground hover:bg-success/90"
        >
          <UserPlus className="h-5 w-5" aria-hidden /> Cliente nuevo
        </button>
        <button
          type="button"
          onClick={() => void quoter.choose({ kind: "none" }).then(() => quoter.closePicker())}
          className="flex h-12 items-center justify-center rounded-lg border border-border bg-card text-base font-semibold hover:bg-secondary"
        >
          Elegir después (precio de lista)
        </button>
      </div>

      <div>
        <p className="mb-2 text-sm font-medium text-muted-foreground">{query ? "Resultados" : "Tus clientes"}</p>
        {error ? <p className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p> : null}
        {loading && !results ? (
          <p className="flex items-center gap-2 py-6 text-base text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Buscando…
          </p>
        ) : results && results.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-base text-muted-foreground">
            {query ? "No encontramos a nadie con eso. Probá con otra palabra o cargalo como cliente nuevo." : "Todavía no tenés clientes a tu cargo. Buscá uno o cargá uno nuevo."}
          </p>
        ) : (
          <ul className="max-h-[46dvh] space-y-2 overflow-y-auto pr-1" aria-busy={loading}>
            {(results ?? []).map((c) => {
              const selected = (c.kind === "quick" && c.id === current) || false;
              return (
                <li key={`${c.kind}-${c.id}`}>
                  <button
                    type="button"
                    disabled={quoter.busy}
                    onClick={() => void quoter.choose(c.kind === "portal" ? { kind: "portal", clientId: c.id } : { kind: "quick", quickClientId: c.id })}
                    className="flex w-full items-center gap-3 rounded-lg border border-border bg-card px-4 py-3 text-left transition-colors hover:border-success/50 hover:bg-success/5 disabled:opacity-60"
                    aria-current={selected || undefined}
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-secondary text-muted-foreground">
                      {c.kind === "portal" ? <Building2 className="h-5 w-5" aria-hidden /> : <UserRound className="h-5 w-5" aria-hidden />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-base font-semibold">{c.name}</span>
                      <span className="block truncate text-sm text-muted-foreground">{c.detail ?? (c.kind === "portal" ? "Cliente del portal" : "")}</span>
                    </span>
                    {!c.mine && c.ownerName ? (
                      <span className="shrink-0 rounded-full bg-warning/10 px-2.5 py-1 text-xs font-medium text-warning">Cliente de {c.ownerName}</span>
                    ) : c.mine ? (
                      <span className="shrink-0 rounded-full bg-success/10 px-2.5 py-1 text-xs font-medium text-success">Tuyo</span>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

interface FormState {
  name: string;
  whatsapp: string;
  email: string;
  company: string;
  taxId: string;
  notes: string;
}

const EMPTY: FormState = { name: "", whatsapp: "", email: "", company: "", taxId: "", notes: "" };

function NewClientForm({ onBack }: { onBack: () => void }) {
  const quoter = useQuoter()!;
  const [form, setForm] = React.useState<FormState>(EMPTY);
  const [more, setMore] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [duplicates, setDuplicates] = React.useState<DuplicateMatch[]>([]);

  const set = (key: keyof FormState) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function save(force: boolean) {
    setSaving(true);
    setError(null);
    try {
      const res = await createClientQuick({ ...form, force });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      if (res.duplicates.length) {
        setDuplicates(res.duplicates);
        return;
      }
      if (res.snapshot) {
        quoter.replace(res.snapshot, { refresh: true });
        quoter.closePicker();
        showToast({ type: "success", title: `Cliente guardado: ${form.name.trim()}` });
      }
    } catch {
      setError("No se pudo guardar. Revisá la conexión y probá de nuevo.");
    } finally {
      setSaving(false);
    }
  }

  if (duplicates.length) {
    return (
      <div className="space-y-4">
        <p className="text-base">Antes de guardarlo: ya hay {duplicates.length === 1 ? "un cliente parecido" : "clientes parecidos"}.</p>
        <ul className="space-y-2">
          {duplicates.map((d) => (
            <li key={`${d.kind}-${d.id}`} className="rounded-lg border border-warning/40 bg-warning/5 px-4 py-3">
              <p className="text-base font-semibold">{d.name}</p>
              <p className="text-sm text-muted-foreground">
                Tiene {d.reasons.map((r) => DUPLICATE_REASON_LABEL[r]).join(" y ")}
                {d.mine ? " · es tuyo" : d.ownerName ? ` · ya es cliente de ${d.ownerName}` : ""}
              </p>
              <button
                type="button"
                disabled={quoter.busy}
                onClick={() => void quoter.choose(d.kind === "portal" ? { kind: "portal", clientId: d.id } : { kind: "quick", quickClientId: d.id })}
                className="mt-2 inline-flex h-11 items-center rounded-lg bg-success px-4 text-base font-semibold text-success-foreground hover:bg-success/90"
              >
                Usar ese cliente
              </button>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2 border-t border-border pt-4">
          <button type="button" disabled={saving} onClick={() => void save(true)} className="inline-flex h-11 items-center gap-2 rounded-lg border border-border bg-card px-4 text-base font-semibold hover:bg-secondary">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Es otro: guardarlo igual
          </button>
          <button type="button" onClick={() => setDuplicates([])} className="inline-flex h-11 items-center rounded-lg px-4 text-base font-medium text-muted-foreground hover:bg-secondary">
            Volver a los datos
          </button>
        </div>
      </div>
    );
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save(false);
      }}
    >
      <Field label="Nombre o empresa" required>
        <Input value={form.name} onChange={set("name")} autoFocus className="h-12 text-base md:text-base" placeholder="Ej. Hotel Alvear o Juan Pérez" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="WhatsApp" hint="Con código de área">
          <Input value={form.whatsapp} onChange={set("whatsapp")} inputMode="tel" className="h-12 text-base md:text-base" placeholder="11 5555-1234" />
        </Field>
        <Field label="Mail">
          <Input value={form.email} onChange={set("email")} type="email" className="h-12 text-base md:text-base" placeholder="nombre@empresa.com" />
        </Field>
      </div>
      <p className="-mt-2 text-sm text-muted-foreground">Hace falta el WhatsApp o el mail para poder mandarle la cotización.</p>

      {more ? (
        <div className="space-y-4 rounded-lg border border-border bg-secondary/30 p-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Empresa">
              <Input value={form.company} onChange={set("company")} className="h-12 text-base md:text-base" />
            </Field>
            <Field label="CUIT">
              <Input value={form.taxId} onChange={set("taxId")} inputMode="numeric" className="h-12 text-base md:text-base" placeholder="30-12345678-9" />
            </Field>
          </div>
          <Field label="Notas">
            <textarea value={form.notes} onChange={set("notes")} rows={3} className="w-full rounded-md border border-input bg-card px-3 py-2 text-base shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40" />
          </Field>
        </div>
      ) : (
        <button type="button" onClick={() => setMore(true)} className="text-base font-semibold text-success hover:underline">
          + Más datos (empresa, CUIT, notas)
        </button>
      )}

      {error ? <p className="rounded-md bg-destructive/10 px-3 py-2 text-base text-destructive">{error}</p> : null}

      <div className="flex flex-wrap gap-2 border-t border-border pt-4">
        <button type="submit" disabled={saving} className="inline-flex h-12 items-center gap-2 rounded-lg bg-success px-5 text-base font-semibold text-success-foreground hover:bg-success/90 disabled:opacity-60">
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          Guardar y cotizarle
        </button>
        <button type="button" onClick={onBack} className="inline-flex h-12 items-center rounded-lg px-4 text-base font-medium text-muted-foreground hover:bg-secondary">
          Volver a buscar
        </button>
      </div>
    </form>
  );
}

function Field({ label, hint, required, children }: { label: string; hint?: string; required?: boolean; children: React.ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="flex items-baseline gap-2 text-[15px] font-semibold">
        {label}
        {required ? <span className="text-sm font-normal text-muted-foreground">(obligatorio)</span> : null}
        {hint ? <span className="text-sm font-normal text-muted-foreground">{hint}</span> : null}
      </span>
      {children}
    </label>
  );
}
