/**
 * Detalle de una corrida de sincronización: qué productos tocó y qué cambió en
 * cada uno, con búsqueda, filtros y paginado. Lo usan la pantalla de detalle y
 * el export CSV.
 */

import { Prisma, type SyncRun } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { readStoredDetection, type StoredDetection } from "@/services/sync/new-detection";
import { SYNC_DETAIL_RETENTION_DAYS } from "@/services/sync/retention";

export type RunFilter = "all" | "updated" | "created" | "noop" | "errors" | "price";

export const RUN_FILTERS: RunFilter[] = ["all", "updated", "created", "noop", "errors", "price"];

export interface RunDetailRow {
  id: string;
  matchValue: string;
  action: string;
  status: string;
  error: string | null;
  productId: string | null;
  productName: string | null;
  productActive: boolean | null;
  priceChanged: boolean;
  changes: Array<{ field: string; from: unknown; to: unknown }>;
}

export interface RunDetail {
  run: SyncRun;
  counts: Record<"all" | "updated" | "created" | "noop" | "errors" | "price", number>;
  fields: Array<{ field: string; count: number }>;
  rows: RunDetailRow[];
  totalRows: number;
  page: number;
  pageSize: number;
  detection: StoredDetection | null;
  canRollback: boolean;
  /** El detalle por producto se borra a los 60 días: queda solo el resumen. */
  detailExpired: boolean;
}

export interface RunQuery {
  filter?: RunFilter;
  q?: string;
  field?: string;
  page?: number;
  pageSize?: number;
}

function filterSql(filter: RunFilter): Prisma.Sql {
  switch (filter) {
    case "updated":
      return Prisma.sql`AND sp.action = 'update' AND sp.status <> 'error'`;
    case "created":
      return Prisma.sql`AND sp.action = 'create' AND sp.status <> 'error'`;
    case "noop":
      return Prisma.sql`AND sp.action = 'noop'`;
    case "errors":
      return Prisma.sql`AND sp.status = 'error'`;
    case "price":
      return Prisma.sql`AND (sp."diffJson"->>'priceChanged') = 'true' AND sp.status <> 'error'`;
    default:
      return Prisma.empty;
  }
}

