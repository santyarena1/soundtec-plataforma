"use client";

import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { RubroPicker } from "@/components/admin/rubro-picker";
import { cn } from "@/lib/utils";
import { PORTAL_FEATURES, RESTRICTION_MODES, type PortalAccess, type RestrictionMode, type ScopeMode, type ScopePolicy } from "@/lib/portal-access";
import type { PortalAccessOptions } from "@/server/portal-access-admin";

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLocaleLowerCase("es-AR");

const MODES: Array<{ value: ScopeMode; label: string }> = [
  { value: "all", label: "Todas" },
  { value: "only", label: "Solo estas" },
  { value: "except", label: "Todas menos estas" },
];

function ModeSwitch({ value, onChange, labels, name }: { value: ScopeMode; onChange: (mode: ScopeMode) => void; labels?: Partial<Record<ScopeMode, string>>; name: string }) {
  return (
    <div role="radiogroup" aria-label={name} className="inline-flex flex-wrap rounded-md border border-border bg-secondary/40 p-0.5 text-sm">
      {MODES.map((mode) => (
        <button
          key={mode.value}
          type="button"
          role="radio"
          aria-checked={value === mode.value}
          onClick={() => onChange(mode.value)}
          className={cn(
            "rounded px-3 py-1.5 transition-colors",
            value === mode.value ? "bg-card font-medium text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
          )}
        >
          {labels?.[mode.value] ?? mode.label}
        </button>
      ))}
    </div>
  );
}

/** Lista de marcas con sus grupos: tildar el grupo suma (o saca) todas sus marcas. */
function BrandChooser({ options, selected, onChange }: { options: PortalAccessOptions; selected: string[]; onChange: (ids: string[]) => void }) {
  const [query, setQuery] = useState("");
  const chosen = new Set(selected);
  const byId = useMemo(() => new Map(options.brands.map((b) => [b.id, b])), [options.brands]);
  const grouped = new Set(options.brandGroups.flatMap((g) => g.brandIds));
  const matches = (name: string) => !query.trim() || fold(name).includes(fold(query.trim()));
  const toggle = (ids: string[], on: boolean) => {
    const next = new Set(chosen);
    for (const id of ids) (on ? next.add(id) : next.delete(id));
    onChange([...next]);
  };
  const row = (id: string, indent = false) => {
    const brand = byId.get(id);
    if (!brand || !matches(brand.name)) return null;
    return (
      <label key={id} className={cn("flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm hover:bg-secondary/60", indent && "pl-7")}>
        <input type="checkbox" checked={chosen.has(id)} onChange={(e) => toggle([id], e.target.checked)} />
        {brand.name}
      </label>
    );
  };
  return (
    <div className="space-y-2">
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar marca…" className="h-9 pl-8" aria-label="Buscar marca" />
      </div>
      <div className="max-h-64 overflow-y-auto rounded-md border border-border p-1" data-testid="brand-chooser">
        {options.brandGroups.map((group) => {
          const members = group.brandIds.filter((id) => byId.has(id));
          if (!members.some((id) => matches(byId.get(id)!.name)) && !matches(group.name)) return null;
          const all = members.every((id) => chosen.has(id));
          const some = members.some((id) => chosen.has(id));
          return (
            <div key={group.name} className="py-0.5">
              <label className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm font-medium hover:bg-secondary/60">
                <input
                  type="checkbox"
                  checked={all}
                  ref={(el) => {
                    if (el) el.indeterminate = some && !all;
                  }}
                  onChange={(e) => toggle(members, e.target.checked)}
                />
                {group.name} <span className="font-normal text-muted-foreground">y sus marcas ({members.length})</span>
              </label>
              {members.map((id) => row(id, true))}
            </div>
          );
        })}
        {options.brands.filter((b) => !grouped.has(b.id)).map((b) => row(b.id))}
      </div>
      {selected.length ? (
        <p className="text-xs text-muted-foreground">
          {selected.length === 1 ? "1 marca elegida" : `${selected.length} marcas elegidas`}:{" "}
          {selected.map((id) => byId.get(id)?.name ?? "marca").join(", ")}
        </p>
      ) : (
        <p className="text-xs text-muted-foreground">Elegí al menos una marca (sin ninguna queda en «Todas»).</p>
      )}
    </div>
  );
}

/** Oculta / Próximamente / Sin precios, compacto para cada fila. */
function RestrictionSelect({ value, onChange, label }: { value: RestrictionMode; onChange: (mode: RestrictionMode) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex shrink-0 rounded-md border border-border bg-secondary/40 p-0.5 text-xs">
      {RESTRICTION_MODES.map((mode) => (
        <button
          key={mode.value}
          type="button"
          role="radio"
          aria-checked={value === mode.value}
          onClick={() => onChange(mode.value)}
          className={cn(
            "rounded px-2 py-1 transition-colors",
            value === mode.value ? "bg-card font-medium text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
          )}
        >
          {mode.label}
        </button>
      ))}
    </div>
  );
}

