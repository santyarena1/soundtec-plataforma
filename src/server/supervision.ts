/**
 * Usuarios que supervisa el usuario actual (ver src/lib/supervision.ts).
 * Sin roles en «Supervisa a» no consulta la base. Se memoriza por pedido.
 */
import * as React from "react";
import { prisma } from "@/lib/prisma";
import type { Permissions } from "@/lib/permissions";
import { supervisedRoleIds, supervisedUserIdsFrom, type SupervisionViewer } from "@/lib/supervision";

/** Memoiza por pedido (React.cache de Next). Fuera de Next (scripts, tests) no existe: sin memo. */
const cache: <T extends (...args: never[]) => unknown>(fn: T) => T =
  (React as unknown as { cache?: <T>(fn: T) => T }).cache ?? ((fn) => fn);

const loadSupervised = cache(async (viewerId: string, viewerRole: string, roleKey: string): Promise<string[]> => {
  const roleIds = roleKey.split(",").filter(Boolean);
  const candidates = await prisma.user.findMany({
    where: { role: "STAFF", customRoleId: { in: roleIds }, id: { not: viewerId } },
    select: { id: true, role: true, customRoleId: true },
  });
  return supervisedUserIdsFrom({ id: viewerId, role: viewerRole }, roleIds, candidates);
});

/** Ids de los usuarios que supervisa (vacío si no supervisa a nadie o es administrador). */
export async function supervisedUserIds(viewer: SupervisionViewer, permissions: Pick<Permissions, "supervises"> | null | undefined): Promise<string[]> {
  const roleIds = supervisedRoleIds(viewer, permissions);
  if (!roleIds.length) return [];
  try {
    return await loadSupervised(viewer.id, viewer.role, [...roleIds].sort().join(","));
  } catch (error) {
    // Sin la lista, ve solo lo suyo (nunca de más).
    console.error("[supervision] no se pudieron leer los usuarios supervisados", error);
    return [];
  }
}
