/** Códigos que el admin descartó de «nuevos detectados» (por fuente): no vuelven a aparecer. */

import { prisma } from "@/lib/prisma";
import { getSetting, setSetting } from "@/lib/settings";
import { normalizeCode } from "./new-detection";

const MAX_IGNORED = 2000;

function keyFor(slug: string): string {
  return `sync.ignored_new.${slug}`;
}

export async function getIgnoredNew(slug: string): Promise<string[]> {
  try {
    const parsed = JSON.parse(await getSetting(keyFor(slug), "[]")) as unknown;
    return Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === "string") : [];
  } catch {
    return [];
  }
}

export async function addIgnoredNew(slug: string, skus: string[]): Promise<void> {
  const current = await getIgnoredNew(slug);
  const merged = Array.from(new Set([...current, ...skus.map(normalizeCode).filter(Boolean)])).slice(-MAX_IGNORED);
  await setSetting(keyFor(slug), JSON.stringify(merged), { description: "Productos nuevos de la web del proveedor que se descartaron (no se ofrecen más)." });
}

/** Todos los códigos con los que un producto puede aparecer en la web de un proveedor. */
export async function loadExistingProductCodes(): Promise<string[]> {
  const rows = await prisma.product.findMany({
    select: { supplierSku: true, internalSku: true, modelNumber: true, normalizedName: true },
  });
  const codes: string[] = [];
  for (const row of rows) {
    for (const code of [row.supplierSku, row.internalSku, row.modelNumber, row.normalizedName]) {
      if (code && code.trim()) codes.push(code);
    }
  }
  return codes;
}
