import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth-helpers";
import { loadRunDetail, parseRunQuery } from "@/server/sync/run-detail";
import { friendlySyncError } from "@/lib/sync-run-summary";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

/** Detalle de una corrida: productos afectados, qué cambió en cada uno y los nuevos detectados. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ runId: string }> }) {
  // Fuera del try: el redirect de «sin sesión» no se convierte en un 500.
  await requireAdmin();
  try {
    const { runId } = await ctx.params;
    const detail = await loadRunDetail(runId, parseRunQuery(req.nextUrl.searchParams));
    if (!detail) return NextResponse.json({ ok: false, error: "No encontré esa sincronización." }, { status: 404 });
    return NextResponse.json({ ok: true, ...detail, friendlyError: friendlySyncError(detail.run.error) });
  } catch (error) {
    console.error("[sync] detalle de corrida", error);
    return NextResponse.json({ ok: false, error: "No se pudo cargar el detalle de la sincronización." }, { status: 500 });
  }
}
