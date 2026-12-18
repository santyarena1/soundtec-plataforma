/**
 * Armado del resumen de novedades por mail a partir de los datos de Reportes
 * (puro, con tests). Cada sección elegida suma un bloque solo si tiene algo;
 * si no queda ninguno, no se manda nada.
 */
import { renderTransactional, type MailListRow, type MailSection, type RenderedMail } from "@/lib/mail/transactional/template";
import { mailKindLabel } from "@/lib/mail/transactional/kinds";
import { productLabel } from "./aggregate";
import type { DigestSection } from "./digest-settings";
import type { ReportData } from "./types";

/** Filas por bloque en el mail (el resto queda en la pantalla). */
export const DIGEST_ROWS = 6;

const DAY_MS = 86_400_000;
const n = (value: number) => value.toLocaleString("es-AR");
const plural = (count: number, one: string, many: string) => `${n(count)} ${count === 1 ? one : many}`;
const pct = (value: number) => `${value > 0 ? "+" : "−"}${Math.abs(value).toLocaleString("es-AR", { maximumFractionDigits: 1 })} %`;

function daysAgo(date: Date, now: Date): string {
  const days = Math.floor((now.getTime() - date.getTime()) / DAY_MS);
  if (days <= 0) return "hoy";
  if (days === 1) return "hace 1 día";
  return `hace ${days} días`;
}


type Built = { section: MailSection; highlight?: string } | null;

function newDetected(data: ReportData, url: (path: string) => string): Built {
  const c = data.catalog;
  if (!c || c.pendingNewTotal === 0) return null;
  const rows: MailListRow[] = c.pendingNew.slice(0, DIGEST_ROWS).map((g) => ({
    label: g.brand,
    value: plural(g.count, "nuevo", "nuevos"),
    hint: `${g.samples.join(", ")}${g.count > g.samples.length ? "…" : ""}`,
    url: url(`/admin/sync/corridas/${g.runId}`),
  }));
  return {
    section: {
      title: "Nuevos detectados para aprobar",
      aside: n(c.pendingNewTotal),
      intro: "Están en la web del fabricante y no en el sistema. Se crean o se descartan desde la corrida.",
      rows,
      more: c.pendingNew.length > DIGEST_ROWS ? { label: "Ver todas las marcas", url: url("/admin/reportes#catalogo") } : undefined,
    },
    highlight: plural(c.pendingNewTotal, "producto nuevo para aprobar", "productos nuevos para aprobar"),
  };
}

function priceChanges(data: ReportData, url: (path: string) => string): Built {
  const pc = data.catalog?.priceChanges;
  if (!pc || pc.ups + pc.downs === 0) return null;
  const biggest = [...pc.biggestUps.slice(0, 4), ...pc.biggestDowns.slice(0, 2)];
  const rows: MailListRow[] = biggest.map((c) => ({
    label: productLabel(c),
    value: pct(c.pct),
    hint: `${c.brand ?? "Sin marca"} · USD ${c.from.toLocaleString("es-AR")} → ${c.to.toLocaleString("es-AR")}`,
    url: url(`/admin/products/${c.productId}`),
  }));
  const brands = pc.byBrand
    .slice(0, 4)
    .map((b) => `${b.brand} ${b.ups ? `${b.ups}↑` : ""}${b.ups && b.downs ? " " : ""}${b.downs ? `${b.downs}↓` : ""}`)
    .join(" · ");
  return {
    section: {
      title: "Cambios de costo",
      aside: `${n(pc.ups)} subas · ${n(pc.downs)} bajas`,
      intro: `Por marca: ${brands}.`,
      rows,
      more: { label: "Ver todos los cambios", url: url("/admin/reportes#costos") },
    },
    highlight: plural(pc.ups + pc.downs, "cambio de costo", "cambios de costo"),
  };
}

