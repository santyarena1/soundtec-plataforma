/**
 * Fuentes de productos agrupadas por proveedor, para la pantalla de
 * sincronizaciones. «sync» = se corre desde acá (portal, web o API);
 * «list» = lista de precios que se sube a mano.
 */

export type SyncSlug = "crestron" | "crestron-web" | "sonance" | "soundtube" | "hall-research-web" | "catalog-web";

export type SyncSourceKindName = "CRESTRON" | "CRESTRON_WEB" | "SONANCE" | "SOUNDTUBE" | "HALL_RESEARCH_WEB" | "CATALOG_WEB";

export interface SyncChannel {
  type: "sync";
  slug: SyncSlug;
  kind: SyncSourceKindName;
  /** Qué es: portal del distribuidor, web del fabricante… */
  via: string;
  /** Qué trae y qué no toca. */
  brings: string;
  /** Qué cuenta el avance de la corrida («productos» si no se dice). */
  unit?: string;
}

export interface ListChannel {
  type: "list";
  key: "hall-price-list" | "soundtube-price-list";
  via: string;
  brings: string;
  uploadHref: string;
  /** Las corridas de esta lista quedan en el historial (las demás todavía no). */
  recordsRuns: boolean;
}

export interface SyncProvider {
  key: string;
  name: string;
  brands?: string;
  /** Aclaración debajo de las marcas (por ejemplo, las que quedan sin fuente y por qué). */
  note?: string;
  channels: Array<SyncChannel | ListChannel>;
}

export const SYNC_PROVIDERS: SyncProvider[] = [
  {
    key: "crestron",
    name: "Crestron",
    channels: [
      { type: "sync", slug: "crestron", kind: "CRESTRON", via: "Portal Xtrabone", brings: "Precios, disponibilidad y logística. No toca descripciones ni fotos." },
      { type: "sync", slug: "crestron-web", kind: "CRESTRON_WEB", via: "Web crestron.com", brings: "Fichas, especificaciones, fotos y documentos. No toca precios ni stock." },
    ],
  },
  {
    key: "sonance",
    name: "Sonance",
    brands: "Sonance, IPORT, JAMES, BLAZE",
    channels: [
      { type: "sync", slug: "sonance", kind: "SONANCE", via: "Portal de distribuidores", brings: "Catálogo, precios, descripciones, fotos y relaciones entre productos." },
    ],
  },
  {
    key: "soundtube",
    name: "SoundTube",
    brands: "SoundTube, Soundsphere, Phase Technology, Rockustics y otras",
    channels: [
      { type: "sync", slug: "soundtube", kind: "SOUNDTUBE", via: "Web soundtube.com", brings: "Stock, fichas, fotos, documentos y atributos. El precio no: sale de la lista." },
      { type: "list", key: "soundtube-price-list", via: "Lista de precios (Excel)", brings: "Costo y MUP de cada producto.", uploadHref: "/admin/soundtube-review", recordsRuns: false },
    ],
  },
  {
    key: "hall-research",
    name: "Hall Research",
    brands: "Atlona, Javelin, Hall Tech, Gain Audio, Captivate",
    channels: [
      { type: "list", key: "hall-price-list", via: "Lista de precios (Excel)", brings: "Costo y MSRP. Crea los productos nuevos que trae la lista.", uploadHref: "/admin/sync/hall-research-prices", recordsRuns: true },
      { type: "sync", slug: "hall-research-web", kind: "HALL_RESEARCH_WEB", via: "Web hallresearch.com", brings: "Descripciones, características y fotos. Avisa los productos que están en la web y no en el sistema." },
    ],
  },
  {
    key: "catalog-web",
    name: "Otras marcas",
    brands: "Bluesound Professional, FlatPanel Audio, BrightSign",
    note: "Sin fuente automática: Yamaha (su web rechaza pedidos automáticos), Work Pro (el listado se arma con JavaScript) y Dante (getdante.com mezcla productos de cientos de fabricantes). Esas se cargan con su lista.",
    channels: [
      {
        type: "sync",
        slug: "catalog-web",
        kind: "CATALOG_WEB",
        via: "Webs de los fabricantes",
        brings: "Solo avisa los productos publicados que no están en el sistema; no toca los que ya existen. Lo que se aprueba entra con la ficha de la web y «Consultá precio».",
        unit: "marcas",
      },
    ],
  },
];

export const SYNC_CHANNELS: SyncChannel[] = SYNC_PROVIDERS.flatMap((provider) =>
  provider.channels.filter((channel): channel is SyncChannel => channel.type === "sync")
);

/** Origen guardado en stats de las corridas que registra la lista de Hall Research (fuente EXCEL). */
export const HALL_PRICE_LIST_ORIGIN = "hall-price-list";

export function channelLabel(kind: string, stats?: unknown): string {
  const origin = stats && typeof stats === "object" && !Array.isArray(stats) ? (stats as Record<string, unknown>).origin : undefined;
  if (kind === "EXCEL" && origin === HALL_PRICE_LIST_ORIGIN) return "Hall Research · lista de precios";
  for (const provider of SYNC_PROVIDERS) {
    for (const channel of provider.channels) {
      if (channel.type === "sync" && channel.kind === kind) return `${provider.name} · ${channel.via}`;
    }
  }
  return kind;
}
