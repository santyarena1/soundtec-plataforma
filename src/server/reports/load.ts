/**
 * Datos de Reportes (pantalla y resumen por mail). Todo sale de lo que el
 * sistema ya registra: corridas de sincronización (SyncRun / SyncStagedProduct),
 * búsquedas y vistas del catálogo, favoritos, solicitudes de cuenta,
 * cotizaciones, pedidos, revisiones de precio y MailLog. Cada bloque se carga
 * por separado: si uno falla, los demás siguen. Caché corta en memoria.
 */
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { classifyStockMoves, groupPendingNew, REPORT_TOP, summarizeCostChanges, type CostRow, type DetectionRun, type StockRow } from "@/lib/reports/aggregate";
import type { CatalogReport, ClientsReport, HealthReport, PricesReport, ReportData, SalesReport, SearchTerm } from "@/lib/reports/types";
import { channelLabel } from "@/lib/sync-sources";
import { friendlySyncError } from "@/lib/sync-run-summary";
import { readStoredDetection } from "@/services/sync/new-detection";
import { loadSyncStatus } from "@/server/dashboard/sync-status";
import { quoteScope, seesQuotes, type DashboardViewer } from "@/server/dashboard/viewer";

export type ReportRange = { from: Date; to: Date; label: string };

const CACHE_TTL_MS = 2 * 60 * 1000;
const cache = new Map<string, { at: number; data: ReportData }>();

async function safe<T>(name: string, fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn();
  } catch (error) {
    console.error(`[reportes] no se pudo cargar ${name}`, error);
    return null;
  }
}

const num = (v: unknown) => Number(v ?? 0);

// ── Catálogo de proveedores ──────────────────────────────────────────────────

/** Última corrida de cada fuente que guardó «nuevos detectados» (más las recientes, para el aviso inmediato). */
export async function loadDetectionRuns(since?: Date): Promise<DetectionRun[]> {
  const rows = since
    ? await prisma.$queryRaw<Array<{ id: string; source: string; startedAt: Date; nd: unknown }>>`
        SELECT id, source::text AS source, "startedAt", stats->'newDetected' AS nd
        FROM "SyncRun"
        WHERE stats->'newDetected' IS NOT NULL AND "startedAt" >= ${since}
        ORDER BY "startedAt" DESC
        LIMIT 50
      `
    : await prisma.$queryRaw<Array<{ id: string; source: string; startedAt: Date; nd: unknown }>>`
        SELECT DISTINCT ON (source) id, source::text AS source, "startedAt", stats->'newDetected' AS nd
        FROM "SyncRun"
        WHERE stats->'newDetected' IS NOT NULL
        ORDER BY source, "startedAt" DESC
      `;
  return rows.map((r) => ({
    runId: r.id,
    source: r.source,
    sourceLabel: channelLabel(r.source),
    startedAt: r.startedAt,
    detection: readStoredDetection({ newDetected: r.nd }),
  }));
}

type ChangeRow = { productId: string; name: string; sku: string | null; brand: string | null; field: string; fromValue: string | null; toValue: string | null; at: Date };

