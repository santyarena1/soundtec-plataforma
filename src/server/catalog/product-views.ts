import { prisma } from "@/lib/prisma";
import { RELEVANCE_WINDOW_DAYS } from "@/lib/catalog-relevance";

// Las vistas las registra el navegador: ver src/server/activity/track.ts y /api/actividad.

/**
 * Visitantes únicos por producto en la ventana de relevancia (sin el equipo:
 * sus vistas cuentan en los rankings del panel, no para ordenar el catálogo), y el total
 * (suma de esos únicos) para decidir si ya hay datos suficientes.
 */
const VIEW_CACHE_MS = 60_000;
let viewCache: { at: number; data: { views: Map<string, number>; total: number } } | null = null;

export async function loadProductViewCounts(): Promise<{ views: Map<string, number>; total: number }> {
  if (viewCache && Date.now() - viewCache.at < VIEW_CACHE_MS) return viewCache.data;
  try {
    const since = new Date(Date.now() - RELEVANCE_WINDOW_DAYS * 86400000);
    const rows = await prisma.$queryRaw<Array<{ productId: string; visitors: bigint }>>`
      SELECT "productId", COUNT(DISTINCT "visitorKey") AS visitors
      FROM "ProductView"
      WHERE "createdAt" > ${since} AND ("audience" IS NULL OR "audience" <> 'staff')
      GROUP BY "productId"
    `;
    const views = new Map(rows.map((r) => [r.productId, Number(r.visitors)]));
    let total = 0;
    for (const count of views.values()) total += count;
    const data = { views, total };
    viewCache = { at: Date.now(), data };
    return data;
  } catch (error) {
    console.error("[catalog] no se pudieron leer las vistas de ficha", error);
    return { views: new Map(), total: 0 };
  }
}
