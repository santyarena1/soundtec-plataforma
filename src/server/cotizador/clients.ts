/**
 * Clientes del Cotizador: los del portal (Client) y los «rápidos» que se dan
 * de alta desde el Cotizador (CotizadorClient sin cuenta). Cada cliente del
 * portal que se cotiza tiene su copia enlazada, así todas las cotizaciones
 * apuntan a la misma tabla y los precios salen del cliente del portal.
 */
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { cuitVariants, formatCuit } from "@/lib/expo/cuit";
import { matchDuplicates, normalizeEmail, phoneDigits, type DuplicateReason } from "@/lib/cotizador/core";
import { seesAllClients } from "@/server/clients/access";
import type { QuoterContext } from "./access";

export interface ClientOption {
  kind: "portal" | "quick";
  id: string;
  name: string;
  detail: string | null;
  ownerName: string | null;
  mine: boolean;
}

async function userNames(ids: Array<string | null | undefined>): Promise<Map<string, string>> {
  const list = [...new Set(ids.filter((x): x is string => Boolean(x)))];
  if (!list.length) return new Map();
  const rows = await prisma.user.findMany({ where: { id: { in: list } }, select: { id: true, name: true } });
  return new Map(rows.map((u) => [u.id, u.name]));
}

const SEARCH_LIMIT = 25;

/**
 * Buscador de «¿Para quién es la cotización?». Primero los clientes del
 * vendedor; con texto busca en todos (los de otro vendedor dicen de quién son).
 */
export async function searchQuoterClients(ctx: QuoterContext, query: string): Promise<ClientOption[]> {
  const q = query.trim().slice(0, 80);
  const me = ctx.user.id;
  const digits = q.replace(/\D/g, "");
  const portalText: Prisma.ClientWhereInput[] = q
    ? [
        { companyName: { contains: q, mode: "insensitive" } },
        { tradeName: { contains: q, mode: "insensitive" } },
        { contactName: { contains: q, mode: "insensitive" } },
        { email: { contains: q, mode: "insensitive" } },
        ...(digits.length >= 5 ? [{ taxId: { contains: digits } }, { taxId: { in: cuitVariants(digits) } }] : []),
      ]
    : [];
  const quickText: Prisma.CotizadorClientWhereInput[] = q
    ? [
        { name: { contains: q, mode: "insensitive" } },
        { company: { contains: q, mode: "insensitive" } },
        { contactName: { contains: q, mode: "insensitive" } },
        { email: { contains: q, mode: "insensitive" } },
        ...(digits.length >= 5 ? [{ phoneDigits: { contains: digits } }, { taxId: { contains: q } }] : []),
      ]
    : [];
  // Sin texto: los propios. Con texto: todos (el vendedor puede cotizarle a cualquiera; queda registrado).
  const portalWhere: Prisma.ClientWhereInput = q ? { isActive: true, OR: portalText } : { isActive: true, ...(seesAllClients(ctx.permissions) && ctx.isAdmin ? {} : { ownerId: me }) };
  const quickWhere: Prisma.CotizadorClientWhereInput = q ? { linkedClientId: null, OR: quickText } : { linkedClientId: null, ownerId: me };
  const [portal, quick] = await Promise.all([
    prisma.client.findMany({
      where: portalWhere,
      select: { id: true, companyName: true, tradeName: true, taxId: true, contactName: true, ownerId: true },
      orderBy: [{ lastActivityAt: { sort: "desc", nulls: "last" } }, { companyName: "asc" }],
      take: 80,
    }),
    prisma.cotizadorClient.findMany({
      where: quickWhere,
      select: { id: true, name: true, company: true, email: true, whatsapp: true, ownerId: true },
      orderBy: { updatedAt: "desc" },
      take: 40,
    }),
  ]);
  const names = await userNames([...portal.map((c) => c.ownerId), ...quick.map((c) => c.ownerId)]);
  const rows: ClientOption[] = [
    ...portal.map((c) => ({
      kind: "portal" as const,
      id: c.id,
      name: c.companyName,
      detail: [c.tradeName && c.tradeName !== c.companyName ? c.tradeName : null, c.taxId ? `CUIT ${c.taxId}` : null].filter(Boolean).join(" · ") || null,
      ownerName: c.ownerId ? names.get(c.ownerId) ?? null : null,
      mine: c.ownerId === me,
    })),
    ...quick.map((c) => ({
      kind: "quick" as const,
      id: c.id,
      name: c.name,
      detail: [c.company && c.company !== c.name ? c.company : null, "Sin cuenta en el portal"].filter(Boolean).join(" · "),
      ownerName: c.ownerId ? names.get(c.ownerId) ?? null : null,
      mine: c.ownerId === me,
    })),
  ];
  // Los propios primero; después alfabético.
  rows.sort((a, b) => Number(b.mine) - Number(a.mine) || a.name.localeCompare(b.name, "es-AR", { sensitivity: "base" }));
  return rows.slice(0, SEARCH_LIMIT);
}