async function loadCatalog(range: ReportRange, now: Date): Promise<CatalogReport> {
  const runs = await prisma.syncRun.findMany({
    where: { startedAt: { gte: range.from, lt: range.to } },
    select: { id: true, source: true, status: true, mode: true, errors: true, error: true, startedAt: true, rolledBackAt: true, stats: true },
    orderBy: { startedAt: "desc" },
  });
  const appliedIds = runs.filter((r) => r.mode === "apply" && !r.rolledBackAt).map((r) => r.id);
  const period = { gte: range.from, lt: range.to };

  const [detection, createdTotal, bySync, recent, changes, content, status] = await Promise.all([
    loadDetectionRuns(),
    prisma.product.count({ where: { createdAt: period } }),
    appliedIds.length ? prisma.syncStagedProduct.count({ where: { syncRunId: { in: appliedIds }, action: "create", status: "applied" } }) : Promise.resolve(0),
    prisma.product.findMany({
      where: { createdAt: period },
      orderBy: { createdAt: "desc" },
      take: REPORT_TOP,
      select: { id: true, normalizedName: true, internalSku: true, createdAt: true, brand: { select: { name: true } } },
    }),
    appliedIds.length
      ? prisma.$queryRaw<ChangeRow[]>`
          SELECT sp."productId", p."normalizedName" AS name, p."internalSku" AS sku, b.name AS brand,
                 ch->>'field' AS field, ch->>'from' AS "fromValue", ch->>'to' AS "toValue", sp."createdAt" AS at
          FROM "SyncStagedProduct" sp
          JOIN "Product" p ON p.id = sp."productId"
          LEFT JOIN "Brand" b ON b.id = p."brandId"
          CROSS JOIN LATERAL jsonb_array_elements(COALESCE(sp."diffJson"->'changes', '[]'::jsonb)) ch
          WHERE sp."syncRunId" = ANY(${appliedIds}) AND sp.status = 'applied' AND sp.action = 'update'
            AND ch->>'field' IN ('baseCostUsd', 'stockStatus')
        `
      : Promise.resolve([] as ChangeRow[]),
    appliedIds.length
      ? prisma.$queryRaw<Array<{ photos: bigint; sheets: bigint }>>`
          SELECT COUNT(DISTINCT sp."productId") FILTER (WHERE ch->>'field' = 'images') AS photos,
                 COUNT(DISTINCT sp."productId") FILTER (
                   WHERE ch->>'field' <> 'images' AND ch->>'field' NOT LIKE 'rel%'
                     AND ch->>'field' !~* '(price|cost|stock|availab|msrp|mup|lead)'
                 ) AS sheets
          FROM "SyncStagedProduct" sp
          CROSS JOIN LATERAL jsonb_array_elements(COALESCE(sp."diffJson"->'changes', '[]'::jsonb)) ch
          WHERE sp."syncRunId" = ANY(${appliedIds}) AND sp.status = 'applied' AND sp.action = 'update'
        `
      : Promise.resolve([{ photos: BigInt(0), sheets: BigInt(0) }]),
    safe("estado de sincronizaciones", () => loadSyncStatus(now)),
  ]);

  const ref = (r: ChangeRow) => ({ productId: r.productId, name: r.name, sku: r.sku, brand: r.brand });
  const costRows: CostRow[] = changes.filter((r) => r.field === "baseCostUsd").map((r) => ({ ...ref(r), from: Number(r.fromValue), to: Number(r.toValue), at: r.at }));
  const stockRows: StockRow[] = changes.filter((r) => r.field === "stockStatus").map((r) => ({ ...ref(r), from: r.fromValue, to: r.toValue, at: r.at }));
  const pendingNew = groupPendingNew(detection);

  return {
    pendingNew,
    pendingNewTotal: pendingNew.reduce((sum, g) => sum + g.count, 0),
    created: {
      total: createdTotal,
      bySync,
      recent: recent.map((p) => ({ productId: p.id, name: p.normalizedName, sku: p.internalSku, brand: p.brand?.name ?? null, at: p.createdAt })),
    },
    priceChanges: summarizeCostChanges(costRows),
    stock: classifyStockMoves(stockRows),
    content: { photos: num(content[0]?.photos), sheets: num(content[0]?.sheets) },
    syncProblems: runs
      .filter((r) => r.status === "FAILED" || r.errors > 0)
      .slice(0, REPORT_TOP)
      .map((r) => ({ runId: r.id, label: channelLabel(r.source, r.stats), at: r.startedAt, status: r.status, errors: r.errors, error: friendlySyncError(r.error) })),
    lateSources: (status ?? [])
      .filter((s) => s.needsAttention)
      .map((s) => ({ label: s.label, state: s.health.label, detail: s.health.detail ?? null, lastAppliedAt: s.lastAppliedAt })),
  };
}

// ── Precios ──────────────────────────────────────────────────────────────────

