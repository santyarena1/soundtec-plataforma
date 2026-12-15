"use client";

import { createContext, useContext, useState, useTransition } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Modal } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { FieldHint, Input, Label, Select } from "@/components/ui/input";
import { SearchablePick } from "@/components/admin/searchable-pick";
import { RubroPicker } from "@/components/admin/rubro-picker";
import { PortalAccessEditor } from "@/components/admin/portal-access-editor";
import { FULL_PORTAL_ACCESS, isUnrestricted, type PortalAccess } from "@/lib/portal-access";
import { approveAccountRequest, type ApproveResult } from "@/server/actions/account-requests";
import type { PortalAccessOptions } from "@/server/portal-access-admin";

export interface ApproveOptionsData {
  access: PortalAccessOptions;
  owners: Array<{ id: string; name: string }>;
  clients: Array<{ id: string; name: string }>;
}

const ApproveOptionsContext = createContext<ApproveOptionsData | null>(null);

/** Las opciones (marcas, rubros, vendedores, empresas) viajan una sola vez para toda la lista. */
export function ApproveOptionsProvider({ value, children }: { value: ApproveOptionsData | null; children: React.ReactNode }) {
  return <ApproveOptionsContext.Provider value={value}>{children}</ApproveOptionsContext.Provider>;
}

export interface ApproveRequestInfo {
  id: string;
  company: string;
  fullName: string;
  email: string;
  proposedDiscount: number | null;
  /** Vendedor que pidió el alta (queda como responsable por defecto). */
  requestedById: string | null;
  /** Empresa que ya tiene ese CUIT: el usuario se suma a ella. */
  matchedClient: { id: string; name: string; summary: string } | null;
}

type DiscountRow = { target: "ALL" | "BRAND" | "CATEGORY"; targetId: string | null; percent: string };

function Section({ title, help, children }: { title: string; help?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3 border-t border-border pt-4 first:border-t-0 first:pt-0">
      <div>
        <h3 className="text-sm font-semibold">{title}</h3>
        {help ? <p className="text-xs text-muted-foreground">{help}</p> : null}
      </div>
      {children}
    </section>
  );
}

