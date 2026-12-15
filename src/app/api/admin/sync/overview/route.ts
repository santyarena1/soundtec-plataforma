import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth-helpers";
import { loadSyncOverview } from "@/server/sync/overview";

export const dynamic = "force-dynamic";

/** Estado de cada fuente (última corrida, próxima, en curso, historial). */
export async function GET() {
  await requireAdmin();
  try {
    return NextResponse.json({ ok: true, channels: await loadSyncOverview() });
  } catch (error) {
    console.error("[sync] overview", error);
    return NextResponse.json({ ok: false, error: "No se pudo cargar el estado de las sincronizaciones." }, { status: 500 });
  }
}
