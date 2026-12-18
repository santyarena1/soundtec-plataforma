"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { PortalAccessEditor } from "@/components/admin/portal-access-editor";
import { FULL_PORTAL_ACCESS, isUnrestricted, type PortalAccess } from "@/lib/portal-access";
import { updateClientPortalAccess } from "@/server/actions/portal-access";
import type { PortalAccessOptions } from "@/server/portal-access-admin";

interface Props {
  clientId: string;
  clientName: string;
  access: PortalAccess;
  summary: string;
  options: PortalAccessOptions | null;
  canEdit: boolean;
  /** Link a los descuentos y condiciones de la empresa. */
  discountsHref?: string;
  /** En la ficha de la empresa no hace falta aclarar que se hereda. */
  showInheritance?: boolean;
}

/** «Qué puede ver y usar»: resumen legible y, con permiso, el editor. */
export function PortalAccessCard({ clientId, clientName, access, summary, options, canEdit, discountsHref, showInheritance = true }: Props) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<PortalAccess>(access);
  const [pending, start] = useTransition();

  const save = () =>
    start(async () => {
      const result = await updateClientPortalAccess(clientId, draft);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(result.changed ? "Guardado. Ya se aplica en el portal." : "Sin cambios.");
      setEditing(false);
      router.refresh();
    });

  return (
    <Card data-testid="portal-access-card">
      <CardContent className="space-y-3 p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-semibold">Qué puede ver y usar</h2>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            {discountsHref ? (
              <Link href={discountsHref} className="text-primary hover:underline">
                Descuentos y condiciones
              </Link>
            ) : null}
            {canEdit && options && !editing ? (
              <Button size="sm" variant="outline" onClick={() => { setDraft(access); setEditing(true); }}>
                Cambiar
              </Button>
            ) : null}
          </div>
        </div>
        <p className={isUnrestricted(access) ? "text-sm" : "text-sm font-medium"} data-testid="portal-access-summary">
          {summary}
        </p>
        {showInheritance ? (
          <p className="text-xs text-muted-foreground">
            Es de la empresa {clientName}: vale para todos sus usuarios del portal. Se aplica en catálogo, fichas, búsqueda, SOUNDTEC AI, comparar, favoritos y listas compartidas.
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">Vale para todos los usuarios del portal de la empresa. Se aplica en catálogo, fichas, búsqueda, SOUNDTEC AI, comparar, favoritos y listas compartidas.</p>
        )}
        {editing && options ? (
          <div className="space-y-4 border-t border-border pt-4">
            <PortalAccessEditor value={draft} onChange={setDraft} options={options} disabled={pending} />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button type="button" className="text-xs text-muted-foreground hover:text-foreground" onClick={() => setDraft(FULL_PORTAL_ACCESS)} disabled={pending}>
                Volver a «sin restricciones»
              </button>
              <div className="flex gap-2">
                <Button size="sm" variant="ghost" onClick={() => setEditing(false)} disabled={pending}>
                  Cancelar
                </Button>
                <Button size="sm" onClick={save} disabled={pending}>
                  {pending ? "Guardando…" : "Guardar"}
                </Button>
              </div>
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
