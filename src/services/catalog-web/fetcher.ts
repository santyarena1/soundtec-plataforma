/**
 * Pedidos a webs de fabricantes, con buenos modales: User-Agent que dice quiénes
 * somos, respeta robots.txt (rutas y Crawl-delay), una página a la vez con pausa
 * y un tope de páginas por corrida. Sin login, sin cookies, sin reintentos agresivos.
 */

import { isPathAllowed, parseRobots, type RobotsRules } from "./robots";

export const CATALOG_WEB_USER_AGENT = "SoundtecPortal-CatalogCheck/1.0 (+https://www.soundtecportal.com.ar; detecta productos nuevos una vez por semana)";

/** Pausa mínima entre pedidos al mismo sitio (si robots.txt pide más, se usa lo que pide). */
const MIN_PAUSE_MS = 3000;
/** Tope de pausa: un Crawl-delay exagerado no puede colgar la corrida. */
const MAX_PAUSE_MS = 15000;
const TIMEOUT_MS = 20000;
const MAX_BYTES = 4 * 1024 * 1024;

export class CatalogWebBlockedError extends Error {}

interface HostState {
  rules: RobotsRules;
  lastAt: number;
}

const hosts = new Map<string, HostState>();

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function rawGet(url: string): Promise<{ status: number; text: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      headers: { "User-Agent": CATALOG_WEB_USER_AGENT, Accept: "text/html,application/xml,text/xml;q=0.9,*/*;q=0.5" },
      redirect: "follow",
      signal: controller.signal,
      cache: "no-store",
    });
    const text = await response.text();
    return { status: response.status, text: text.length > MAX_BYTES ? text.slice(0, MAX_BYTES) : text };
  } finally {
    clearTimeout(timer);
  }
}

function pauseFor(rules: RobotsRules): number {
  return Math.min(MAX_PAUSE_MS, Math.max(MIN_PAUSE_MS, rules.crawlDelaySec * 1000));
}

async function hostState(origin: string): Promise<HostState> {
  const cached = hosts.get(origin);
  if (cached) return cached;
  let rules: RobotsRules = { allow: [], disallow: [], crawlDelaySec: 0 };
  const robots = await rawGet(`${origin}/robots.txt`);
  if (robots.status === 401 || robots.status === 403) {
    throw new CatalogWebBlockedError(`${origin} no deja leer robots.txt (HTTP ${robots.status}).`);
  }
  if (robots.status >= 200 && robots.status < 300 && !/<html[\s>]/i.test(robots.text)) {
    rules = parseRobots(robots.text, CATALOG_WEB_USER_AGENT);
  }
  const state = { rules, lastAt: Date.now() };
  hosts.set(origin, state);
  return state;
}

/** Texto de una página, respetando robots.txt y la pausa del sitio. null si no existe (404/410). */
export async function politeGet(url: string): Promise<string | null> {
  const parsed = new URL(url);
  const state = await hostState(parsed.origin);
  if (!isPathAllowed(state.rules, parsed.pathname)) {
    throw new CatalogWebBlockedError(`robots.txt de ${parsed.host} no permite leer ${parsed.pathname}.`);
  }
  const wait = state.lastAt + pauseFor(state.rules) - Date.now();
  if (wait > 0) await sleep(wait);
  state.lastAt = Date.now();
  const { status, text } = await rawGet(url);
  state.lastAt = Date.now();
  if (status === 404 || status === 410) return null;
  if (status === 401 || status === 403 || status === 429) {
    throw new CatalogWebBlockedError(`${parsed.host} respondió HTTP ${status}: no se insiste.`);
  }
  if (status < 200 || status >= 300) throw new Error(`${parsed.host} respondió HTTP ${status} en ${parsed.pathname}.`);
  return text;
}
