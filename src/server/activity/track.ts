import { randomUUID } from "crypto";
import { cookies, headers } from "next/headers";
import { prisma } from "@/lib/prisma";
import { auth } from "@/lib/auth";
import { isCatalogModeOn } from "@/lib/catalog-mode";
import { isPresentationModeOn } from "@/lib/presentation-mode-server";
import { hasImpersonationCookie } from "@/lib/impersonation/server";
import { VISITOR_COOKIE, VISITOR_COOKIE_OPTIONS } from "@/lib/expo/visitor-cookies";
import { SEARCH_MAX_PER_HOUR, decideSearchLog, normalizeSearchQuery } from "@/lib/catalog-search-log";
import { classifyAudience, isAssistantFiller, isAutomatedUserAgent, shouldCountView, type Audience, type SearchSurface, type ViewSurface } from "@/lib/activity/audience";
import { clientIp, hashIp } from "@/services/ai-assistant/rate-limit";

/** Quién está mirando, ya clasificado. null = no se registra (bot, prueba, «Ver como»). */
export type Actor = { audience: Audience; userId: string | null; clientId: string | null; visitorKey: string };

const QA_EMAILS = () => [process.env.QA_ADMIN_EMAIL, process.env.QA_SELLER_EMAIL, process.env.QA_CLIENT_EMAIL];

/**
 * Resuelve quién hace la búsqueda o mira la ficha. A un visitante sin cookie
 * se le da una (si se puede escribir: route handlers y server actions) para
 * reconocerlo en la próxima.
 */
export async function resolveActor(options: { setCookie?: boolean } = {}): Promise<Actor | null> {
  // Un admin mirando «como» otro usuario no registra nada a nombre de nadie.
  if (hasImpersonationCookie()) return null;
  const hdrs = headers();
  if (isAutomatedUserAgent(hdrs.get("user-agent"))) return null;
  const session = await auth().catch(() => null);
  const sessionUser = session?.user as { id?: string; role?: string } | undefined;
  // El cliente mostrándole el catálogo a los suyos (modo presentación) tampoco registra a su nombre.
  const catalogMode = isCatalogModeOn() || isPresentationModeOn();
  const user = sessionUser?.id && !catalogMode
    ? await prisma.user.findUnique({ where: { id: sessionUser.id }, select: { id: true, role: true, email: true, clientId: true } })
    : null;
  const audience = classifyAudience({ role: user?.role ?? null, email: user?.email ?? null, catalogMode, qaEmails: QA_EMAILS() });
  if (!audience) return null;
  if (user && audience !== "visitor") {
    return { audience, userId: user.id, clientId: audience === "client" ? user.clientId : null, visitorKey: `u:${user.id}` };
  }
  const store = cookies();
  const visitor = store.get(VISITOR_COOKIE)?.value ?? null;
  if (!visitor && options.setCookie) {
    try {
      store.set(VISITOR_COOKIE, randomUUID(), VISITOR_COOKIE_OPTIONS);
    } catch {
      // Sin cookie igual se registra, por IP.
    }
  }
  // Sin cookie todavía (primera vez, o quien no guarda cookies): esta vez cuenta por IP, así
  // un script que no guarda cookies no inventa una persona nueva en cada pedido y el tope por hora lo frena.
  return { audience: "visitor", userId: null, clientId: null, visitorKey: visitor ? `v:${visitor}` : `ip:${hashIp(clientIp(hdrs))}` };
}

/** Registra la vista de una ficha (una por persona y producto cada 30 min). Nunca tira error. */
export async function recordView(actor: Actor, input: { productId: string; surface: ViewSurface }): Promise<boolean> {
  try {
    const now = new Date();
    const [recent, lastHour] = await Promise.all([
      prisma.productView.findFirst({
        where: { productId: input.productId, visitorKey: actor.visitorKey },
        orderBy: { createdAt: "desc" },
        select: { createdAt: true },
      }),
      prisma.productView.count({ where: { visitorKey: actor.visitorKey, createdAt: { gt: new Date(now.getTime() - 3_600_000) } } }),
    ]);
    if (!shouldCountView(recent?.createdAt ?? null, now, lastHour)) return false;
    const exists = await prisma.product.count({ where: { id: input.productId } });
    if (!exists) return false;
    await prisma.productView.create({ data: { productId: input.productId, visitorKey: actor.visitorKey, audience: actor.audience, surface: input.surface } });
    return true;
  } catch (error) {
    console.error("[actividad] no se pudo registrar la vista de ficha", error);
    return false;
  }
}

/**
 * Registra una búsqueda: texto normalizado, cuántos resultados trajo y dónde.
 * Mientras alguien escribe («par», «parl», «parlante») queda la última; la
 * misma búsqueda repetida en 10 minutos cuenta una vez. Nunca tira error.
 */
export async function recordSearch(actor: Actor, input: { query: string | null | undefined; results: number; surface: SearchSurface }): Promise<boolean> {
  try {
    const query = normalizeSearchQuery(input.query);
    if (!query) return false;
    if (input.surface === "asistente" && isAssistantFiller(query)) return false;
    const now = new Date();
    const results = Math.max(0, Math.round(Number(input.results) || 0));
    const [previous, same, lastHour] = await Promise.all([
      prisma.catalogSearch.findFirst({
        where: { visitorKey: actor.visitorKey, surface: input.surface },
        orderBy: { createdAt: "desc" },
        select: { id: true, query: true, createdAt: true },
      }),
      prisma.catalogSearch.findFirst({
        where: { visitorKey: actor.visitorKey, query },
        orderBy: { createdAt: "desc" },
        select: { createdAt: true },
      }),
      prisma.catalogSearch.count({ where: { visitorKey: actor.visitorKey, createdAt: { gt: new Date(now.getTime() - 3_600_000) } } }),
    ]);
    const decision = decideSearchLog(previous ? { query: previous.query, at: previous.createdAt } : null, { query, at: now }, same?.createdAt ?? null);
    if (decision === "skip") return false;
    if (decision === "replace" && previous) {
      await prisma.catalogSearch.update({ where: { id: previous.id }, data: { query, results, createdAt: now } });
      return true;
    }
    if (lastHour >= SEARCH_MAX_PER_HOUR) return false;
    await prisma.catalogSearch.create({
      data: { query, results, surface: input.surface, userId: actor.userId, clientId: actor.clientId, visitorKey: actor.visitorKey, audience: actor.audience },
    });
    return true;
  } catch (error) {
    console.error("[actividad] no se pudo registrar la búsqueda", error);
    return false;
  }
}

/** Atajo para el servidor (consultas a Soundtec AI): resuelve quién es y registra. Nunca tira error. */
export async function trackSearch(input: { query: string; results: number; surface: SearchSurface }): Promise<void> {
  try {
    const actor = await resolveActor();
    if (actor) await recordSearch(actor, input);
  } catch (error) {
    console.error("[actividad] no se pudo registrar la consulta", error);
  }
}
