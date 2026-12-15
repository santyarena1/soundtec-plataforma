/**
 * Panel: opciones para el editor de «Qué puede ver y usar», nombres para el
 * resumen y guardado con registro en la actividad del cliente.
 */
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { listCategoryTree, type CategoryNode } from "@/lib/category-tree";
import { resolveBrandGroups } from "@/lib/brand-layout";
import { loadBrandGroups } from "@/server/catalog/brand-layout";
import {
  describePortalAccessChange,
  parsePortalAccess,
  portalAccessToJson,
  summarizePortalAccess,
  type PortalAccess,
} from "@/lib/portal-access";

export interface PortalAccessBrandGroup {
  /** La principal del grupo (la que da nombre). */
  name: string;
  brandIds: string[];
}

export interface PortalAccessOptions {
  brands: Array<{ id: string; name: string }>;
  /** Grupos de Admin › Marcas con más de una marca (elegir el grupo suma sus submarcas). */
  brandGroups: PortalAccessBrandGroup[];
  categories: CategoryNode[];
}

/** Marcas (con sus grupos) y árbol de rubros para el editor. */
export async function loadPortalAccessOptions(): Promise<PortalAccessOptions> {
  const [brands, categories, layout] = await Promise.all([
    prisma.brand.findMany({ where: { isActive: true, hiddenFromCatalog: false }, orderBy: { name: "asc" }, select: { id: true, name: true, slug: true } }),
    listCategoryTree(),
    loadBrandGroups(),
  ]);
  const resolved = resolveBrandGroups(layout.config, brands, layout.knownBrandNames);
  const brandGroups = resolved.groups
    .map((group) => group.cells.flatMap((cell) => (cell.type === "brand" ? [cell.brand] : [])))
    .filter((members) => members.length > 1)
    .map((members) => ({ name: members[0].name, brandIds: members.map((b) => b.id) }));
  return { brands: brands.map(({ id, name }) => ({ id, name })), brandGroups, categories };
}

/** Nombres de las marcas y rubros elegidos (rubros con su camino). */
export async function portalAccessNames(access: PortalAccess): Promise<{ brands: Map<string, string>; categories: Map<string, string> }> {
  const [brands, categories] = await Promise.all([
    access.brands.ids.length ? prisma.brand.findMany({ where: { id: { in: access.brands.ids } }, select: { id: true, name: true } }) : [],
    access.categories.ids.length ? prisma.category.findMany({ where: { id: { in: access.categories.ids } }, select: { id: true, name: true } }) : [],
  ]);
  return {
    brands: new Map(brands.map((b) => [b.id, b.name])),
    categories: new Map(categories.map((c) => [c.id, titleCase(c.name)])),
  };
}

/** Los rubros de Tango vienen en mayúsculas: en el resumen se leen mejor así. */
function titleCase(value: string): string {
  if (value !== value.toUpperCase()) return value;
  return value.toLowerCase().replace(/(^|[\s/(-])(\p{L})/gu, (_, sep: string, ch: string) => sep + ch.toUpperCase());
}

/** Configuración y resumen legible de una empresa. */
export async function loadClientPortalAccessSummary(clientId: string): Promise<{ access: PortalAccess; summary: string }> {
  const row = await prisma.client.findUnique({ where: { id: clientId }, select: { portalAccessJson: true } });
  const access = parsePortalAccess(row?.portalAccessJson ?? null);
  return { access, summary: summarizePortalAccess(access, await portalAccessNames(access)) };
}

/** Rubros válidos: los ids que no existen se descartan sin error (rubro borrado entre que se abrió y se guardó). */
async function keepExisting(access: PortalAccess, db: Prisma.TransactionClient | typeof prisma): Promise<PortalAccess> {
  const [brands, categories] = await Promise.all([
    access.brands.ids.length ? db.brand.findMany({ where: { id: { in: access.brands.ids } }, select: { id: true } }) : [],
    access.categories.ids.length ? db.category.findMany({ where: { id: { in: access.categories.ids } }, select: { id: true } }) : [],
  ]);
  const brandIds = new Set(brands.map((b) => b.id));
  const categoryIds = new Set(categories.map((c) => c.id));
  const scope = (policy: PortalAccess["brands"], ok: Set<string>): PortalAccess["brands"] => {
    const ids = policy.ids.filter((id) => ok.has(id));
    if (!ids.length) return { mode: "all", ids: [], modes: {}, rest: "hidden" };
    return { ...policy, ids, modes: Object.fromEntries(Object.entries(policy.modes).filter(([id]) => ok.has(id))) };
  };
  return { ...access, brands: scope(access.brands, brandIds), categories: scope(access.categories, categoryIds) };
}

/**
 * Guarda la configuración de la empresa y deja el cambio en su actividad
 * (quién, cuándo, antes y después). Sin cambios reales no escribe nada.
 */
export async function savePortalAccess(
  db: Prisma.TransactionClient | typeof prisma,
  input: { clientId: string; access: PortalAccess; actorId: string; reason?: string }
): Promise<{ changed: boolean; summary: string }> {
  const current = await db.client.findUnique({ where: { id: input.clientId }, select: { portalAccessJson: true } });
  if (!current) throw new Error("Cliente inexistente");
  const before = parsePortalAccess(current.portalAccessJson ?? null);
  const after = await keepExisting(input.access, db);
  const names = await portalAccessNames({ ...after, brands: { ...after.brands, ids: [...after.brands.ids, ...before.brands.ids] }, categories: { ...after.categories, ids: [...after.categories.ids, ...before.categories.ids] } });
  const summary = summarizePortalAccess(after, names);
  const json = portalAccessToJson(after);
  if (JSON.stringify(portalAccessToJson(before)) === JSON.stringify(json)) return { changed: false, summary };
  await db.client.update({ where: { id: input.clientId }, data: { portalAccessJson: json === null ? Prisma.DbNull : json } });
  await db.clientActivity.create({
    data: {
      clientId: input.clientId,
      kind: "SYSTEM",
      title: input.reason ?? "Cambió qué puede ver y usar en el portal",
      body: describePortalAccessChange(before, after, names),
      createdById: input.actorId,
      referenceType: "portal_access",
    },
  });
  return { changed: true, summary };
}
