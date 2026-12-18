/** PDF público de una cotización (el link que recibe el cliente). Sin login y sin datos internos. */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { loadQuote } from "@/server/cotizador/quotes";
import { clientQuoteDoc } from "@/server/cotizador/document";
import { quotePdfResponse } from "@/server/cotizador/pdf-response";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function GET(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  if (!/^[A-Za-z0-9_-]{20,80}$/.test(token)) return NextResponse.json({ error: "No encontrada" }, { status: 404 });
  const row = await prisma.cotizadorQuote.findUnique({ where: { shareToken: token }, select: { id: true } });
  const quote = row ? await loadQuote(row.id) : null;
  if (!quote || !quote.items.length) return NextResponse.json({ error: "No encontrada" }, { status: 404 });
  return quotePdfResponse(await clientQuoteDoc(quote), "inline");
}
