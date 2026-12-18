/** Rankings de actividad del portal (ver src/server/activity/rankings.ts). */

export type RankedSearch = {
  /** Texto normalizado (minúsculas, sin tildes ni espacios de más). */
  query: string;
  /** Veces que se buscó en el período. */
  count: number;
  /** Personas distintas (usuario o visitante). */
  people: number;
  lastAt: Date;
  /** Resultados de la última vez que se buscó. */
  lastResults: number;
  /** Dónde se buscó: catalogo, portal, asistente, lista. */
  surfaces: string[];
};

export type RankedView = {
  productId: string;
  name: string;
  sku: string | null;
  brand: string | null;
  /** Vistas (la misma persona en 30 minutos cuenta una). */
  count: number;
  people: number;
  lastAt: Date;
  /** Dónde se abrió: catalogo, portal, cotizacion. */
  surfaces: string[];
};

export type ActivityRankings = {
  searches: RankedSearch[];
  zeroResults: RankedSearch[];
  views: RankedView[];
  totals: { searches: number; zeroSearches: number; searchPeople: number; views: number; viewPeople: number };
  /** El período empieza antes del registro completo: desde cuándo los números son completos. */
  completeSince: Date | null;
};