async function loadPrices(range: ReportRange): Promise<PricesReport> {
  const [pendingReviews, pendingList, appliedReviews, zeroCost] = await Promise.all([
    prisma.priceReview.count({ where: { status: "PENDING" } }),
    prisma.priceReview.findMany({ where: { status: "PENDING" }, orderBy: { createdAt: "asc" }, take: 5, select: { id: true, title: true, createdAt: true, affectedProducts: true } }),
    prisma.priceReview.count({ where: { status: "APPLIED", decidedAt: { gte: range.from, lt: range.to } } }),
    prisma.product.count({ where: { isActive: true, requiresQuote: false, baseCostUsd: { lte: 0 } } }),
  ]);
  return { pendingReviews, oldestPendingAt: pendingList[0]?.createdAt ?? null, pendingList, appliedReviews, zeroCost };
}

// ── Clientes y portal ────────────────────────────────────────────────────────

type TermRow = { query: string; n: bigint; visitors: bigint };
const toTerms = (rows: TermRow[]): SearchTerm[] => rows.map((r) => ({ query: r.query, count: num(r.n), visitors: num(r.visitors) }));

async function loadClients(viewer: DashboardViewer, range: ReportRange): Promise<ClientsReport> {
  const { from, to } = range;
  const seesRequests = viewer.isAdmin || viewer.can("account_requests.review");
  const [requests, activated, topClients, noResults, noResultsTotal, topSearches, searchesTotal, viewed, favCount, favTop] = await Promise.all([
    seesRequests
      ? Promise.all([
          prisma.accountRequest.count({ where: { status: "PENDING" } }),
          prisma.accountRequest.findMany({
            where: { status: "PENDING" },
            orderBy: { createdAt: "asc" },
            take: REPORT_TOP,
            select: { id: true, company: true, fullName: true, createdAt: true, origin: true },
          }),
          prisma.accountRequest.count({ where: { status: "APPROVED", reviewedAt: { gte: from, lt: to } } }),
          prisma.accountRequest.count({ where: { status: "REJECTED", reviewedAt: { gte: from, lt: to } } }),
        ]).then(([pending, oldest, approved, rejected]) => ({ pending, oldest, approved, rejected }))
      : Promise.resolve(null),
    prisma.accountActivationToken.count({ where: { usedAt: { gte: from, lt: to } } }),
    viewer.clientsAll
      ? prisma.$queryRaw<Array<{ clientId: string; company: string; views: bigint; searches: bigint; favorites: bigint }>>`
          WITH v AS (
            SELECT u."clientId", COUNT(*) AS n FROM "ProductView" pv
            JOIN "User" u ON u.id = substring(pv."visitorKey" from 3)
            WHERE pv."createdAt" >= ${from} AND pv."createdAt" < ${to} AND pv."visitorKey" LIKE 'u:%' AND u.role = 'CLIENT' AND u."clientId" IS NOT NULL
            GROUP BY u."clientId"
          ), s AS (
            SELECT "clientId", COUNT(*) AS n FROM "CatalogSearch"
            WHERE "createdAt" >= ${from} AND "createdAt" < ${to} AND "clientId" IS NOT NULL
            GROUP BY "clientId"
          ), f AS (
            SELECT u."clientId", COUNT(*) AS n FROM "WishlistItem" wi
            JOIN "Wishlist" w ON w.id = wi."wishlistId" JOIN "User" u ON u.id = w."userId"
            WHERE wi."createdAt" >= ${from} AND wi."createdAt" < ${to} AND u.role = 'CLIENT' AND u."clientId" IS NOT NULL
            GROUP BY u."clientId"
          )
          SELECT c.id AS "clientId", c."companyName" AS company, COALESCE(v.n, 0) AS views, COALESCE(s.n, 0) AS searches, COALESCE(f.n, 0) AS favorites
          FROM "Client" c
          LEFT JOIN v ON v."clientId" = c.id LEFT JOIN s ON s."clientId" = c.id LEFT JOIN f ON f."clientId" = c.id
          WHERE COALESCE(v.n, 0) + COALESCE(s.n, 0) + COALESCE(f.n, 0) > 0
          ORDER BY COALESCE(v.n, 0) + 2 * COALESCE(s.n, 0) + 3 * COALESCE(f.n, 0) DESC
          LIMIT ${REPORT_TOP}
        `
      : Promise.resolve(null),
    prisma.$queryRaw<TermRow[]>`
      SELECT query, COUNT(*) AS n, COUNT(DISTINCT "visitorKey") AS visitors FROM "CatalogSearch"
      WHERE "createdAt" >= ${from} AND "createdAt" < ${to} AND results = 0
      GROUP BY query ORDER BY COUNT(DISTINCT "visitorKey") DESC, COUNT(*) DESC, query LIMIT 12
    `,
    prisma.catalogSearch.count({ where: { createdAt: { gte: from, lt: to }, results: 0 } }),
    prisma.$queryRaw<TermRow[]>`
      SELECT query, COUNT(*) AS n, COUNT(DISTINCT "visitorKey") AS visitors FROM "CatalogSearch"
      WHERE "createdAt" >= ${from} AND "createdAt" < ${to} AND results > 0
      GROUP BY query ORDER BY COUNT(DISTINCT "visitorKey") DESC, COUNT(*) DESC, query LIMIT ${REPORT_TOP}
    `,
    prisma.catalogSearch.count({ where: { createdAt: { gte: from, lt: to } } }),
    prisma.$queryRaw<Array<{ productId: string; name: string; sku: string | null; brand: string | null; visitors: bigint }>>`
      SELECT pv."productId", p."normalizedName" AS name, p."internalSku" AS sku, b.name AS brand, COUNT(DISTINCT pv."visitorKey") AS visitors
      FROM "ProductView" pv JOIN "Product" p ON p.id = pv."productId" LEFT JOIN "Brand" b ON b.id = p."brandId"
      WHERE pv."createdAt" >= ${from} AND pv."createdAt" < ${to}
      GROUP BY pv."productId", p."normalizedName", p."internalSku", b.name
      ORDER BY visitors DESC LIMIT ${REPORT_TOP}
    `,
    prisma.wishlistItem.count({ where: { createdAt: { gte: from, lt: to } } }),
    prisma.$queryRaw<Array<{ productId: string; name: string; sku: string | null; brand: string | null; n: bigint }>>`
      SELECT wi."productId", p."normalizedName" AS name, p."internalSku" AS sku, b.name AS brand, COUNT(*) AS n
      FROM "WishlistItem" wi JOIN "Product" p ON p.id = wi."productId" LEFT JOIN "Brand" b ON b.id = p."brandId"
      WHERE wi."createdAt" >= ${from} AND wi."createdAt" < ${to}
      GROUP BY wi."productId", p."normalizedName", p."internalSku", b.name
      ORDER BY n DESC LIMIT 5
    `,
  ]);
  return {
    requests,
    activated,
    topClients: topClients
      ? topClients.map((c) => {
          const views = num(c.views);
          const searches = num(c.searches);
          const favorites = num(c.favorites);
          return { clientId: c.clientId, company: c.company, views, searches, favorites, score: views + 2 * searches + 3 * favorites };
        })
      : null,
    noResults: toTerms(noResults),
    noResultsTotal,
    topSearches: toTerms(topSearches),
    searchesTotal,
    topViewed: viewed.map((v) => ({ productId: v.productId, name: v.name, sku: v.sku, brand: v.brand, visitors: num(v.visitors) })),
    favorites: { count: favCount, top: favTop.map((f) => ({ productId: f.productId, name: f.name, sku: f.sku, brand: f.brand, count: num(f.n) })) },
  };
}