function DiscountRows({ rows, onChange, options }: { rows: DiscountRow[]; onChange: (rows: DiscountRow[]) => void; options: ApproveOptionsData }) {
  const set = (i: number, patch: Partial<DiscountRow>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <div className="space-y-2">
      {rows.length === 0 ? <p className="text-xs text-muted-foreground">Sin descuentos: ve el precio de venta general.</p> : null}
      {rows.map((d, i) => (
        <div key={i} className="flex flex-wrap items-end gap-2">
          <div className="w-44">
            <Select aria-label="Sobre qué" value={d.target} onChange={(e) => set(i, { target: e.target.value as DiscountRow["target"], targetId: null })}>
              <option value="ALL">Todo el catálogo</option>
              <option value="BRAND">Una marca</option>
              <option value="CATEGORY">Un rubro (con sus subrubros)</option>
            </Select>
          </div>
          {d.target === "CATEGORY" ? (
            <div className="min-w-[14rem] flex-1">
              <RubroPicker nodes={options.access.categories} allowEmpty={false} defaultValue={d.targetId} onChange={(id) => set(i, { targetId: id || null })} />
            </div>
          ) : d.target === "BRAND" ? (
            <div className="min-w-[12rem] flex-1">
              <Select aria-label="Marca" value={d.targetId ?? ""} onChange={(e) => set(i, { targetId: e.target.value || null })}>
                <option value="">Elegí…</option>
                {options.access.brands.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            </div>
          ) : null}
          <div className="flex w-28 items-center gap-1">
            <Input aria-label="Porcentaje" value={d.percent} onChange={(e) => set(i, { percent: e.target.value })} inputMode="decimal" placeholder="10" />
            <span className="text-sm">%</span>
          </div>
          <button type="button" className="mb-2 text-muted-foreground hover:text-destructive" onClick={() => onChange(rows.filter((_, j) => j !== i))} aria-label="Quitar descuento">
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      ))}
      <Button type="button" variant="outline" size="sm" onClick={() => onChange([...rows, { target: rows.some((r) => r.target === "ALL") ? "BRAND" : "ALL", targetId: null, percent: "" }])}>
        <Plus className="h-4 w-4" /> Agregar descuento
      </Button>
    </div>
  );
}

interface DialogProps {
  open: boolean;
  onClose: () => void;
  request: ApproveRequestInfo;
  onApproved: (result: Extract<ApproveResult, { ok: true }>) => void;
}

/**
 * Paso «Aprobar»: empresa (nueva o existente), qué puede ver y usar,
 * descuentos y forma de pago, y vendedor responsable. Todo viene con valores
 * por defecto: se puede aprobar sin tocar nada.
 */
export function ApproveDialog({ open, onClose, request, onApproved }: DialogProps) {
  const options = useContext(ApproveOptionsContext);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [companyMode, setCompanyMode] = useState<"new" | "existing">(request.matchedClient ? "existing" : "new");
  const [linkClientId, setLinkClientId] = useState(request.matchedClient?.id ?? "");
  const [access, setAccess] = useState<PortalAccess>(FULL_PORTAL_ACCESS);
  const [discounts, setDiscounts] = useState<DiscountRow[]>(
    request.proposedDiscount ? [{ target: "ALL", targetId: null, percent: String(request.proposedDiscount) }] : []
  );
  const [paymentTerms, setPaymentTerms] = useState("");
  const [ownerId, setOwnerId] = useState(request.requestedById ?? "");
  if (!options) return null;

  const creating = companyMode === "new" && !request.matchedClient;
  const approve = () =>
    start(async () => {
      const parsed = discounts.map((d) => ({ target: d.target, targetId: d.targetId, percent: Number(d.percent.replace(",", ".")) }));
      if (creating && parsed.some((d) => !Number.isFinite(d.percent) || d.percent <= 0)) return setError("Completá el porcentaje de cada descuento (o quitalo).");
      if (companyMode === "existing" && !request.matchedClient && !linkClientId) return setError("Elegí la empresa a la que se suma.");
      const result = await approveAccountRequest(request.id, {
        linkClientId: companyMode === "existing" ? linkClientId || request.matchedClient?.id || null : null,
        ...(creating ? { discounts: parsed, paymentTerms, ownerId: ownerId || null, portalAccess: access } : { discounts: [] }),
      });
      if (!result.ok) return setError(result.error);
      setError(null);
      onApproved(result);
    });

  return (
    <Modal
      open={open}
      onClose={pending ? () => undefined : onClose}
      size="xl"
      title={`Aprobar a ${request.company}`}
      description={`${request.fullName} (${request.email}) recibe el mail para crear su clave. Todo es opcional: si no cambiás nada, entra sin restricciones y con el precio de venta general.`}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          {error ? <p className="text-sm text-destructive">{error}</p> : <span />}
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onClose} disabled={pending}>
              Cancelar
            </Button>
            <Button onClick={approve} disabled={pending} data-testid="confirm-approve">
              {pending ? "Aprobando…" : "Aprobar y enviar acceso"}
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-5">
        <Section title="Empresa">
          {request.matchedClient ? (
            <div className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">
              <p>
                El CUIT ya es de <strong>{request.matchedClient.name}</strong>: el usuario se suma a esa empresa y hereda lo que ya tiene configurado.
              </p>
              <p className="mt-1 text-xs text-muted-foreground">Hoy: {request.matchedClient.summary}. Se cambia desde la ficha de la empresa.</p>
            </div>
          ) : (
            <div className="space-y-2">
              <label className="flex items-center gap-2 text-sm">
                <input type="radio" name={`company-${request.id}`} checked={companyMode === "new"} onChange={() => setCompanyMode("new")} />
                Crear la empresa <strong>{request.company}</strong>
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="radio" name={`company-${request.id}`} checked={companyMode === "existing"} onChange={() => setCompanyMode("existing")} />
                Sumarlo a una empresa que ya existe
              </label>
              {companyMode === "existing" ? (
                <div className="pl-6">
                  <SearchablePick label="Empresa" options={options.clients} value={linkClientId} onChange={setLinkClientId} placeholder="Buscá la empresa…" />
                  <FieldHint>El usuario hereda lo que esa empresa ya tiene: restricciones, descuentos y vendedor.</FieldHint>
                </div>
              ) : null}
            </div>
          )}
        </Section>

        {creating ? (
          <>
            <Section title="Qué puede ver y usar" help={isUnrestricted(access) ? "Sin restricciones: ve todo el catálogo con precios y usa todas las funciones." : "Se aplica en todo el portal, también si abre un producto por link."}>
              <PortalAccessEditor value={access} onChange={setAccess} options={options.access} disabled={pending} />
            </Section>

            <Section title="Condiciones comerciales" help="Igual que en la ficha del cliente: se aplican al instante en el portal y en las cotizaciones, sin pasar por Revisión de cambios.">
              <DiscountRows rows={discounts} onChange={setDiscounts} options={options} />
              <FieldHint>Un descuento por marca o rubro reemplaza al general para esos productos (no se suman).</FieldHint>
              <div className="max-w-sm">
                <Label>Forma y plazo de pago</Label>
                <Input value={paymentTerms} onChange={(e) => setPaymentTerms(e.target.value)} placeholder="Ej. Transferencia a 30 días" />
              </div>
            </Section>

            <Section title="Vendedor responsable">
              <div className="max-w-sm">
                <Select aria-label="Vendedor responsable" value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
                  <option value="">Sin asignar</option>
                  {options.owners.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </Select>
              </div>
            </Section>
          </>
        ) : null}
      </div>
    </Modal>
  );
}
