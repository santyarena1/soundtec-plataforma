/**
 * Registro de actividad del portal desde el navegador: fichas vistas y
 * búsquedas (catálogo público, portal, links de cotización y listas
 * compartidas). Lo llama components/activity/activity-beacon. Al venir del
 * navegador, los bots que no ejecutan JavaScript y las vistas previas de links
 * no cuentan. Solo del mismo sitio; responde siempre 204 (no da pistas).
 */
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { SEARCH_SURFACES, VIEW_SURFACES } from "@/lib/activity/audience";
import { recordSearch, recordView, resolveActor } from "@/server/activity/track";

export const dynamic = "force-dynamic";

const bodySchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("view"), productId: z.string().min(1).max(40), surface: z.enum(VIEW_SURFACES) }),
  z.object({ kind: z.literal("search"), query: z.string().max(300), results: z.number().int().min(0).max(1_000_000), surface: z.enum(SEARCH_SURFACES) }),
]);

const done = () => new NextResponse(null, { status: 204 });

function sameSite(req: NextRequest): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return false;
  try {
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export async function POST(req: NextRequest) {
  if (!sameSite(req)) return done();
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return done();
  const actor = await resolveActor({ setCookie: true });
  if (!actor) return done();
  const body = parsed.data;
  if (body.kind === "view") await recordView(actor, { productId: body.productId, surface: body.surface });
  else await recordSearch(actor, { query: body.query, results: body.results, surface: body.surface });
  return done();
}
