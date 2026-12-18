"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { requireStaff } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { ALL_SCOPES, PERMISSION_GROUPS, canSeeCosts, canSeeSalePrices, parsePermissions, parseSupervises, type PermissionScope, type Permissions } from "@/lib/permissions";

type Result = { ok: true; id: string } | { ok: false; error: string };

const PORTAL_SCOPES = new Set<string>(PERMISSION_GROUPS.filter((g) => g.portal).flatMap((g) => g.items.map((i) => i.scope)));

const roleSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(2, "Poné un nombre de al menos 2 letras.").max(80),
  description: z.string().trim().max(2000).optional().nullable(),
  /** STAFF = equipo interno (panel); CLIENT = usuarios del portal de un cliente. */
  baseSystemRole: z.enum(["STAFF", "CLIENT"]),
  permissions: z.object({
    scopes: z.array(z.string()).max(200),
    priceAccess: z.enum(["full", "sale", "none"]),
  }),
  /** «Supervisa a»: ids de otros roles del equipo. Sin el campo, se conserva lo que tenía. */
  supervises: z.array(z.string().min(1).max(64)).max(50).optional(),
  isActive: z.boolean().optional(),
});

const refresh = () => {
  revalidatePath("/admin/settings/roles");
  revalidatePath("/admin/users");
};

/**
 * Crea o edita un rol. Los permisos llegan como checkboxes (nunca JSON crudo).
 * Seguridad: nadie puede crear un rol con más permisos de los que tiene, y
 * solo quien ve costos puede dar acceso a costos.
 */
export async function upsertCustomRoleVisual(input: {
  id?: string;
  name: string;
  description?: string | null;
  baseSystemRole: "STAFF" | "CLIENT";
  permissions: { scopes: string[]; priceAccess: "full" | "sale" | "none" };
  supervises?: string[];
  isActive?: boolean;
}): Promise<Result> {
  const { permissions: actorPerms, isAdmin } = await requireStaff("roles.manage");
  const parsed = roleSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos." };
  const data = parsed.data;

  const valid = new Set<string>(ALL_SCOPES);
  const scopes = [...new Set(data.permissions.scopes)].filter((s) => valid.has(s)) as PermissionScope[];
  // Un rol de cliente solo lleva permisos del portal; uno del equipo, solo del panel.
  const cleanScopes = scopes.filter((s) => (data.baseSystemRole === "CLIENT" ? PORTAL_SCOPES.has(s) : !PORTAL_SCOPES.has(s)));
  if (!isAdmin) {
    const extra = cleanScopes.filter((s) => !actorPerms.scopes.includes(s));
    if (extra.length) return { ok: false, error: "No podés dar permisos que vos no tenés." };
    if (data.permissions.priceAccess === "full" && !canSeeCosts(actorPerms)) return { ok: false, error: "No podés dar acceso a costos." };
    if (data.permissions.priceAccess === "sale" && !canSeeSalePrices(actorPerms)) return { ok: false, error: "No podés dar acceso a precios de venta." };
  }
  const supervision = await cleanSupervises(data, actorPerms, isAdmin);
  if ("error" in supervision) return { ok: false, error: supervision.error };
  const permissions: Permissions = {
    scopes: cleanScopes,
    priceAccess: data.baseSystemRole === "CLIENT" ? "sale" : data.permissions.priceAccess,
    ...(supervision.ids.length ? { supervises: supervision.ids } : {}),
  };

  const existingName = await prisma.customRole.findFirst({
    where: { name: { equals: data.name, mode: "insensitive" }, ...(data.id ? { NOT: { id: data.id } } : {}) },
    select: { id: true },
  });
  if (existingName) return { ok: false, error: "Ya hay un rol con ese nombre." };

  const row = {
    name: data.name,
    description: data.description || null,
    baseSystemRole: data.baseSystemRole,
    permissionsJson: permissions as unknown as Prisma.InputJsonValue,
    isActive: data.isActive ?? true,
  };
  try {
    const saved = data.id
      ? await prisma.customRole.update({ where: { id: data.id }, data: row, select: { id: true } })
      : await prisma.customRole.create({ data: row, select: { id: true } });
    refresh();
    return { ok: true, id: saved.id };
  } catch (error) {
    console.error("[roles] no se pudo guardar", error);
    return { ok: false, error: "No se pudo guardar el rol." };
  }
}

