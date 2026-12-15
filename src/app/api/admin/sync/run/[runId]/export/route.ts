import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { loadRunRowsForExport, parseRunQuery } from "@/server/sync/run-detail";
import { readStoredDetection } from "@/services/sync/new-detection";
import { runCsv, type CsvRunRow } from "@/lib/sync-run-csv";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

const RESULT_LABELS: Record<string, string> = { create: "Creado", update: "Actualizado", noop: "Sin cambios" };

/** CSV del detalle de una corrida (con los filtros de la pantalla). */
export async function GET(req: NextRequest, ctx: { params: Promise<{ runId: string }> }) {
  await requireAdmin();
  try {
    const { runId } = await ctx.params;
    const run = await prisma.syncRun.findUnique({ where: { id: runId }, select: { id: true, source: true, startedAt: true, stats: true } });
    if (!run) return NextResponse.json({ ok: false, error: "No encontré esa sincronización." }, { status: 404 });
    const query = parseRunQuery(req.nextUrl.searchParams);
    const origin = req.nextUrl.origin;
    const rows: CsvRunRow[] = (await loadRunRowsForExport(runId, query)).map((row) => ({
      matchValue: row.matchValue,
      productName: row.productName,
      result: row.status === "error" ? "Con error" : row.status === "rolled_back" ? "Revertido" : RESULT_LABELS[row.action] ?? row.action,
      changes: row.changes,
      error: row.error,
      productUrl: row.productId ? `${origin}/admin/products/${row.productId}` : null,
    }));
    // Los nuevos detectados van al final (solo sin filtro de campo ni de resultado).
    if ((query.filter ?? "all") === "all" && !query.field) {
      const needle = query.q?.toLowerCase();
      for (const item of readStoredDetection(run.stats)?.items ?? []) {
        if (needle && !`${item.sku} ${item.name ?? ""}`.toLowerCase().includes(needle)) continue;
        rows.push({
          matchValue: item.sku,
          productName: item.name ?? null,
          result: item.status === "created" ? "Nuevo detectado (creado)" : item.status === "ignored" ? "Nuevo detectado (descartado)" : "Nuevo detectado (sin aprobar)",
          changes: [],
          error: null,
          productUrl: item.productId ? `${origin}/admin/products/${item.productId}` : item.url ?? null,
        });
      }
    }
    const date = run.startedAt.toISOString().slice(0, 10);
    return new NextResponse(runCsv(rows), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="sincronizacion-${run.source.toLowerCase()}-${date}.csv"`,
      },
    });
  } catch (error) {
    console.error("[sync] export de corrida", error);
    return NextResponse.json({ ok: false, error: "No se pudo armar el CSV." }, { status: 500 });
  }
}
