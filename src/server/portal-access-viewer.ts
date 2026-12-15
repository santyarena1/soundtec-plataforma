/**
 * «Qué puede ver y usar» de quien está mirando (usuario del portal o admin con
 * «Ver como» uno). Separado de portal-access.ts para que el cálculo de precios
 * y los scripts no arrastren la sesión.
 */
import * as React from "react";
import { getViewerSession } from "@/lib/auth-helpers";
import { resolveCommercialClientId } from "@/lib/client-context";
import { canUseFeature, type PortalFeature } from "@/lib/portal-access";
import { loadPortalAccess, UNRESTRICTED_PORTAL_ACCESS, type ResolvedPortalAccess } from "@/server/portal-access";

const cache: <T extends (...args: never[]) => unknown>(fn: T) => T =
  (React as unknown as { cache?: <T>(fn: T) => T }).cache ?? ((fn) => fn);

const UNRESTRICTED: ResolvedPortalAccess = UNRESTRICTED_PORTAL_ACCESS;

export interface ViewerPortalAccess extends ResolvedPortalAccess {
  /** Empresa del usuario del portal (null = equipo, visitante o cliente sin empresa). */
  clientId: string | null;
  /** true si el que mira es un usuario del portal (o un admin con «Ver como» uno). */
  isPortalClient: boolean;
}

/**
 * Restricciones de quien está mirando: usuario del portal (o «Ver como» uno).
 * El equipo y los visitantes sin sesión no tienen restricciones de empresa.
 */
export const getViewerPortalAccess = cache(async (): Promise<ViewerPortalAccess> => {
  const session = await getViewerSession();
  const user = session?.user;
  if (!user || user.role !== "CLIENT") return { ...UNRESTRICTED, clientId: null, isPortalClient: false };
  const clientId = await resolveCommercialClientId(user.id);
  return { ...(await loadPortalAccess(clientId)), clientId, isPortalClient: true };
});

/** Función del portal para quien está mirando (el equipo puede todo). */
export async function viewerCanUse(feature: PortalFeature): Promise<boolean> {
  const viewer = await getViewerPortalAccess();
  return canUseFeature(viewer.access, feature);
}
