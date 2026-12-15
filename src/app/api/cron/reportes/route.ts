import { NextRequest, NextResponse } from "next/server";
import { sendDigestIfDue, sendNewProductsNoticeIfAny } from "@/server/reports/send";

export const maxDuration = 120;
export const dynamic = "force-dynamic";

/**
 * Reportes por mail (vercel.json › crons, cada 15 minutos): avisa los
 * productos nuevos que detectaron las sincronizaciones (como mucho un mail
 * por hora) y, si toca (lunes 9 h o días hábiles 9 h), manda el resumen de
 * novedades. Cada envío se reserva antes de salir: no se duplica.
 */
export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || req.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const now = new Date();
  const [notice, digest] = await Promise.all([
    sendNewProductsNoticeIfAny(now).catch((error) => {
      console.error("[cron reportes] aviso de productos nuevos", error);
      return { status: "error" as const };
    }),
    sendDigestIfDue(now).catch((error) => {
      console.error("[cron reportes] resumen", error);
      return { status: "error" as const };
    }),
  ]);
  const failed = notice.status === "error" || digest.status === "error";
  return NextResponse.json({ ok: !failed, notice, digest }, { status: failed ? 500 : 200 });
}
