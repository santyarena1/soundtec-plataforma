/**
 * Lectura de sitemaps y fichas HTML de webs de fabricantes (puro, con tests).
 * Sin dependencias: solo lo básico que publican todas (meta, og:, h1, imágenes).
 */

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  hellip: "…",
  ndash: "–",
  mdash: "—",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
  reg: "®",
  trade: "™",
  copy: "©",
};

export function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === "#") {
      const n = code[1].toLowerCase() === "x" ? Number.parseInt(code.slice(2), 16) : Number.parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : whole;
    }
    return ENTITIES[code.toLowerCase()] ?? whole;
  });
}

function cleanText(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const text = decodeEntities(value.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
  return text || undefined;
}

/** Todas las <loc> de un sitemap (o índice de sitemaps). */
export function parseSitemapLocs(xml: string): string[] {
  const out: string[] = [];
  for (const match of xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)) out.push(decodeEntities(match[1]));
  return out;
}

/** ¿Es un índice de sitemaps (apunta a otros sitemaps) en vez de un listado de páginas? */
export function isSitemapIndex(xml: string): boolean {
  return /<sitemapindex[\s>]/i.test(xml);
}

function metaContent(html: string, attr: "name" | "property", key: string): string | undefined {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const tags = html.match(/<meta\b[^>]*>/gi) ?? [];
  for (const tag of tags) {
    if (!new RegExp(`${attr}\\s*=\\s*["']${escaped}["']`, "i").test(tag)) continue;
    const content = /content\s*=\s*"([^"]*)"|content\s*=\s*'([^']*)'/i.exec(tag);
    const value = cleanText(content?.[1] ?? content?.[2]);
    if (value) return value;
  }
  return undefined;
}

function absoluteUrl(src: string | undefined, pageUrl: string): string | undefined {
  if (!src) return undefined;
  try {
    const url = new URL(decodeEntities(src.trim()), pageUrl);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

export interface PageInfo {
  /** Título de la ficha: h1, og:title o <title> sin el nombre del sitio. */
  title?: string;
  h1?: string;
  /** Primer h2 (bajada de la ficha cuando no hay meta description). */
  subtitle?: string;
  description?: string;
  imageUrl?: string;
  /** Todas las imágenes de contenido (para buscar la del modelo). */
  images: Array<{ src: string; alt?: string }>;
  /** Texto visible de la página (para buscar códigos de modelo). */
  text: string;
}

function stripSiteName(title: string | undefined): string | undefined {
  if (!title) return undefined;
  return title.split(/\s+[|–—-]\s+/)[0]?.trim() || undefined;
}

export function parsePage(html: string, pageUrl: string): PageInfo {
  const h1 = cleanText(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1]);
  const ogTitle = stripSiteName(metaContent(html, "property", "og:title"));
  const docTitle = stripSiteName(cleanText(/<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]));
  const description = metaContent(html, "name", "description") ?? metaContent(html, "property", "og:description");
  const images: PageInfo["images"] = [];
  for (const tag of html.match(/<img\b[^>]*>/gi) ?? []) {
    const src = absoluteUrl(/\ssrc\s*=\s*"([^"]+)"/i.exec(tag)?.[1], pageUrl);
    if (!src || /\.svg(\?|$)/i.test(src) || /logo|icon|favicon|flag/i.test(src)) continue;
    images.push({ src, alt: cleanText(/\salt\s*=\s*"([^"]*)"/i.exec(tag)?.[1]) });
  }
  const body = html
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ");
  return {
    title: h1 ?? ogTitle ?? docTitle,
    h1,
    subtitle: cleanText(/<h2\b[^>]*>([\s\S]*?)<\/h2>/i.exec(html)?.[1]),
    description,
    imageUrl: absoluteUrl(metaContent(html, "property", "og:image"), pageUrl),
    images,
    text: cleanText(body) ?? "",
  };
}

/** Foto del modelo: og:image, o la primera imagen cuyo archivo o texto alternativo nombra el código. */
export function pickImage(page: PageInfo, code: string): string | undefined {
  if (page.imageUrl) return page.imageUrl;
  const needle = code.toLowerCase().replace(/[^a-z0-9]/g, "");
  const named = page.images.find(
    (image) => image.src.toLowerCase().replace(/[^a-z0-9]/g, "").includes(needle) || (image.alt ?? "").toLowerCase().replace(/[^a-z0-9]/g, "").includes(needle)
  );
  return named?.src;
}