// ── Ventas ───────────────────────────────────────────────────────────────────

async function loadSales(viewer: DashboardViewer, range: ReportRange): Promise<SalesReport> {
  const scope = quoteScope(viewer);
  const period = { gte: range.from, lt: range.to };
  const seesRequests = viewer.isAdmin || viewer.can("requests.view");
  const requestWhere: Prisma.CustomerRequestWhereInput = { status: { not: "DRAFT" }, createdAt: period };
  const [created, issued, byType, waiting] = await Promise.all([
    prisma.quote.groupBy({ by: ["ownerId"], where: { ...scope, version: 1, createdAt: period }, _count: { _all: true } }),
    prisma.quote.groupBy({ by: ["ownerId"], where: { ...scope, issuedAt: period }, _count: { _all: true } }),
    seesRequests ? prisma.customerRequest.groupBy({ by: ["type"], where: requestWhere, _count: { _all: true } }) : Promise.resolve([]),
    seesRequests ? prisma.customerRequest.count({ where: { status: { in: ["SENT", "IN_REVIEW"] } } }) : Promise.resolve(0),
  ]);
  const ids = Array.from(new Set([...created, ...issued].map((r) => r.ownerId)));
  const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
  const count = (list: Array<{ ownerId: string; _count: { _all: number } }>, id: string) => list.find((r) => r.ownerId === id)?._count._all ?? 0;
  const typeCount = (type: string) => byType.find((r) => r.type === type)?._count._all ?? 0;
  const bySeller = ids
    .map((id) => ({ userId: id, name: users.find((u) => u.id === id)?.name || "Sin nombre", created: count(created, id), issued: count(issued, id) }))
    .sort((a, b) => b.issued - a.issued || b.created - a.created || a.name.localeCompare(b.name));
  return {
    all: viewer.quotesAll,
    bySeller,
    created: bySeller.reduce((s, v) => s + v.created, 0),
    issued: bySeller.reduce((s, v) => s + v.issued, 0),
    requests: {
      total: byType.reduce((s, r) => s + r._count._all, 0),
      orders: typeCount("ORDER"),
      quotes: typeCount("QUOTE"),
      consultations: typeCount("CONSULTATION"),
      waiting,
    },
  };
}

