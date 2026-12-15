"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { validatePortalAccess } from "@/lib/portal-access";
import { staffForClient } from "@/server/clients/access";
import { savePortalAccess } from "@/server/portal-access-admin";

/** Quién puede cambiar qué ve y usa una empresa en el portal. */
const PORTAL_ACCESS_SCOPES = ["clients.commercial", "clients.portal_users", "visibility.manage"] as const;

export type PortalAccessResult = { ok: true; summary: string; changed: boolean } | { ok: false; error: string };

/** Guarda «Qué puede ver y usar» de una empresa (lo heredan todos sus usuarios del portal). */
export async function updateClientPortalAccess(clientId: string, input: unknown): Promise<PortalAccessResult> {
  const access = await staffForClient(clientId, [...PORTAL_ACCESS_SCOPES]);
  if ("error" in access) return { ok: false, error: access.error };
  const parsed = validatePortalAccess(input);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  try {
    const result = await savePortalAccess(prisma, { clientId, access: parsed.access, actorId: access.ctx.user.id });
    if (result.changed) {
      revalidatePath(`/admin/clients/${clientId}`);
      revalidatePath("/admin/users", "layout");
      revalidatePath("/portal", "layout");
    }
    return { ok: true, ...result };
  } catch (error) {
    console.error("[acceso-portal] no se pudo guardar", error);
    return { ok: false, error: "No se pudo guardar. Probá de nuevo." };
  }
}
