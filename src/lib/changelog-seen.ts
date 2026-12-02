import { ownerStorageKey, type BrowserOwner } from "@/lib/browser-owner";

/** Base de la clave: cada usuario guarda sus novedades vistas en `<base>:<dueño>`. */
export const CHANGELOG_SEEN_KEY = "soundtec.admin.changelog.seen";
export const CHANGELOG_SEEN_EVENT = "soundtec-changelog-seen";

function seenKey(owner: BrowserOwner | null | undefined): string | null {
  if (typeof window === "undefined") return null;
  return ownerStorageKey(CHANGELOG_SEEN_KEY, owner);
}

function parseSeen(raw: string | null): string[] | null {
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === "string" && id.length > 0);
  } catch {
    return [];
  }
}

/**
 * La primera vez que un usuario abre el admin en este navegador no se le tiran
 * todas las novedades de la historia: se dan por vistas todas menos la última.
 */
export function initialSeenIds<T extends { id: string; releasedAt: string }>(entries: readonly T[]): string[] {
  const newest = [...entries].sort((a, b) => new Date(b.releasedAt).getTime() - new Date(a.releasedAt).getTime())[0];
  return entries.filter((entry) => entry !== newest).map((entry) => entry.id);
}

export function readSeenChangelogIds(owner: BrowserOwner | null | undefined): string[] {
  const key = seenKey(owner);
  if (!key) return [];
  try {
    return parseSeen(window.localStorage.getItem(key)) ?? [];
  } catch {
    return [];
  }
}

/**
 * Novedades sin ver por este usuario. Sin navegador o sin saber todavía quién
 * es, todas cuentan como no vistas (quien llama decide no mostrar nada hasta
 * tener el dueño). Si el usuario nunca vio nada acá, se siembra con todo menos
 * la última novedad. La lista vieja sin dueño se borra y no se le pasa a nadie.
 */
export function unreadChangelogEntries<T extends { id: string; releasedAt: string }>(
  entries: readonly T[],
  owner?: BrowserOwner | null
): T[] {
  const key = seenKey(owner);
  if (key) {
    try {
      window.localStorage.removeItem(CHANGELOG_SEEN_KEY);
      if (window.localStorage.getItem(key) === null) window.localStorage.setItem(key, JSON.stringify(initialSeenIds(entries)));
    } catch {
      // sin almacenamiento: todo cuenta como no visto
    }
  }
  const seen = new Set(readSeenChangelogIds(owner));
  return entries.filter((entry) => !seen.has(entry.id));
}

export function markChangelogIdsSeen(ids: string[], owner: BrowserOwner | null | undefined) {
  const key = seenKey(owner);
  if (!key) return;
  const next = [...new Set([...readSeenChangelogIds(owner), ...ids.filter(Boolean)])];
  try {
    window.localStorage.setItem(key, JSON.stringify(next));
  } catch {
    // ignore quota / private mode
  }
  window.dispatchEvent(new Event(CHANGELOG_SEEN_EVENT));
}
