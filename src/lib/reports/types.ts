/**
 * Datos de la pantalla Reportes y del resumen por mail. Cada bloque es null
 * cuando quien mira no tiene permiso para verlo (o no hay de dónde sacarlo).
 */

import type { ActivityRankings } from "@/lib/activity/types";

export type ProductRef = { productId: string; name: string; sku: string | null; brand: string | null };

export type PendingNewGroup = {
  /** Marca que publica el producto (o la fuente si la corrida no la guarda). */
  brand: string;
  count: number;
  /** Corrida donde se aprueban (la última de esa fuente). */
  runId: string;
  sourceLabel: string;
  /** Algunos códigos de muestra. */
  samples: string[];
};

export type CostChange = ProductRef & { from: number; to: number; pct: number; at: Date };

export type BrandPriceCount = { brand: string; ups: number; downs: number };

export type PriceChangeSummary = {
  ups: number;
  downs: number;
  avgUpPct: number | null;
  avgDownPct: number | null;
  byBrand: BrandPriceCount[];
  biggestUps: CostChange[];
  biggestDowns: CostChange[];
};

export type StockMove = ProductRef & { from: string; to: string; at: Date };

export type StockSummary = { wentOut: StockMove[]; cameBack: StockMove[]; wentOutCount: number; cameBackCount: number };

export type SyncProblem = { runId: string; label: string; at: Date; status: string; errors: number; error: string | null };

export type LateSource = { label: string; state: string; detail: string | null; lastAppliedAt: Date | null };

export type CatalogReport = {
  pendingNew: PendingNewGroup[];
  pendingNewTotal: number;
  created: { total: number; bySync: number; recent: Array<ProductRef & { at: Date }> };
  priceChanges: PriceChangeSummary;
  stock: StockSummary;
  content: { photos: number; sheets: number };
  syncProblems: SyncProblem[];
  lateSources: LateSource[];
};

export type PricesReport = {
  pendingReviews: number;
  oldestPendingAt: Date | null;
  pendingList: Array<{ id: string; title: string; createdAt: Date; affectedProducts: number }>;
  appliedReviews: number;
  /** Activos con costo 0 que no están marcados «Consultá precio». */
  zeroCost: number;
};

export type SearchTerm = { query: string; count: number; visitors: number };

export type ClientsReport = {
  requests: null | {
    pending: number;
    oldest: Array<{ id: string; company: string; fullName: string; createdAt: Date; origin: string }>;
    approved: number;
    rejected: number;
  };
  activated: number;
  topClients: null | Array<{ clientId: string; company: string; views: number; searches: number; favorites: number; score: number }>;
  noResults: SearchTerm[];
  noResultsTotal: number;
  topSearches: SearchTerm[];
  searchesTotal: number;
  topViewed: Array<ProductRef & { visitors: number }>;
  /** Rankings completos (todo el portal, con el filtro de personas de la pantalla). Las listas de arriba salen de acá. */
  activity?: ActivityRankings;
  favorites: { count: number; top: Array<ProductRef & { count: number }> };
};

export type SalesReport = {
  /** Ve a todos los vendedores o solo lo suyo. */
  all: boolean;
  bySeller: Array<{ userId: string; name: string; created: number; issued: number }>;
  created: number;
  issued: number;
  requests: { total: number; orders: number; quotes: number; consultations: number; waiting: number };
};

export type HealthReport = {
  mailFailed: number;
  mailFailedRecent: Array<{ id: string; kind: string; to: string; subject: string; error: string | null; at: Date }>;
  mailQueued: number;
};

export type ReportData = {
  generatedAt: Date;
  period: { from: Date; to: Date; label: string };
  catalog: CatalogReport | null;
  prices: PricesReport | null;
  clients: ClientsReport | null;
  sales: SalesReport | null;
  health: HealthReport | null;
};