function noResults(data: ReportData, url: (path: string) => string): Built {
  const c = data.clients;
  if (!c || c.noResults.length === 0) return null;
  return {
    section: {
      title: "Búsquedas sin resultados",
      aside: plural(c.noResultsTotal, "búsqueda", "búsquedas"),
      intro: "Lo que buscaron en el catálogo y no encontraron. Si lo traemos, conviene cargarlo o sumar el código como alias.",
      rows: c.noResults.slice(0, DIGEST_ROWS).map((s) => ({
        label: `«${s.query}»`,
        value: plural(s.count, "vez", "veces"),
        hint: plural(s.visitors, "persona", "personas"),
        url: url(`/admin/products?q=${encodeURIComponent(s.query)}`),
      })),
    },
    highlight: plural(c.noResults.length, "búsqueda sin resultados", "búsquedas sin resultados"),
  };
}

function accountRequests(data: ReportData, url: (path: string) => string, now: Date): Built {
  const r = data.clients?.requests;
  if (!r || r.pending === 0) return null;
  return {
    section: {
      title: "Solicitudes de cuenta pendientes",
      aside: n(r.pending),
      rows: r.oldest.slice(0, DIGEST_ROWS).map((a) => ({
        label: a.company,
        value: daysAgo(a.createdAt, now),
        hint: `${a.fullName}${a.origin === "staff" ? " · la cargó un vendedor" : ""}`,
        url: url("/admin/account-requests"),
      })),
      more: r.pending > DIGEST_ROWS ? { label: "Ver todas", url: url("/admin/account-requests") } : undefined,
    },
    highlight: plural(r.pending, "solicitud de cuenta esperando", "solicitudes de cuenta esperando"),
  };
}

function stock(data: ReportData, url: (path: string) => string): Built {
  const s = data.catalog?.stock;
  if (!s || s.wentOutCount + s.cameBackCount === 0) return null;
  const rows: MailListRow[] = [
    ...s.wentOut.slice(0, 4).map((m) => ({ label: productLabel(m), value: "sin stock", hint: m.brand ?? undefined, url: url(`/admin/products/${m.productId}`) })),
    ...s.cameBack.slice(0, 3).map((m) => ({ label: productLabel(m), value: "volvió", hint: m.brand ?? undefined, url: url(`/admin/products/${m.productId}`) })),
  ];
  return {
    section: { title: "Stock", aside: `${n(s.wentOutCount)} sin stock · ${n(s.cameBackCount)} volvieron`, rows, more: { label: "Ver en Reportes", url: url("/admin/reportes#stock") } },
  };
}

function syncProblems(data: ReportData, url: (path: string) => string): Built {
  const c = data.catalog;
  if (!c || c.syncProblems.length + c.lateSources.length === 0) return null;
  const rows: MailListRow[] = [
    ...c.lateSources.map((l) => ({ label: l.label, value: l.state, hint: l.detail ?? undefined, url: url("/admin/sync") })),
    ...c.syncProblems.slice(0, DIGEST_ROWS).map((p) => ({
      label: p.label,
      value: p.status === "FAILED" ? "falló" : plural(p.errors, "error", "errores"),
      hint: p.error ?? undefined,
      url: url(`/admin/sync/corridas/${p.runId}`),
    })),
  ];
  return { section: { title: "Sincronizaciones con problemas", rows: rows.slice(0, DIGEST_ROWS + 2) }, highlight: "sincronizaciones para revisar" };
}

function priceReviews(data: ReportData, url: (path: string) => string): Built {
  const p = data.prices;
  if (!p || p.pendingReviews + p.zeroCost === 0) return null;
  const rows: MailListRow[] = p.pendingList.slice(0, 4).map((r) => ({ label: r.title, value: plural(r.affectedProducts, "producto", "productos"), url: url(`/admin/price-reviews/${r.id}`) }));
  if (p.zeroCost > 0) rows.push({ label: "Activos con costo 0 sin «Consultá precio»", value: n(p.zeroCost), url: url("/admin/products?active=yes&noprice=1") });
  return { section: { title: "Precios para revisar", aside: p.pendingReviews ? plural(p.pendingReviews, "revisión pendiente", "revisiones pendientes") : undefined, rows } };
}

