/** PDF de una cotización del Cotizador para el vendedor (o un admin). Bajarlo la deja «Enviada». */
import { NextResponse } from "next/server";
import { getQuoterContext } from "@/server/cotizador/access";
import { canEditQuote, markSent, quoteForViewer } from "@/server/cotizador/quotes";
import { clientQuoteDoc } from "@/server/cotizador/document";
import { quotePdfResponse } from "@/server/cotizador/pdf-response";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const quoter = await getQuoterContext();
  if (!quoter) return NextResponse.json({ error: "Sin acceso" }, { status: 403 });
  const quote = await quoteForViewer(quoter, id).catch(() => null);
  if (!quote) return NextResponse.json({ error: "No encontramos esa cotización." }, { status: 404 });
  const quoterCanEdit = canEditQuote(quoter, quote);
  if (!quote.items.length) return NextResponse.json({ error: "La cotización no tiene productos todavía." }, { status: 400 });
  // Bajarlo la deja «Enviada» solo si la baja quien la tiene (un revisor o «Ver como» solo la mira).
  if (quoterCanEdit) await markSent(quoter, quote.id, "pdf");
  return quotePdfResponse(await clientQuoteDoc(quote), "attachment");
}
