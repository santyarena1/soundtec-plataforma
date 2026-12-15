/**
 * Marcas sin conector propio cuyo fabricante publica el catálogo en su web.
 * Cada fuente dice de dónde sale el listado (sitemap), qué URLs son fichas de
 * producto y cómo leer el código de la ficha (puro, con tests).
 *
 * Las marcas de grupos que ya tienen conector no van acá:
 *   - Hall Research (Atlona, Javelin, Hall Tech, Gain Audio, Captivate) → hallresearch.com
 *   - Sonance (Sonance, IPORT, James, Blaze, TRUFIG) → portal de distribuidores
 *   - SoundTube (SoundTube, Soundsphere, Phase, Rockustics, dARTS, Induction Dynamics, SolidDrive) → API de soundtube.com
 *   - Crestron y Crestron Home → Xtrabone + crestron.com
 */

import { pickImage, type PageInfo } from "./html";

/** Página del listado que puede ser una ficha (todavía sin leer). */
export interface ListedPage {
  url: string;
  /** Código que se deduce de la URL (puede corregirse al leer la ficha). */
  code: string;
  name?: string;
  category?: string;
}

/** Producto leído de una ficha. */
export interface PageProduct {
  code: string;
  name?: string;
  description?: string;
  imageUrl?: string;
  category?: string;
}

export interface CatalogWebSource {
  key: string;
  /** Nombre exacto de la marca en el sistema. */
  brandName: string;
  site: string;
  sitemaps: string[];
  /** Fichas del listado y cuántas URLs se dejaron afuera por motivo. */
  pickPages(urls: string[]): { pages: ListedPage[]; excluded: Record<string, number> };
  /** Producto(s) de una ficha. Vacío = no es una ficha de producto. */
  readPage(page: PageInfo, listed: ListedPage): PageProduct[];
}

function pathOf(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return "";
  }
}

function bump(map: Record<string, number>, reason: string): void {
  map[reason] = (map[reason] ?? 0) + 1;
}

function titleFromSlug(slug: string): string {
  return slug
    .split("-")
    .filter(Boolean)
    .map((word) => (/\d/.test(word) ? word.toUpperCase() : word[0].toUpperCase() + word.slice(1)))
    .join(" ");
}

/** «Pro Hub», «HUB», «DML500»: si el título es un código corto lo usa; si no, el de la URL. */
function codeFromTitle(title: string | undefined, fallback: string): string {
  const clean = (title ?? "").trim();
  if (clean && clean.length <= 24 && /^[A-Za-z0-9][A-Za-z0-9 .\/-]*$/.test(clean) && clean.split(" ").length <= 3) return clean.toUpperCase();
  return fallback;
}

/** bluesoundprofessional.com: /product/<código>-<descripción>/ (los archivados no están en el sitemap). */
export const bluesoundProfessional: CatalogWebSource = {
  key: "bluesound-professional",
  brandName: "Bluesound Professional",
  site: "https://bluesoundprofessional.com",
  sitemaps: ["https://bluesoundprofessional.com/sitemap-index.xml"],
  pickPages(urls) {
    const pages: ListedPage[] = [];
    const excluded: Record<string, number> = {};
    for (const url of urls) {
      const match = /^\/product\/([a-z0-9-]+)\/?$/i.exec(pathOf(url));
      if (!match) {
        if (/\/archived-products\/?$/.test(pathOf(url))) bump(excluded, "página de productos archivados");
        continue;
      }
      const slug = match[1].toLowerCase();
      const first = slug.split("-")[0];
      pages.push({ url, code: first.toUpperCase(), name: titleFromSlug(slug) });
    }
    return { pages, excluded };
  },
  readPage(page, listed) {
    const code = codeFromTitle(page.h1, listed.code);
    const description = page.description ?? page.subtitle;
    return [{ code, name: description ?? listed.name ?? code, description, imageUrl: pickImage(page, code) }];
  },
};

/** flatpanelaudio.com: las fichas están en la raíz con el código como dirección (/dml500/, /ls212/). */
const FLATPANEL_MODEL = /^\/([a-z]{2,4}\d{2,4}[a-z]?)\/?$/i;

export const flatPanelAudio: CatalogWebSource = {
  key: "flatpanel-audio",
  brandName: "FlatPanel Audio",
  site: "https://flatpanelaudio.com",
  sitemaps: ["https://flatpanelaudio.com/wp-sitemap-posts-page-1.xml"],
  pickPages(urls) {
    const pages: ListedPage[] = [];
    const excluded: Record<string, number> = {};
    for (const url of urls) {
      const match = FLATPANEL_MODEL.exec(pathOf(url));
      if (match) pages.push({ url, code: match[1].toUpperCase() });
      else bump(excluded, "páginas que no son de producto (contacto, novedades, formularios)");
    }
    return { pages, excluded };
  },
  readPage(page, listed) {
    const code = codeFromTitle(page.h1, listed.code);
    const description = page.description ?? page.subtitle;
    return [{ code, name: description ?? code, description, imageUrl: pickImage(page, code) }];
  },
};

/** brightsign.biz: /brightsign-players/series-N/<modelo>/ → la ficha del modelo lista sus códigos (HD226, HD1026…). */
const BRIGHTSIGN_MODEL = /^\/brightsign-players\/(series-\d+)\/([a-z]{2}\d)\/?$/i;

export const brightSign: CatalogWebSource = {
  key: "brightsign",
  brandName: "BrightSign",
  site: "https://www.brightsign.biz",
  sitemaps: ["https://www.brightsign.biz/page-sitemap.xml"],
  pickPages(urls) {
    const pages: ListedPage[] = [];
    const excluded: Record<string, number> = {};
    for (const url of urls) {
      const path = pathOf(url);
      if (!path.startsWith("/brightsign-players/")) continue;
      const match = BRIGHTSIGN_MODEL.exec(path);
      if (match) {
        pages.push({ url, code: match[2].toUpperCase(), category: `Players ${titleFromSlug(match[1])}` });
        continue;
      }
      if (/\/accessories\/?$/.test(path)) bump(excluded, "página de accesorios (cables y soportes, no se ofrecen)");
      else if (/^\/brightsign-players\/series-\d+\/?$/.test(path)) bump(excluded, "páginas de serie (familia, sin código)");
      else bump(excluded, "páginas de servicios, garantía y software");
    }
    return { pages, excluded };
  },
  readPage(page, listed) {
    const prefix = listed.code.replace(/\d+$/, "");
    const codes = Array.from(new Set(Array.from(page.text.matchAll(new RegExp(`\\b${prefix}\\d{3,4}[A-Z]?\\b`, "g")), (match) => match[0])));
    return codes.map((code) => ({
      code,
      name: `${listed.code} Digital Signage Player`,
      description: page.description,
      imageUrl: page.imageUrl,
      category: listed.category,
    }));
  },
};

export const CATALOG_WEB_SOURCES: CatalogWebSource[] = [bluesoundProfessional, flatPanelAudio, brightSign];
