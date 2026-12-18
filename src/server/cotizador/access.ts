/**
 * Quién usa el Cotizador: equipo SOUNDTEC con el permiso «Usar el Cotizador»
 * y que vea precios de venta. Con «Ver como» un cliente no aparece (la sesión
 * ya es la del cliente). Los admins ven todas las cotizaciones y aprueban
 * los pedidos de descuento. Quien tiene un rol que supervisa a otros («Jefe
 * de ventas» → «Vendedor») ve y gestiona también las de ellos.
 */
import { getCurrentPermissions, getImpersonation, getSessionUser } from "@/lib/auth-helpers";
import { isAdminRole, isPanelRole, permissionsHave, type Permissions } from "@/lib/permissions";
import { quoterAllowed } from "@/lib/cotizador/core";
import type { CurrentUser } from "@/lib/auth-helpers";
import { supervisedUserIds } from "@/server/supervision";

export interface QuoterContext {
  user: CurrentUser;
  permissions: Permissions;
  isAdmin: boolean;
  /** «Ver como»: se ven las cotizaciones del usuario visto, sin poder cambiar nada. */
  readOnly: boolean;
  /** «Ver las cotizaciones de todos»: puede abrir (sin cambiar) las de otros vendedores. */
  viewAll: boolean;
  /** Usuarios que supervisa por su rol («Supervisa a»): ve y gestiona sus cotizaciones. Vacío para admins (ya ven todo). */
  supervisedIds: string[];
}

/** Para pantallas y la barra del portal: null si no corresponde (nunca redirige). */
export async function getQuoterContext(): Promise<QuoterContext | null> {
  const sessionUser = await getSessionUser().catch(() => null);
  if (!sessionUser || !isPanelRole(sessionUser.role)) return null;
  const { user, permissions } = await getCurrentPermissions();
  if (!quoterAllowed(user, permissions)) return null;
  const viewing = await getImpersonation().catch(() => null);
  const supervisedIds = await supervisedUserIds(user, permissions);
  return { user, permissions, isAdmin: isAdminRole(user.role), readOnly: Boolean(viewing), viewAll: permissionsHave(permissions, "quotes.view_all"), supervisedIds };
}

export class QuoterError extends Error {}

/** Para acciones: tira QuoterError con un texto para mostrar. */
export async function requireQuoter(): Promise<QuoterContext> {
  const ctx = await getQuoterContext();
  if (!ctx) throw new QuoterError("Tu usuario no tiene habilitado el Cotizador. Pedíselo a un administrador.");
  if (ctx.readOnly) throw new QuoterError("Estás viendo como otro usuario: las cotizaciones son solo lectura.");
  return ctx;
}

/** Solo administradores (aprobar descuentos, configuración). */
export async function requireQuoterAdmin(): Promise<QuoterContext> {
  const sessionUser = await getSessionUser().catch(() => null);
  if (!sessionUser || !isAdminRole(sessionUser.role)) throw new QuoterError("Solo un administrador puede hacer esto.");
  const { user, permissions } = await getCurrentPermissions();
  if (await getImpersonation().catch(() => null)) throw new QuoterError("Estás viendo como otro usuario: solo lectura.");
  return { user, permissions, isAdmin: true, readOnly: false, viewAll: true, supervisedIds: [] };
}
