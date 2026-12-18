/**
 * «Supervisa a» (ej. «Jefe de ventas» supervisa a «Vendedor»): quien tiene un
 * rol que supervisa a otros ve, además de lo suyo, lo de los usuarios del
 * equipo con esos roles. Nunca ve para arriba: los administradores no entran
 * en la lista, y tampoco él mismo ni los roles que no supervisa (otro jefe).
 * Los administradores ya ven todo, así que para ellos la lista queda vacía.
 *
 * Lógica pura (sin base) para poder probarla; la consulta vive en
 * src/server/supervision.ts.
 */
import { isAdminRole, type Permissions } from "@/lib/permissions";

export interface SupervisionViewer {
  id: string;
  role: string;
}

export interface SupervisionCandidate {
  id: string;
  role: string;
  customRoleId: string | null;
}

/** Roles que supervisa (vacío para administradores: ya ven todo). */
export function supervisedRoleIds(viewer: SupervisionViewer, permissions: Pick<Permissions, "supervises"> | null | undefined): string[] {
  if (isAdminRole(viewer.role)) return [];
  return permissions?.supervises ?? [];
}

/** De una lista de usuarios, los que este usuario supervisa. */
export function supervisedUserIdsFrom(viewer: SupervisionViewer, roleIds: readonly string[], candidates: readonly SupervisionCandidate[]): string[] {
  if (isAdminRole(viewer.role) || !roleIds.length) return [];
  const roles = new Set(roleIds);
  return candidates.filter((c) => c.id !== viewer.id && c.role === "STAFF" && c.customRoleId !== null && roles.has(c.customRoleId)).map((c) => c.id);
}

/** ¿Algo de este dueño lo ve el usuario? (suyo o de alguien que supervisa). */
export function seesOwner(viewerId: string, supervisedIds: readonly string[], ownerId: string | null | undefined): boolean {
  if (!ownerId) return false;
  return ownerId === viewerId || supervisedIds.includes(ownerId);
}

/** Dueños visibles para filtros de listas: él mismo y los que supervisa. */
export function visibleOwnerIds(viewerId: string, supervisedIds: readonly string[]): string[] {
  return [viewerId, ...supervisedIds.filter((id) => id !== viewerId)];
}