/** Copia enlazada de un cliente del portal (se crea la primera vez que se lo cotiza). */
export async function ensureLinkedClient(portalClientId: string, createdById: string) {
  const client = await prisma.client.findFirst({
    where: { id: portalClientId, isActive: true },
    select: { id: true, companyName: true, contactName: true, email: true, phone: true, taxId: true, ownerId: true },
  });
  if (!client) return null;
  const data = {
    name: client.companyName,
    contactName: client.contactName,
    email: normalizeEmail(client.email),
    whatsapp: client.phone,
    phoneDigits: phoneDigits(client.phone),
    taxId: client.taxId,
    ownerId: client.ownerId,
  };
  return prisma.cotizadorClient.upsert({
    where: { linkedClientId: client.id },
    update: data,
    create: { ...data, linkedClientId: client.id, createdById },
  });
}

export interface DuplicateMatch {
  kind: "portal" | "quick";
  id: string;
  name: string;
  ownerName: string | null;
  mine: boolean;
  reasons: DuplicateReason[];
}

/** Clientes que se parecen al nuevo (mismo CUIT, mail o teléfono), del portal y del Cotizador. */
export async function findDuplicateClients(ctx: QuoterContext, input: { email: string | null; whatsapp: string | null; taxId: string | null }): Promise<DuplicateMatch[]> {
  const email = normalizeEmail(input.email);
  const phone = phoneDigits(input.whatsapp);
  const cuitList = input.taxId ? cuitVariants(input.taxId) : [];
  const phoneTail = phone ? phone.slice(-8) : null;
  const portalOr: Prisma.ClientWhereInput[] = [
    ...(email ? [{ email: { equals: email, mode: "insensitive" as const } }] : []),
    ...(cuitList.length ? [{ taxId: { in: cuitList } }] : []),
    // Los teléfonos se guardan con guiones y espacios: se trae por los últimos 4 y se compara normalizado abajo.
    ...(phoneTail ? [{ phone: { contains: phoneTail.slice(-4) } }] : []),
  ];
  const quickOr: Prisma.CotizadorClientWhereInput[] = [
    ...(email ? [{ email }] : []),
    ...(cuitList.length ? [{ taxId: { in: cuitList } }] : []),
    ...(phone ? [{ phoneDigits: phone }] : []),
  ];
  if (!portalOr.length) return [];
  const [portal, quick] = await Promise.all([
    prisma.client.findMany({ where: { isActive: true, OR: portalOr }, select: { id: true, companyName: true, email: true, phone: true, taxId: true, ownerId: true }, take: 200 }),
    quickOr.length
      ? prisma.cotizadorClient.findMany({ where: { linkedClientId: null, OR: quickOr }, select: { id: true, name: true, email: true, whatsapp: true, taxId: true, ownerId: true }, take: 20 })
      : [],
  ]);
  const candidate = { email, whatsapp: input.whatsapp, taxId: input.taxId };
  const portalHits = matchDuplicates(candidate, portal.map((c) => ({ ...c, phone: c.phone })));
  const quickHits = matchDuplicates(candidate, quick.map((c) => ({ ...c, phone: c.whatsapp })));
  const names = await userNames([...portalHits.map((h) => h.row.ownerId), ...quickHits.map((h) => h.row.ownerId)]);
  return [
    ...portalHits.map((h) => ({ kind: "portal" as const, id: h.row.id, name: h.row.companyName, ownerName: h.row.ownerId ? names.get(h.row.ownerId) ?? null : null, mine: h.row.ownerId === ctx.user.id, reasons: h.reasons })),
    ...quickHits.map((h) => ({ kind: "quick" as const, id: h.row.id, name: h.row.name, ownerName: h.row.ownerId ? names.get(h.row.ownerId) ?? null : null, mine: h.row.ownerId === ctx.user.id, reasons: h.reasons })),
  ];
}

export async function createQuickClient(
  ctx: QuoterContext,
  input: { name: string; whatsapp: string | null; email: string | null; company: string | null; taxId: string | null; notes: string | null }
) {
  return prisma.cotizadorClient.create({
    data: {
      name: input.name,
      company: input.company,
      email: normalizeEmail(input.email),
      whatsapp: input.whatsapp,
      phoneDigits: phoneDigits(input.whatsapp),
      taxId: input.taxId ? formatCuit(input.taxId) : null,
      notes: input.notes,
      ownerId: ctx.user.id,
      createdById: ctx.user.id,
    },
  });
}

export { userNames };
