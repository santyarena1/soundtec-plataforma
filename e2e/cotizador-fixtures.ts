/**
 * Datos de prueba del Cotizador en la rama de PRUEBA (nunca producción):
 * - «QA Hotel Cotizador S.A.»: cliente del vendedor QA, con 5 % general y 10 % en Crestron.
 * - «QA Estudio de Otro Vendedor»: cliente del admin QA, que no ve Atlona en el portal.
 * Idempotente: se puede correr las veces que haga falta.
 */
import type { PrismaClient } from "@prisma/client";

export const COTIZADOR_FIXTURES = {
  ownClient: "QA Hotel Cotizador S.A.",
  otherClient: "QA Estudio de Otro Vendedor",
  crestronBrandId: "cmpn7xrk70000gk0s2e82sixk",
  atlonaBrandId: "cmuvhs8z6000131bz42jbbze5",
} as const;

async function ensureClient(prisma: PrismaClient, input: { name: string; ownerId: string; email: string; phone: string; portalAccessJson?: object | null }) {
  const existing = await prisma.client.findFirst({ where: { companyName: input.name } });
  const data = { ownerId: input.ownerId, email: input.email, phone: input.phone, contactName: "Laura QA", isActive: true, portalAccessJson: (input.portalAccessJson ?? undefined) as never };
  return existing ? prisma.client.update({ where: { id: existing.id }, data }) : prisma.client.create({ data: { companyName: input.name, ...data } });
}

export async function ensureCotizadorFixtures(prisma: PrismaClient, ids: { sellerId: string; adminId: string }) {
  const own = await ensureClient(prisma, { name: COTIZADOR_FIXTURES.ownClient, ownerId: ids.sellerId, email: "qa-hotel@soundtec.test", phone: "11 5555-0101" });
  const groupId = `client-conditions:${own.id}`;
  await prisma.discountRule.deleteMany({ where: { groupId } });
  await prisma.discountRule.createMany({
    data: [
      { name: `${own.companyName} · 5% en todo el catálogo`, priority: 65, scopeType: "CLIENT", scopeId: null, clientId: own.id, discountPercent: 5, groupId },
      { name: `${own.companyName} · 10% en marca Crestron`, priority: 20, scopeType: "BRAND", scopeId: COTIZADOR_FIXTURES.crestronBrandId, clientId: own.id, discountPercent: 10, groupId },
    ],
  });
  const other = await ensureClient(prisma, {
    name: COTIZADOR_FIXTURES.otherClient,
    ownerId: ids.adminId,
    email: "qa-estudio@soundtec.test",
    phone: "11 5555-0202",
    portalAccessJson: {
      brands: { mode: "except", ids: [COTIZADOR_FIXTURES.atlonaBrandId], modes: { [COTIZADOR_FIXTURES.atlonaBrandId]: "hidden" }, rest: "hidden" },
      categories: { mode: "all", ids: [], modes: {}, rest: "hidden" },
      features: {},
    },
  });
  return { own, other };
}
