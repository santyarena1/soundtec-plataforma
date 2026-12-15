import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { StoredDetection } from "@/services/sync/new-detection";
import { classifyStockMoves, groupPendingNew, productLabel, summarizeCostChanges, type DetectionRun } from "./aggregate";
import { buildDigestMail } from "./digest-mail";
import { DEFAULT_DIGEST_SETTINGS, digestDue, parseDigestSettings, resolveRecipients, serializeDigestSettings } from "./digest-settings";
import { buildNewProductsNotice, nextNoticeState, noticeAllowed, noticeSubject, parseNoticeState, pickNoticeItems } from "./new-products-notice";
import { parseReportPeriod, periodDays } from "./period";
import type { ReportData } from "./types";

const NOW = new Date("2026-12-14T15:00:00.000Z"); // lunes 12:00 en Buenos Aires
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000);

function detection(items: Array<{ sku: string; brand?: string; status?: "pending" | "created" | "ignored"; name?: string }>): StoredDetection {
  return {
    checkedAt: NOW.toISOString(),
    items: items.map((i) => ({ sku: i.sku, brand: i.brand, name: i.name, status: i.status ?? "pending" })),
    variants: [],
    hidden: 0,
    families: 0,
    ignored: 0,
  };
}

function run(over: Partial<DetectionRun> & { runId: string }): DetectionRun {
  return { source: "HALL_RESEARCH_WEB", sourceLabel: "Hall Research · Web hallresearch.com", startedAt: hoursAgo(2), detection: null, ...over };
}

function emptyReport(): ReportData {
  return {
    generatedAt: NOW,
    period: { from: hoursAgo(24 * 7), to: NOW, label: "últimos 7 días" },
    catalog: {
      pendingNew: [],
      pendingNewTotal: 0,
      created: { total: 0, bySync: 0, recent: [] },
      priceChanges: { ups: 0, downs: 0, avgUpPct: null, avgDownPct: null, byBrand: [], biggestUps: [], biggestDowns: [] },
      stock: { wentOut: [], cameBack: [], wentOutCount: 0, cameBackCount: 0 },
      content: { photos: 0, sheets: 0 },
      syncProblems: [],
      lateSources: [],
    },
    prices: { pendingReviews: 0, oldestPendingAt: null, pendingList: [], appliedReviews: 0, zeroCost: 0 },
    clients: {
      requests: { pending: 0, oldest: [], approved: 0, rejected: 0 },
      activated: 0,
      topClients: [],
      noResults: [],
      noResultsTotal: 0,
      topSearches: [],
      searchesTotal: 0,
      topViewed: [],
      favorites: { count: 0, top: [] },
    },
    sales: { all: true, bySeller: [], created: 0, issued: 0, requests: { total: 0, orders: 0, quotes: 0, consultations: 0, waiting: 0 } },
    health: { mailFailed: 0, mailFailedRecent: [], mailQueued: 0 },
  };
}

describe("período de Reportes", () => {
  it("por defecto son los últimos 7 días", () => {
    const p = parseReportPeriod({}, NOW);
    assert.equal(p.kind, "7");
    assert.equal(periodDays(p), 7);
    assert.equal(p.label, "últimos 7 días");
  });
  it("30 días y rango personalizado en días enteros de Buenos Aires", () => {
    assert.equal(periodDays(parseReportPeriod({ periodo: "30" }, NOW)), 30);
    const p = parseReportPeriod({ periodo: "custom", desde: "2026-12-01", hasta: "2026-12-05" }, NOW);
    assert.equal(p.from.toISOString(), "2026-12-01T03:00:00.000Z");
    assert.equal(p.to.toISOString(), "2026-12-06T03:00:00.000Z");
    assert.equal(p.label, "del 1 dic. al 5 dic.");
    assert.equal(p.toInput, "2026-12-05");
  });
  it("fechas invertidas se dan vuelta, el futuro se corta en ahora y lo inválido cae en 7 días", () => {
    const inv = parseReportPeriod({ periodo: "custom", desde: "2026-12-05", hasta: "2026-12-01" }, NOW);
    assert.equal(inv.fromInput, "2026-12-01");
    const future = parseReportPeriod({ periodo: "custom", desde: "2026-12-10", hasta: "2027-01-10" }, NOW);
    assert.equal(future.to.getTime(), NOW.getTime());
    assert.equal(parseReportPeriod({ periodo: "custom", desde: "2026-02-31" }, NOW).kind, "7");
  });
});