function whereSql(runId: string, query: RunQuery): Prisma.Sql {
  const q = query.q?.trim();
  const like = q ? `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
  const field = query.field?.trim();
  return Prisma.sql`
    WHERE sp."syncRunId" = ${runId}
    ${filterSql(query.filter ?? "all")}
    ${like ? Prisma.sql`AND (sp."matchValue" ILIKE ${like} OR p."normalizedName" ILIKE ${like} OR p."originalName" ILIKE ${like})` : Prisma.empty}
    ${field ? Prisma.sql`AND COALESCE(sp."diffJson"->'changes', '[]'::jsonb) @> ${JSON.stringify([{ field }])}::jsonb` : Prisma.empty}
  `;
}

type RawRow = {
  id: string;
  matchValue: string;
  action: string;
  status: string;
  error: string | null;
  productId: string | null;
  diffJson: Prisma.JsonValue | null;
  normalizedJson: Prisma.JsonValue | null;
  productName: string | null;
  productActive: boolean | null;
};

function toRow(raw: RawRow): RunDetailRow {
  const diff = raw.diffJson && typeof raw.diffJson === "object" && !Array.isArray(raw.diffJson) ? (raw.diffJson as Record<string, unknown>) : {};
  const changes = Array.isArray(diff.changes)
    ? (diff.changes as unknown[]).filter((c): c is RunDetailRow["changes"][number] => !!c && typeof c === "object" && typeof (c as { field?: unknown }).field === "string")
    : [];
  const staged = raw.normalizedJson && typeof raw.normalizedJson === "object" && !Array.isArray(raw.normalizedJson) ? (raw.normalizedJson as Record<string, unknown>) : {};
  return {
    id: raw.id,
    matchValue: raw.matchValue,
    action: raw.action,
    status: raw.status,
    error: raw.error,
    productId: raw.productId,
    productName: raw.productName ?? (typeof staged.name === "string" ? staged.name : null),
    productActive: raw.productActive,
    priceChanged: diff.priceChanged === true,
    changes,
  };
}

async function selectRows(runId: string, query: RunQuery, limit: number, offset: number): Promise<RunDetailRow[]> {
  const rows = await prisma.$queryRaw<RawRow[]>`
    SELECT sp.id, sp."matchValue", sp.action, sp.status, sp.error, sp."productId", sp."diffJson", sp."normalizedJson",
           p."originalName" AS "productName", p."isActive" AS "productActive"
    FROM "SyncStagedProduct" sp
    LEFT JOIN "Product" p ON p.id = sp."productId"
    ${whereSql(runId, query)}
    ORDER BY CASE WHEN sp.status = 'error' THEN 0 WHEN sp.action = 'create' THEN 1 WHEN sp.action = 'update' THEN 2 ELSE 3 END, sp."matchValue"
    LIMIT ${limit} OFFSET ${offset}
  `;
  return rows.map(toRow);
}

export async function loadRunDetail(runId: string, query: RunQuery = {}): Promise<RunDetail | null> {
  const run = await prisma.syncRun.findUnique({ where: { id: runId } });
  if (!run) return null;
  const pageSize = Math.min(200, Math.max(10, Math.trunc(query.pageSize ?? 50)));
  const page = Math.max(1, Math.trunc(query.page ?? 1));

  const [countRows, fieldRows, totalRows, rows] = await Promise.all([
    prisma.$queryRaw<Array<{ all: number; updated: number; created: number; noop: number; errors: number; price: number }>>`
      SELECT count(*)::int AS "all",
             count(*) FILTER (WHERE action = 'update' AND status <> 'error')::int AS updated,
             count(*) FILTER (WHERE action = 'create' AND status <> 'error')::int AS created,
             count(*) FILTER (WHERE action = 'noop')::int AS noop,
             count(*) FILTER (WHERE status = 'error')::int AS errors,
             count(*) FILTER (WHERE ("diffJson"->>'priceChanged') = 'true' AND status <> 'error')::int AS price
      FROM "SyncStagedProduct" WHERE "syncRunId" = ${runId}
    `,
    prisma.$queryRaw<Array<{ field: string; count: number }>>`
      SELECT ch->>'field' AS field, count(*)::int AS count
      FROM "SyncStagedProduct" sp
      CROSS JOIN LATERAL jsonb_array_elements(COALESCE(sp."diffJson"->'changes', '[]'::jsonb)) ch
      WHERE sp."syncRunId" = ${runId} AND sp.action = 'update' AND sp.status <> 'error'
      GROUP BY 1 ORDER BY 2 DESC
    `,
    prisma.$queryRaw<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM "SyncStagedProduct" sp LEFT JOIN "Product" p ON p.id = sp."productId" ${whereSql(runId, query)}
    `,
    selectRows(runId, query, pageSize, (page - 1) * pageSize),
  ]);

  const counts = countRows[0] ?? { all: 0, updated: 0, created: 0, noop: 0, errors: 0, price: 0 };
  const ageDays = (Date.now() - run.startedAt.getTime()) / 86_400_000;
  const detailExpired = counts.all === 0 && run.processed > 0 && ageDays > SYNC_DETAIL_RETENTION_DAYS;
  return {
    run,
    counts,
    fields: fieldRows.filter((row) => row.field),
    rows,
    totalRows: totalRows[0]?.n ?? 0,
    page,
    pageSize,
    detection: readStoredDetection(run.stats),
    canRollback: run.mode === "apply" && run.status === "COMPLETED" && !run.rolledBackAt && counts.updated + counts.created > 0,
    detailExpired,
  };
}

/** Todas las filas (con tope) para el CSV, con los mismos filtros de la pantalla. */
export async function loadRunRowsForExport(runId: string, query: RunQuery, max = 20_000): Promise<RunDetailRow[]> {
  return selectRows(runId, query, max, 0);
}

export function parseRunQuery(params: URLSearchParams): RunQuery {
  const filter = params.get("filter") as RunFilter | null;
  return {
    filter: filter && RUN_FILTERS.includes(filter) ? filter : "all",
    q: params.get("q")?.slice(0, 120) || undefined,
    field: params.get("field")?.slice(0, 60) || undefined,
    page: Number(params.get("page")) || 1,
    pageSize: Number(params.get("pageSize")) || 50,
  };
}
