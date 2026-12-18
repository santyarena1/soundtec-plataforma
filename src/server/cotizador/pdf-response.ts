/**
 * Respuesta con el PDF de una cotización del Cotizador. Si el navegador del
 * servidor no arranca, se devuelve el mismo HTML (se ve y se imprime igual).
 */
import { NextResponse } from "next/server";
import { htmlToPdf } from "@/lib/html-to-pdf";
import { pdfFileName, quotePdfHtml, type ClientQuoteDoc } from "./document";

export async function quotePdfResponse(doc: ClientQuoteDoc, disposition: "inline" | "attachment"): Promise<NextResponse> {
  const html = await quotePdfHtml(doc);
  const name = pdfFileName(doc.number, doc.clientName);
  try {
    const bytes = await htmlToPdf(html, { margin: "none" });
    return new NextResponse(Buffer.from(bytes), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${disposition}; filename="${name.replace(/[^\w.-]+/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`,
        "Cache-Control": "no-store",
        "X-Robots-Tag": "noindex",
      },
    });
  } catch (error) {
    console.error("[cotizador] no se pudo generar el PDF", error);
    return new NextResponse(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
  }
}
