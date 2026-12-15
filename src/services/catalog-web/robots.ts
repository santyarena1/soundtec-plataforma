/**
 * robots.txt (puro, con tests): qué rutas se pueden pedir y cada cuánto.
 * Se aplica el grupo de nuestro User-Agent si lo hay; si no, el de «*».
 * Las líneas sueltas antes del primer User-agent (Crawl-delay global) valen para todos.
 */

export interface RobotsRules {
  allow: string[];
  disallow: string[];
  /** Segundos entre pedidos que pide el sitio (0 = no dice). */
  crawlDelaySec: number;
}

interface Group {
  agents: string[];
  allow: string[];
  disallow: string[];
  crawlDelaySec?: number;
}

const EMPTY: RobotsRules = { allow: [], disallow: [], crawlDelaySec: 0 };

function parseGroups(text: string): { groups: Group[]; globalDelay?: number } {
  const groups: Group[] = [];
  let current: Group | null = null;
  let lastWasAgent = false;
  let globalDelay: number | undefined;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    const match = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line);
    if (!match) continue;
    const field = match[1].toLowerCase();
    const value = match[2].trim();
    if (field === "user-agent") {
      if (!current || !lastWasAgent) {
        current = { agents: [], allow: [], disallow: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (field === "crawl-delay") {
      const seconds = Number.parseFloat(value);
      if (!Number.isFinite(seconds) || seconds < 0) continue;
      if (current) current.crawlDelaySec = seconds;
      else globalDelay = seconds;
      continue;
    }
    if (!current) continue;
    if (field === "allow" && value) current.allow.push(value);
    if (field === "disallow" && value) current.disallow.push(value);
  }
  return { groups, globalDelay };
}

export function parseRobots(text: string, userAgent: string): RobotsRules {
  if (!text.trim()) return { ...EMPTY };
  const { groups, globalDelay } = parseGroups(text);
  const token = userAgent.split("/")[0].toLowerCase();
  const own = groups.find((group) => group.agents.some((agent) => agent !== "*" && token.includes(agent)));
  const group = own ?? groups.find((group) => group.agents.includes("*"));
  return {
    allow: group?.allow ?? [],
    disallow: group?.disallow ?? [],
    crawlDelaySec: group?.crawlDelaySec ?? globalDelay ?? 0,
  };
}

function patternToRegex(pattern: string): RegExp {
  const anchored = pattern.endsWith("$");
  const body = (anchored ? pattern.slice(0, -1) : pattern)
    .split("*")
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${body}${anchored ? "$" : ""}`);
}

/** Gana la regla más larga que coincide; a igual largo gana Allow (como Google). */
export function isPathAllowed(rules: RobotsRules, path: string): boolean {
  let best: { length: number; allow: boolean } | null = null;
  for (const [list, allow] of [
    [rules.disallow, false],
    [rules.allow, true],
  ] as const) {
    for (const pattern of list) {
      if (!patternToRegex(pattern).test(path)) continue;
      const length = pattern.length;
      if (!best || length > best.length || (length === best.length && allow)) best = { length, allow };
    }
  }
  return best ? best.allow : true;
}
