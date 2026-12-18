/**
 * Quién usa el Cotizador: equipo SOUNDTEC con el permiso «Usar el Cotizador»
 * y que vea precios de venta. Con «Ver como» un cliente no aparece (la sesión
 * ya es la del cliente). Los admins ven todas las cotizaciones y aprueban
 * los pedidos de descuento.
 */
import { getCurrentPermissions, getSessionUser } from "@/lib/auth-helpers";
import { isAdminRole, isPanelRole, type Permissions } from "@/lib/permissions";
import { quoterAllowed } from "@/lib/cotizador/core";
import type { CurrentUser } from "@/lib/auth-helpers";

export interface QuoterContext {
  user: CurrentUser;
  permissions: Permissions;
  isAdmin: boolean;
}

/** Para pantallas y la barra del portal: null si no corresponde (nunca redirige). */
export async function getQuoterContext(): Promise<QuoterContext | null> {
  const sessionUser = await getSessionUser().catch(() => null);
  if (!sessionUser || !isPanelRole(sessionUser.role)) return null;
  const { user, permissions } = await getCurrentPermissions();
  if (!quoterAllowed(user, permissions)) return null;
  return { user, permissions, isAdmin: isAdminRole(user.role) };
}

export class QuoterError extends Error {}

/** Para acciones: tira QuoterError con un texto para mostrar. */
export async function requireQuoter(): Promise<QuoterContext> {
  const ctx = await getQuoterContext();
  if (!ctx) throw new QuoterError("Tu usuario no tiene habilitado el Cotizador. Pedíselo a un administrador.");
  return ctx;
}

/** Solo administradores (aprobar descuentos, configuración). */
export async function requireQuoterAdmin(): Promise<QuoterContext> {
  const sessionUser = await getSessionUser().catch(() => null);
  if (!sessionUser || !isAdminRole(sessionUser.role)) throw new QuoterError("Solo un administrador puede hacer esto.");
  const { user, permissions } = await getCurrentPermissions();
  return { user, permissions, isAdmin: true };
}