// ── Salud ────────────────────────────────────────────────────────────────────

async function loadHealth(range: ReportRange): Promise<HealthReport> {
  const failedWhere = { status: "FAILED", createdAt: { gte: range.from, lt: range.to } };
  const [mailFailed, recent, mailQueued] = await Promise.all([
    prisma.mailLog.count({ where: failedWhere }),
    prisma.mailLog.findMany({ where: failedWhere, orderBy: { createdAt: "desc" }, take: 5, select: { id: true, kind: true, to: true, subject: true, error: true, createdAt: true } }),
    prisma.mailLog.count({ where: { status: "QUEUED" } }),
  ]);
  return { mailFailed, mailFailedRecent: recent.map((m) => ({ id: m.id, kind: m.kind, to: m.to, subject: m.subject, error: m.error, at: m.createdAt })), mailQueued };
}

// ── Todo junto ───────────────────────────────────────────────────────────────

function viewerKey(viewer: DashboardViewer): string {
  const flags = [viewer.isAdmin, viewer.seesCosts, viewer.clientsAll, viewer.quotesAll, viewer.can("account_requests.review"), viewer.can("requests.view"), seesQuotes(viewer)];
  return `${viewer.quotesAll ? "all" : viewer.userId}|${flags.map((f) => (f ? 1 : 0)).join("")}`;
}

export async function loadReport(viewer: DashboardViewer, range: ReportRange, options: { now?: Date; fresh?: boolean; cacheKey?: string } = {}): Promise<ReportData> {
  const now = options.now ?? new Date();
  const key = options.cacheKey ? `${options.cacheKey}|${viewerKey(viewer)}` : null;
  const hit = key && !options.fresh ? cache.get(key) : undefined;
  if (hit && now.getTime() - hit.at < CACHE_TTL_MS) return hit.data;

  const [catalog, prices, clients, sales, health] = await Promise.all([
    viewer.isAdmin ? safe("catálogo", () => loadCatalog(range, now)) : Promise.resolve(null),
    viewer.seesCosts ? safe("precios", () => loadPrices(range)) : Promise.resolve(null),
    safe("clientes", () => loadClients(viewer, range)),
    seesQuotes(viewer) ? safe("ventas", () => loadSales(viewer, range)) : Promise.resolve(null),
    viewer.isAdmin ? safe("salud", () => loadHealth(range)) : Promise.resolve(null),
  ]);
  const data: ReportData = { generatedAt: now, period: { from: range.from, to: range.to, label: range.label }, catalog, prices, clients, sales, health };
  if (key) {
    if (cache.size > 50) cache.clear();
    cache.set(key, { at: now.getTime(), data });
  }
  return data;
}

/** Quien mira el resumen por mail: todo, como un administrador. */
export function systemViewer(): DashboardViewer {
  return {
    userId: "system",
    firstName: "equipo",
    isAdmin: true,
    can: () => true,
    seesCosts: true,
    seesSalePrices: true,
    quotesAll: true,
    clientsAll: true,
    seesClients: true,
  };
}
