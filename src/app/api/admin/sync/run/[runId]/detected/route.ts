import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth-helpers";
import { createDetectedProducts, ignoreDetectedProducts } from "@/services/sync/approve-new";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  action: z.enum(["create", "ignore"]),
  skus: z.array(z.string().trim().min(1).max(80)).min(1).max(300),
});

/** «Nuevos detectados»: crear los elegidos (sin precio, para revisar) o descartarlos. */
export async function POST(req: NextRequest, ctx: { params: Promise<{ runId: string }> }) {
  await requireAdmin();
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, error: "Elegí al menos un producto." }, { status: 400 });
  try {
    const { runId } = await ctx.params;
    if (parsed.data.action === "ignore") {
      const result = await ignoreDetectedProducts(runId, parsed.data.skus);
      return NextResponse.json(result, { status: result.ok ? 200 : 400 });
    }
    const result = await createDetectedProducts(runId, parsed.data.skus);
    if (result.created > 0) {
      revalidatePath("/admin/products");
      revalidatePath("/catalogo");
      revalidatePath("/portal/products");
    }
    return NextResponse.json({ ...result, ok: result.ok || result.created > 0 }, { status: result.created > 0 || result.ok ? 200 : 400 });
  } catch (error) {
    console.error("[sync] nuevos detectados", error);
    return NextResponse.json({ ok: false, error: "No se pudieron procesar los productos elegidos." }, { status: 500 });
  }
}