describe("nuevos detectados por marca", () => {
  it("toma la última corrida de cada fuente y agrupa los pendientes por marca", () => {
    const groups = groupPendingNew([
      run({ runId: "old", startedAt: hoursAgo(48), detection: detection([{ sku: "AT-OLD", brand: "Atlona" }]) }),
      run({ runId: "new", detection: detection([{ sku: "AT-1", brand: "Atlona" }, { sku: "AT-2", brand: "Atlona" }, { sku: "JAV-1", brand: "Javelin" }, { sku: "AT-3", brand: "Atlona", status: "created" }]) }),
      run({ runId: "cat", source: "CATALOG_WEB", sourceLabel: "Otras marcas", detection: detection([{ sku: "BS-1" }]) }),
    ]);
    assert.deepEqual(
      groups.map((g) => [g.brand, g.count, g.runId]),
      [
        ["Atlona", 2, "new"],
        ["Javelin", 1, "new"],
        ["Otras marcas", 1, "cat"],
      ]
    );
    assert.deepEqual(groups[0]!.samples, ["AT-1", "AT-2"]);
  });
});

describe("cambios de costo", () => {
  const base = { sku: "X", brand: "Atlona" };
  it("neto por producto, subas y bajas por marca y las más grandes", () => {
    const s = summarizeCostChanges([
      { ...base, productId: "a", name: "A", from: 100, to: 110, at: hoursAgo(10) },
      { ...base, productId: "a", name: "A", from: 110, to: 120, at: hoursAgo(5) },
      { ...base, productId: "b", name: "B", from: 200, to: 150, at: hoursAgo(5), brand: "Sonance" },
      { ...base, productId: "c", name: "C", from: 50, to: 50, at: hoursAgo(5) },
      { ...base, productId: "d", name: "D", from: 0, to: 30, at: hoursAgo(5) },
    ]);
    assert.equal(s.ups, 1);
    assert.equal(s.downs, 1);
    assert.equal(s.biggestUps[0]!.pct, 20);
    assert.equal(s.biggestUps[0]!.from, 100);
    assert.equal(s.biggestDowns[0]!.pct, -25);
    assert.deepEqual(s.byBrand.map((b) => [b.brand, b.ups, b.downs]).sort(), [["Atlona", 1, 0], ["Sonance", 0, 1]]);
  });
});

describe("movimientos de stock", () => {
  const ref = { name: "P", sku: "S", brand: "Crestron" };
  it("separa los que quedaron sin stock de los que volvieron", () => {
    const s = classifyStockMoves([
      { ...ref, productId: "a", from: "IN_STOCK", to: "OUT_OF_STOCK", at: hoursAgo(3) },
      { ...ref, productId: "b", from: "OUT_OF_STOCK", to: "LOW_STOCK", at: hoursAgo(3) },
      { ...ref, productId: "c", from: "IN_STOCK", to: "OUT_OF_STOCK", at: hoursAgo(6) },
      { ...ref, productId: "c", from: "OUT_OF_STOCK", to: "IN_STOCK", at: hoursAgo(2) },
      { ...ref, productId: "d", from: "UNKNOWN", to: "OUT_OF_STOCK", at: hoursAgo(2) },
      { ...ref, productId: "e", from: "IN_STOCK", to: "ON_REQUEST", at: hoursAgo(2) },
    ]);
    assert.deepEqual(s.wentOut.map((m) => m.productId), ["a"]);
    assert.equal(s.cameBackCount, 1);
    assert.equal(s.cameBack[0]!.productId, "b");
  });
});

