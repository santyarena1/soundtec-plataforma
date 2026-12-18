/**
 * Rankings de actividad del portal: «Lo más buscado», «Búsquedas sin
 * resultados» y «Fichas más vistas». Los usan el inicio del panel y Reportes
 * (pantalla y mail), así los números son los mismos en todos lados.
 *
 * Cuenta todo el portal (catálogo público, portal, Soundtec AI, listas
 * compartidas y links de cotización) y a todos (clientes, equipo y
 * visitantes), con filtro por tipo de persona. Todo se agrega en la base: no
 * se traen filas sueltas.
 *
 * Filas viejas (antes del registro completo, sin `audience`): la audiencia se
 * deduce del usuario; las vistas de ficha anónimas sin cookie («ip:») se
 * descartan porque eran casi todas bots (ver TRACKING_COMPLETE_SINCE).
 */
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { isPartialPeriod, TRACKING_COMPLETE_SINCE, type Audience } from "@/lib/activity/audience";
import type { ActivityRankings, RankedSearch, RankedView } from "@/lib/activity/types";

export type { ActivityRankings, RankedSearch, RankedView };

export type RankingsInput = { from: Date; to: Date; audience: Audience | null; limit?: number };

/** Usuarios de prueba (dominio .test): nunca entran, ni en filas viejas. */
const NOT_QA = Prisma.sql`(u.email IS NULL OR u.email NOT ILIKE '%.test')`;
/** Audiencia de cada fila: la guardada o, en filas viejas, la del usuario. */
const AUDIENCE_SQL = (alias: string) =>
  Prisma.sql`COALESCE(${Prisma.raw(`${alias}."audience"`)}, CASE WHEN u.role = 'CLIENT' THEN 'client' WHEN u.role IS NOT NULL THEN 'staff' ELSE 'visitor' END)`;

const num = (v: unknown) => Number(v ?? 0);

type SearchRow = { query: string; n: bigint; people: bigint; last: Date; lastResults: number | null; surfaces: string[] | null; hasResults: boolean };
type ViewRow = { productId: string; name: string; sku: string | null; brand: string | null; n: bigint; people: bigint; last: Date; surfaces: string[] | null };

function toSearch(r: SearchRow): RankedSearch {
  return { query: r.query, count: num(r.n), people: num(r.people), lastAt: r.last, lastResults: num(r.lastResults), surfaces: (r.surfaces ?? []).filter(Boolean).sort() };
}

async function rankSearches({ from, to, audience, limit }: Required<RankingsInput>) {
  const audienceFilter = audience ? Prisma.sql`WHERE aud = ${audience}` : Prisma.empty;
  const base = Prisma.sql`
    WITH s AS (
      SELECT cs.query, cs.results, cs.surface, cs."visitorKey", cs."createdAt", ${AUDIENCE_SQL("cs")} AS aud
      FROM "CatalogSearch" cs
      LEFT JOIN "User" u ON u.id = cs."userId"
      WHERE cs."createdAt" >= ${from} AND cs."createdAt" < ${to} AND ${NOT_QA}
    ), f AS (SELECT * FROM s ${audienceFilter})`;
  const [rows, totals] = await Promise.all([
    // Cada término va a una sola lista según su última búsqueda: si hoy trae resultados, ya no es «sin resultados».
    prisma.$queryRaw<SearchRow[]>`
      ${base}, g AS (
        SELECT query, COUNT(*) AS n, COUNT(DISTINCT "visitorKey") AS people, MAX("createdAt") AS last,
               (array_agg(results ORDER BY "createdAt" DESC))[1] AS "lastResults",
               array_agg(DISTINCT surface) AS surfaces
        FROM f GROUP BY query
      ), r AS (
        SELECT g.*, ("lastResults" > 0) AS "hasResults",
               ROW_NUMBER() OVER (PARTITION BY ("lastResults" > 0) ORDER BY people DESC, n DESC, last DESC) AS rn
        FROM g
      )
      SELECT query, n, people, last, "lastResults", surfaces, "hasResults" FROM r WHERE rn <= ${limit}
      ORDER BY people DESC, n DESC, last DESC
    `,
    // «Sin resultados» con el mismo criterio que las listas: búsquedas de términos cuya última vez no trajo nada.
    prisma.$queryRaw<Array<{ n: bigint; zero: bigint; people: bigint }>>`
      ${base}, g AS (
        SELECT COUNT(*) AS n, (array_agg(results ORDER BY "createdAt" DESC))[1] AS "lastResults" FROM f GROUP BY query
      )
      SELECT (SELECT COUNT(*) FROM f) AS n,
             (SELECT COALESCE(SUM(n), 0) FROM g WHERE "lastResults" = 0) AS zero,
             (SELECT COUNT(DISTINCT "visitorKey") FROM f) AS people
    `,
  ]);
  return {
    searches: rows.filter((r) => r.hasResults).map(toSearch),
    zeroResults: rows.filter((r) => !r.hasResults).map(toSearch),
    totals: { searches: num(totals[0]?.n), zeroSearches: num(totals[0]?.zero), searchPeople: num(totals[0]?.people) },
  };
}