function clients(data: ReportData, url: (path: string) => string): Built {
  const c = data.clients;
  if (!c) return null;
  const rows: MailListRow[] = [
    ...(c.topClients ?? []).slice(0, 4).map((t) => ({
      label: t.company,
      value: `${plural(t.views, "vista", "vistas")} · ${plural(t.searches, "búsqueda", "búsquedas")}`,
      url: url(`/admin/clients/${t.clientId}`),
    })),
    ...c.topViewed.slice(0, 3).map((p) => ({ label: productLabel(p), value: plural(p.visitors, "persona", "personas"), hint: "Producto más visto", url: url(`/admin/products/${p.productId}`) })),
  ];
  if (rows.length === 0) return null;
  return { section: { title: "Clientes y portal", rows } };
}

function sales(data: ReportData, url: (path: string) => string): Built {
  const s = data.sales;
  if (!s || s.created + s.issued + s.requests.total === 0) return null;
  const rows: MailListRow[] = s.bySeller.slice(0, DIGEST_ROWS).map((v) => ({ label: v.name, value: `${n(v.created)} creadas · ${n(v.issued)} emitidas`, url: url("/admin/quotes") }));
  if (s.requests.total) {
    rows.push({ label: "Pedidos y consultas del portal", value: n(s.requests.total), hint: s.requests.waiting ? `${n(s.requests.waiting)} sin responder` : undefined, url: url("/admin/requests") });
  }
  return { section: { title: "Ventas", aside: `${n(s.created)} cotizaciones · ${n(s.issued)} emitidas`, rows } };
}

function mailHealth(data: ReportData, url: (path: string) => string): Built {
  const h = data.health;
  if (!h || h.mailFailed === 0) return null;
  return {
    section: {
      title: "Mails que no salieron",
      aside: n(h.mailFailed),
      rows: h.mailFailedRecent.slice(0, 4).map((m) => ({ label: m.subject, value: mailKindLabel(m.kind), hint: `${m.to}${m.error ? ` · ${m.error.slice(0, 80)}` : ""}`, url: url("/admin/settings/correo") })),
    },
  };
}

export type DigestInput = { data: ReportData; sections: DigestSection[]; portalUrl: string; label: string; frequency: "weekly" | "daily"; now?: Date };

/** El resumen listo para mandar, o null si no hay nada que contar. */
export function buildDigestMail(input: DigestInput): RenderedMail | null {
  const base = input.portalUrl.replace(/\/+$/, "");
  const url = (path: string) => `${base}${path}`;
  const now = input.now ?? input.data.generatedAt;
  const builders: Record<DigestSection, () => Built> = {
    new_detected: () => newDetected(input.data, url),
    price_changes: () => priceChanges(input.data, url),
    no_results: () => noResults(input.data, url),
    account_requests: () => accountRequests(input.data, url, now),
    stock: () => stock(input.data, url),
    sync_problems: () => syncProblems(input.data, url),
    price_reviews: () => priceReviews(input.data, url),
    clients: () => clients(input.data, url),
    sales: () => sales(input.data, url),
    mail_health: () => mailHealth(input.data, url),
  };
  const built = input.sections.map((key) => builders[key]()).filter((b): b is NonNullable<Built> => b !== null);
  if (built.length === 0) return null;
  const highlights = built.map((b) => b.highlight).filter((h): h is string => Boolean(h));
  const title = input.frequency === "weekly" ? "Novedades de la semana" : "Novedades del día";
  const subject = `SOUNDTEC · ${title}${highlights.length ? `: ${highlights.slice(0, 2).join(", ")}` : ""}`;
  return renderTransactional(
    {
      subject: subject.length > 140 ? `${subject.slice(0, 137)}…` : subject,
      kicker: "Reportes",
      title,
      paragraphs: [`Lo que pasó en ${input.label} (${input.data.period.label}) y conviene mirar. Cada línea lleva a donde se resuelve.`],
      sections: built.map((b) => b.section),
      button: { label: "Abrir Reportes", url: url("/admin/reportes") },
      note: "Te llega porque estás en la lista del resumen. Se cambia en Reportes › Configurar mails (frecuencia, destinatarios y qué incluye).",
      internal: true,
    },
    base
  );
}