const MODE_HELP = "Oculta: no aparece en ningún lado. Próximamente: se ve en el menú, atenuada, sin poder entrar. Sin precios: se ve todo, con «Consultá precio».";

/**
 * Cómo se ve cada marca o rubro restringido. Con «todas menos estas», uno por
 * fila; con «solo estas», una sola elección para todo lo demás.
 */
function RestrictionModes({ policy, nameOf, kind, onChange }: { policy: ScopePolicy; nameOf: (id: string) => string; kind: "brand" | "category"; onChange: (patch: Partial<ScopePolicy>) => void }) {
  if (policy.mode === "all" || policy.ids.length === 0) return null;
  if (policy.mode === "only") {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-secondary/40 px-3 py-2 text-sm">
        <span>{kind === "brand" ? "Las demás marcas" : "Los demás rubros"}</span>
        <RestrictionSelect label={kind === "brand" ? "Las demás marcas" : "Los demás rubros"} value={policy.rest} onChange={(rest) => onChange({ rest })} />
      </div>
    );
  }
  return (
    <div className="space-y-1">
      <ul className="divide-y divide-border rounded-md border border-border" data-testid={`${kind}-modes`}>
        {policy.ids.map((id) => (
          <li key={id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-sm">
            <span className="min-w-0 break-words">{nameOf(id)}</span>
            <RestrictionSelect
              label={nameOf(id)}
              value={policy.modes[id] ?? "hidden"}
              onChange={(mode) => onChange({ modes: { ...policy.modes, [id]: mode } })}
            />
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">{MODE_HELP}</p>
    </div>
  );
}

/** Nombre de un rubro con su camino («Sonido › Bafles»), sin ir a la base. */
function rubroLabel(id: string, byId: Map<string, { name: string; parentId: string | null }>): string {
  const parts: string[] = [];
  const seen = new Set<string>();
  let current = byId.get(id);
  while (current && parts.length < 5) {
    parts.unshift(current.name);
    if (!current.parentId || seen.has(current.parentId)) break;
    seen.add(current.parentId);
    current = byId.get(current.parentId);
  }
  return parts.join(" › ") || "Rubro";
}

interface EditorProps {
  value: PortalAccess;
  onChange: (next: PortalAccess) => void;
  options: PortalAccessOptions;
  disabled?: boolean;
}

/**
 * Editor de «Qué puede ver y usar»: marcas, rubros (con sus subrubros) y
 * funciones del portal. Controlado: quien lo usa decide cuándo guardar.
 */
export function PortalAccessEditor({ value, onChange, options, disabled }: EditorProps) {
  const setScope = (key: "brands" | "categories", patch: Partial<ScopePolicy>) => onChange({ ...value, [key]: { ...value[key], ...patch } });
  const brandNames = useMemo(() => new Map(options.brands.map((b) => [b.id, b.name])), [options.brands]);
  const rubros = useMemo(() => new Map(options.categories.map((c) => [c.id, c])), [options.categories]);
  return (
    <fieldset disabled={disabled} className="space-y-5">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-medium">Marcas</p>
          <ModeSwitch name="Marcas" value={value.brands.mode} onChange={(mode) => setScope("brands", { mode })} />
        </div>
        {value.brands.mode !== "all" ? (
          <>
            <BrandChooser options={options} selected={value.brands.ids} onChange={(ids) => setScope("brands", { ids })} />
            <RestrictionModes policy={value.brands} kind="brand" nameOf={(id) => brandNames.get(id) ?? "Marca"} onChange={(patch) => setScope("brands", patch)} />
          </>
        ) : null}
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-medium">Rubros</p>
          <ModeSwitch name="Rubros" value={value.categories.mode} onChange={(mode) => setScope("categories", { mode })} labels={{ all: "Todos", only: "Solo estos", except: "Todos menos estos" }} />
        </div>
        {value.categories.mode !== "all" ? (
          <div className="space-y-1">
            <RubroPicker nodes={options.categories} multiple values={value.categories.ids} onValuesChange={(ids) => setScope("categories", { ids })} placeholder="Buscar rubro…" />
            <p className="text-xs text-muted-foreground">Cada rubro incluye sus subrubros.</p>
            <RestrictionModes policy={value.categories} kind="category" nameOf={(id) => rubroLabel(id, rubros)} onChange={(patch) => setScope("categories", patch)} />
          </div>
        ) : null}
      </div>

      <div className="space-y-2">
        <p className="text-sm font-medium">Funciones del portal</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {PORTAL_FEATURES.map((f) => (
            <label key={f.key} className="flex cursor-pointer items-start gap-2 rounded-md border border-border p-2.5 text-sm hover:bg-secondary/40">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={value.features[f.key]}
                onChange={(e) => onChange({ ...value, features: { ...value.features, [f.key]: e.target.checked } })}
              />
              <span>
                <span className="font-medium">{f.label}</span>
                <span className="block text-xs text-muted-foreground">{f.help}</span>
              </span>
            </label>
          ))}
        </div>
      </div>
    </fieldset>
  );
}
