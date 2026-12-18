/**
 * Configuración del Cotizador (la cambia un admin): próximo número COTR,
 * días de validez por defecto y el texto de condiciones que arranca en cada
 * cotización. La numeración es propia: no comparte nada con las COT del admin.
 */
import { prisma } from "@/lib/prisma";
import { getSetting, setSetting } from "@/lib/settings";
import { DEFAULT_VALIDITY_DAYS, cotrSequence, formatCotrNumber } from "@/lib/cotizador/core";

const COUNTER_ID = "COTR";
const KEYS = {
  validityDays: "cotizador.validity_days",
  terms: "cotizador.terms",
} as const;

export const DEFAULT_TERMS = [
  "Precios en dólares estadounidenses (USD) + IVA.",
  "Forma de pago: transferencia o según lo acordado con tu vendedor.",
  "Plazo de entrega: a confirmar según stock al momento de la compra.",
  "Validez: hasta la fecha indicada en esta cotización. Pasada esa fecha los precios pueden cambiar.",
].join("\n");

export interface CotizadorSettings {
  nextNumber: number;
  validityDays: number;
  terms: string;
}

export async function getCotizadorSettings(): Promise<CotizadorSettings> {
  const [counter, days, terms] = await Promise.all([
    prisma.cotizadorCounter.findUnique({ where: { id: COUNTER_ID } }),
    getSetting(KEYS.validityDays, String(DEFAULT_VALIDITY_DAYS)),
    getSetting(KEYS.terms, DEFAULT_TERMS),
  ]);
  const n = Number(days);
  return {
    nextNumber: counter?.next ?? 1,
    validityDays: Number.isFinite(n) && n >= 1 ? Math.trunc(n) : DEFAULT_VALIDITY_DAYS,
    terms: terms.trim() ? terms : DEFAULT_TERMS,
  };
}

export async function saveCotizadorSettings(input: CotizadorSettings): Promise<{ ok: true } | { ok: false; error: string }> {
  const taken = await prisma.cotizadorQuote.findUnique({ where: { number: formatCotrNumber(input.nextNumber) }, select: { id: true } });
  if (taken) return { ok: false, error: `La ${formatCotrNumber(input.nextNumber)} ya existe. Elegí un número que no se haya usado.` };
  await prisma.cotizadorCounter.upsert({ where: { id: COUNTER_ID }, update: { next: input.nextNumber }, create: { id: COUNTER_ID, next: input.nextNumber } });
  await setSetting(KEYS.validityDays, String(input.validityDays), { description: "Cotizador: días de validez por defecto" });
  await setSetting(KEYS.terms, input.terms, { description: "Cotizador: condiciones por defecto" });
  return { ok: true };
}

/**
 * Próximo número, atómico (dos vendedores a la vez no se pisan). Si ese número
 * ya existe (alguien bajó el próximo número a mano), sigue al siguiente libre.
 */
export async function allocateCotrNumber(): Promise<string> {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const row = await prisma.cotizadorCounter.upsert({
      where: { id: COUNTER_ID },
      update: { next: { increment: 1 } },
      create: { id: COUNTER_ID, next: 2 },
    });
    const number = formatCotrNumber(row.next - 1);
    const exists = await prisma.cotizadorQuote.findUnique({ where: { number }, select: { id: true } });
    if (!exists) return number;
  }
  throw new Error("No se pudo asignar un número de cotización.");
}

/** El número más alto usado (para sugerir en la configuración). */
export async function highestUsedSequence(): Promise<number> {
  const rows = await prisma.cotizadorQuote.findMany({ select: { number: true }, orderBy: { createdAt: "desc" }, take: 200 });
  return rows.reduce((max, r) => Math.max(max, cotrSequence(r.number) ?? 0), 0);
}