describe("configuración del resumen", () => {
  it("por defecto: semanal, a los SUPER_ADMIN, con nuevos, costos, búsquedas sin resultados y solicitudes", () => {
    const s = parseDigestSettings(null);
    assert.equal(s.frequency, "weekly");
    assert.equal(s.userIds, null);
    assert.deepEqual(s.sections, ["new_detected", "price_changes", "no_results", "account_requests"]);
    assert.equal(s.instantNew, true);
  });
  it("lee lo guardado y descarta lo que no entiende", () => {
    const s = parseDigestSettings(JSON.stringify({ frequency: "daily", sections: ["stock", "inventado"], userIds: ["u1"], extraEmails: ["Compras@Soundtec.com.ar", "no-es-mail"], instantNew: false }));
    assert.deepEqual(s, { frequency: "daily", sections: ["stock"], userIds: ["u1"], extraEmails: ["compras@soundtec.com.ar"], instantNew: false });
    assert.deepEqual(parseDigestSettings(serializeDigestSettings(s)), s);
    assert.deepEqual(parseDigestSettings("{roto"), DEFAULT_DIGEST_SETTINGS);
  });
  it("destinatarios: SUPER_ADMIN activos por defecto, o los elegidos, más los sueltos, sin repetir", () => {
    const staff = [
      { id: "a", email: "dueno@soundtec.com.ar", role: "SUPER_ADMIN", isActive: true },
      { id: "b", email: "baja@soundtec.com.ar", role: "SUPER_ADMIN", isActive: false },
      { id: "c", email: "ventas@soundtec.com.ar", role: "STAFF", isActive: true },
    ];
    assert.deepEqual(resolveRecipients({ userIds: null, extraEmails: ["DUENO@soundtec.com.ar"] }, staff), ["dueno@soundtec.com.ar"]);
    assert.deepEqual(resolveRecipients({ userIds: ["c"], extraEmails: ["x@y.com"] }, staff), ["ventas@soundtec.com.ar", "x@y.com"]);
  });
  it("semanal: lunes desde las 9 h; diario: lunes a viernes desde las 9 h", () => {
    const due = digestDue("weekly", NOW);
    assert.equal(due?.periodKey, "semanal:2026-12-14");
    assert.equal(due?.from.toISOString(), "2026-12-07T12:00:00.000Z");
    assert.equal(digestDue("weekly", new Date("2026-12-14T11:30:00.000Z")), null); // 8:30
    assert.equal(digestDue("weekly", new Date("2026-12-15T15:00:00.000Z")), null); // martes
    assert.equal(digestDue("daily", new Date("2026-12-15T15:00:00.000Z"))?.periodKey, "diario:2026-12-15");
    assert.equal(digestDue("daily", new Date("2026-12-19T15:00:00.000Z")), null); // sábado
    assert.equal(digestDue("daily", NOW)?.from.toISOString(), "2026-12-11T12:00:00.000Z"); // lunes: desde el viernes
    assert.equal(digestDue("off", NOW), null);
  });
});

describe("armado del resumen", () => {
  const sections = DEFAULT_DIGEST_SETTINGS.sections;
  const input = (data: ReportData) => ({ data, sections, portalUrl: "https://portal.test/", label: "la semana", frequency: "weekly" as const });

  it("sin novedades no se manda", () => {
    assert.equal(buildDigestMail(input(emptyReport())), null);
  });

  it("con datos arma un bloque por sección con links a donde se resuelve", () => {
    const data = emptyReport();
    data.catalog!.pendingNew = [{ brand: "Atlona", count: 12, runId: "r1", sourceLabel: "Hall", samples: ["AT-1", "AT-2", "AT-3"] }];
    data.catalog!.pendingNewTotal = 12;
    data.clients!.noResults = [{ query: "dm-nvx-360", count: 5, visitors: 3 }];
    data.clients!.noResultsTotal = 5;
    data.clients!.requests = { pending: 1, oldest: [{ id: "q", company: "Estudio Ruiz", fullName: "Ana Ruiz", createdAt: hoursAgo(80), origin: "web" }], approved: 0, rejected: 0 };
    const mail = buildDigestMail(input(data))!;
    assert.ok(mail);
    assert.match(mail.subject, /^Soundtec · Novedades de la semana: 12 productos nuevos para aprobar/);
    assert.match(mail.html, /https:\/\/portal\.test\/admin\/sync\/corridas\/r1/);
    assert.match(mail.html, /admin\/products\?q=dm-nvx-360/);
    assert.match(mail.text, /hace 3 días/);
    assert.doesNotMatch(mail.html, /Cambios de costo/);
  });

  it("solo incluye las secciones elegidas", () => {
    const data = emptyReport();
    data.clients!.noResults = [{ query: "x", count: 1, visitors: 1 }];
    assert.equal(buildDigestMail({ ...input(data), sections: ["new_detected"] }), null);
  });
});