async function rankViews({ from, to, audience, limit }: Required<RankingsInput>) {
  const audienceFilter = audience ? Prisma.sql`WHERE aud = ${audience}` : Prisma.empty;
  const base = Prisma.sql`
    WITH v AS (
      SELECT pv."productId", pv."visitorKey", pv."createdAt", pv.surface, ${AUDIENCE_SQL("pv")} AS aud
      FROM "ProductView" pv
      LEFT JOIN "User" u ON pv."visitorKey" LIKE 'u:%' AND u.id = substring(pv."visitorKey" from 3)
      WHERE pv."createdAt" >= ${from} AND pv."createdAt" < ${to} AND ${NOT_QA}
        AND NOT (pv."audience" IS NULL AND pv."visitorKey" LIKE 'ip:%')
    ), f AS (SELECT * FROM v ${audienceFilter})`;
  const [rows, totals] = await Promise.all([
    prisma.$queryRaw<ViewRow[]>`
      ${base}, g AS (
        SELECT "productId", COUNT(*) AS n, COUNT(DISTINCT "visitorKey") AS people, MAX("createdAt") AS last,
               array_agg(DISTINCT surface) FILTER (WHERE surface IS NOT NULL) AS surfaces
        FROM f GROUP BY "productId"
        ORDER BY people DESC, n DESC, last DESC
        LIMIT ${limit}
      )
      SELECT g.*, p."normalizedName" AS name, p."internalSku" AS sku, b.name AS brand
      FROM g JOIN "Product" p ON p.id = g."productId" LEFT JOIN "Brand" b ON b.id = p."brandId"
      ORDER BY g.people DESC, g.n DESC, g.last DESC
    `,
    prisma.$queryRaw<Array<{ n: bigint; people: bigint }>>`
      ${base}
      SELECT COUNT(*) AS n, COUNT(DISTINCT "visitorKey") AS people FROM f
    `,
  ]);
  return {
    views: rows.map((r) => ({
      productId: r.productId,
      name: r.name,
      sku: r.sku,
      brand: r.brand,
      count: num(r.n),
      people: num(r.people),
      lastAt: r.last,
      surfaces: (r.surfaces ?? []).filter(Boolean).sort(),
    })),
    totals: { views: num(totals[0]?.n), viewPeople: num(totals[0]?.people) },
  };
}

const CACHE_TTL_MS = 60_000;
const cache = new Map<string, { at: number; data: ActivityRankings }>();

/** Rankings del período para un tipo de persona (null = todos). Caché de un minuto. */
export async function loadActivityRankings(input: RankingsInput): Promise<ActivityRankings> {
  const params = { ...input, limit: input.limit ?? 10 };
  // Períodos móviles: la clave redondea al minuto para que el caché sirva.
  const key = [Math.floor(params.from.getTime() / 60_000), Math.floor(params.to.getTime() / 60_000), params.audience ?? "all", params.limit].join("|");
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.data;
  const [s, v] = await Promise.all([rankSearches(params), rankViews(params)]);
  const data: ActivityRankings = {
    searches: s.searches,
    zeroResults: s.zeroResults,
    views: v.views,
    totals: { ...s.totals, ...v.totals },
    completeSince: isPartialPeriod(params.from) ? TRACKING_COMPLETE_SINCE : null,
  };
  if (cache.size > 40) cache.clear();
  cache.set(key, { at: Date.now(), data });
  return data;
}