/**
 * «Supervisa a» validado: solo roles del equipo que existen (no el mismo rol
 * ni uno de clientes). Quien no es admin solo puede poner roles que él mismo
 * supervisa. Sin el campo, al editar se conserva lo que el rol ya tenía.
 */
async function cleanSupervises(
  data: { id?: string; baseSystemRole: "STAFF" | "CLIENT"; supervises?: string[] },
  actorPerms: Permissions,
  isAdmin: boolean
): Promise<{ ids: string[] } | { error: string }> {
  if (data.baseSystemRole === "CLIENT") return { ids: [] };
  if (data.supervises === undefined) {
    if (!data.id) return { ids: [] };
    const current = await prisma.customRole.findUnique({ where: { id: data.id }, select: { permissionsJson: true } });
    return { ids: parsePermissions(current?.permissionsJson).supervises ?? [] };
  }
  const wanted = parseSupervises(data.supervises).filter((id) => id !== data.id);
  if (!wanted.length) return { ids: [] };
  const roles = await prisma.customRole.findMany({ where: { id: { in: wanted }, baseSystemRole: "STAFF" }, select: { id: true } });
  const ids = roles.map((r) => r.id);
  if (!isAdmin) {
    // Puede dejar lo que el rol ya tenía, y sumar solo roles que él mismo supervisa.
    const current = data.id ? await prisma.customRole.findUnique({ where: { id: data.id }, select: { permissionsJson: true } }) : null;
    const own = new Set([...(actorPerms.supervises ?? []), ...(parsePermissions(current?.permissionsJson).supervises ?? [])]);
    if (ids.some((id) => !own.has(id))) return { error: "Solo podés poner en «Supervisa a» roles que vos supervisás." };
  }
  return { ids };
}

/** Duplicar un rol para armar uno parecido. */
export async function duplicateCustomRole(id: string): Promise<Result> {
  const { permissions: actorPerms, isAdmin } = await requireStaff("roles.manage");
  const role = await prisma.customRole.findUnique({ where: { id } });
  if (!role) return { ok: false, error: "El rol no existe." };
  if (!isAdmin) {
    // Mismo control que al crear: no se copia un rol con más permisos que los propios.
    const perms = parsePermissions(role.permissionsJson as unknown);
    if (perms.fullAccess || perms.scopes.some((s) => !actorPerms.scopes.includes(s))) return { ok: false, error: "No podés copiar un rol con permisos que vos no tenés." };
    if ((perms.supervises ?? []).some((r) => !(actorPerms.supervises ?? []).includes(r))) return { ok: false, error: "No podés copiar un rol que supervisa a roles que vos no supervisás." };
    if (perms.priceAccess === "full" && !canSeeCosts(actorPerms)) return { ok: false, error: "No podés dar acceso a costos." };
    if (perms.priceAccess === "sale" && !canSeeSalePrices(actorPerms)) return { ok: false, error: "No podés dar acceso a precios de venta." };
  }
  let name = `${role.name} (copia)`;
  for (let i = 2; await prisma.customRole.findFirst({ where: { name }, select: { id: true } }); i++) name = `${role.name} (copia ${i})`;
  const copy = await prisma.customRole.create({
    data: {
      name,
      description: role.description,
      baseSystemRole: role.baseSystemRole,
      permissionsJson: (role.permissionsJson ?? Prisma.JsonNull) as Prisma.InputJsonValue,
    },
    select: { id: true },
  });
  refresh();
  return { ok: true, id: copy.id };
}

/**
 * Activar / desactivar. Un rol desactivado deja a sus usuarios del equipo
 * solo con el inicio del panel (no se borran permisos ni usuarios).
 */
export async function toggleCustomRoleActive(id: string): Promise<Result> {
  await requireStaff("roles.manage");
  const role = await prisma.customRole.findUnique({ where: { id }, select: { isActive: true } });
  if (!role) return { ok: false, error: "El rol no existe." };
  await prisma.customRole.update({ where: { id }, data: { isActive: !role.isActive } });
  refresh();
  return { ok: true, id };
}

/** Eliminar: solo si nadie lo usa. */
export async function deleteCustomRole(id: string): Promise<Result> {
  await requireStaff("roles.manage");
  const role = await prisma.customRole.findUnique({ where: { id }, select: { _count: { select: { users: true } } } });
  if (!role) return { ok: false, error: "El rol no existe." };
  if (role._count.users) return { ok: false, error: `Lo usan ${role._count.users} usuario(s). Asignales otro rol o desactivalo.` };
  await prisma.customRole.delete({ where: { id } });
  refresh();
  return { ok: true, id };
}