describe("aviso inmediato de productos nuevos", () => {
  const runs = [
    run({ runId: "r1", startedAt: hoursAgo(1), detection: detection([{ sku: "AT-1", brand: "Atlona", name: "Switcher" }, { sku: "AT-2", brand: "Atlona" }]) }),
    run({ runId: "r0", startedAt: hoursAgo(20), detection: detection([{ sku: "AT-1", brand: "Atlona" }, { sku: "JAV-1", brand: "Javelin" }]) }),
    run({ runId: "viejo", startedAt: hoursAgo(24 * 5), detection: detection([{ sku: "OLD-1", brand: "Atlona" }]) }),
  ];

  it("agrupa varias corridas en un aviso, sin repetir códigos ni avisar lo ya avisado", () => {
    const items = pickNoticeItems(runs, ["HALL_RESEARCH_WEB:AT-2"], NOW);
    assert.deepEqual(items.map((i) => [i.sku, i.runId]), [["AT-1", "r1"], ["JAV-1", "r0"]]);
    const mail = buildNewProductsNotice(items, "https://portal.test")!;
    assert.equal(mail.subject, "Soundtec · 2 productos nuevos de Atlona y Javelin para revisar");
    assert.match(mail.html, /admin\/sync\/corridas\/r1/);
    assert.match(mail.html, /Switcher/);
  });

  it("asunto con una sola marca y con muchas", () => {
    const items = pickNoticeItems(runs.slice(0, 1), [], NOW);
    assert.equal(noticeSubject(items), "Soundtec · 2 productos nuevos de Atlona para revisar");
    const many = ["A", "B", "C", "D"].map((brand, i) => ({ key: `k${i}`, sku: `S${i}`, name: null, brand, runId: "r", url: null }));
    assert.equal(noticeSubject(many), "Soundtec · 4 productos nuevos de A, B y 2 marcas más para revisar");
  });

  it("espera una hora entre avisos y recuerda lo avisado", () => {
    const state = parseNoticeState(null);
    assert.equal(noticeAllowed(state, NOW), true);
    const items = pickNoticeItems(runs, [], NOW);
    const next = nextNoticeState(state, items, NOW);
    assert.equal(noticeAllowed(next, new Date(NOW.getTime() + 30 * 60_000)), false);
    assert.equal(noticeAllowed(next, new Date(NOW.getTime() + 61 * 60_000)), true);
    assert.deepEqual(pickNoticeItems(runs, next.keys, NOW), []);
    assert.equal(buildNewProductsNotice([], "https://portal.test"), null);
  });
});

describe("nombre de producto en listas", () => {
  it("no repite el código si ya está en el nombre ni muestra ids sin sentido", () => {
    assert.equal(productLabel({ sku: "AT-1", name: "Switcher HDMI" }), "AT-1 · Switcher HDMI");
    assert.equal(productLabel({ sku: "AT-1", name: "AT-1" }), "AT-1");
    assert.equal(productLabel({ sku: "ab682ea4-3e11-4068-b90b-b21a001050c0", name: "XPC-6-NT" }), "XPC-6-NT");
    assert.equal(productLabel({ sku: "6508615", name: "CLK-YL" }), "CLK-YL");
    assert.equal(productLabel({ sku: null, name: "SA502" }), "SA502");
  });
});
