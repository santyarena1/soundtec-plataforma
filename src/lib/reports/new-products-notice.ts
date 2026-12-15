/**
 * Aviso inmediato de productos nuevos detectados por las sincronizaciones
 * (puro, con tests). Junta todas las corridas que no se avisaron todavía en un
 * solo mail, no repite códigos ya avisados y espera un mínimo entre avisos
 * para no llenar la casilla cuando corren varias fuentes seguidas.
 */
import { renderTransactional, type MailListRow, type MailSection, type RenderedMail } from "@/lib/mail/transactional/template";
import { detectedKey, type DetectionRun } from "./aggregate";

/** Mínimo entre dos avisos: lo que se detecte en el medio va en el siguiente. */
export const NOTICE_MIN_GAP_MS = 60 * 60 * 1000;
/** Solo se miran corridas de estos últimos días (lo anterior ya está en el resumen). */
export const NOTICE_LOOKBACK_MS = 3 * 24 * 60 * 60 * 1000;
/** Códigos recordados como avisados (los más nuevos). */
export const NOTICE_MEMORY = 5000;
/** Filas por marca en el mail; el resto se ve en la corrida. */
export const NOTICE_ROWS_PER_BRAND = 12;

export type NoticeItem = { key: string; sku: string; name: string | null; brand: string; runId: string; url: string | null };

export type NoticeState = { lastSentAt: string | null; keys: string[] };

export function parseNoticeState(raw: string | null | undefined): NoticeState {
  try {
    const value = JSON.parse(raw ?? "") as Record<string, unknown>;
    return {
      lastSentAt: typeof value.lastSentAt === "string" ? value.lastSentAt : null,
      keys: Array.isArray(value.keys) ? value.keys.filter((k): k is string => typeof k === "string") : [],
    };
  } catch {
    return { lastSentAt: null, keys: [] };
  }
}

/** Pendientes de las corridas recientes que todavía no se avisaron (sin repetir el mismo código). */
export function pickNoticeItems(runs: DetectionRun[], alreadyNotified: Iterable<string>, now: Date): NoticeItem[] {
  const seen = new Set(alreadyNotified);
  const out: NoticeItem[] = [];
  const recent = runs.filter((r) => r.detection && now.getTime() - r.startedAt.getTime() <= NOTICE_LOOKBACK_MS).sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime());
  for (const run of recent) {
    for (const item of run.detection!.items) {
      if (item.status !== "pending") continue;
      const key = detectedKey(run.source, item.sku);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ key, sku: item.sku, name: item.name?.trim() || null, brand: item.brand?.trim() || run.sourceLabel, runId: run.runId, url: item.url ?? null });
    }
  }
  return out;
}

/** ¿Ya pasó el mínimo desde el último aviso? */
export function noticeAllowed(state: NoticeState, now: Date): boolean {
  if (!state.lastSentAt) return true;
  const last = Date.parse(state.lastSentAt);
  return !Number.isFinite(last) || now.getTime() - last >= NOTICE_MIN_GAP_MS;
}

/** Estado nuevo después de avisar (inmutable; recuerda los más nuevos). */
export function nextNoticeState(state: NoticeState, items: NoticeItem[], now: Date): NoticeState {
  const keys = [...state.keys.filter((k) => !items.some((i) => i.key === k)), ...items.map((i) => i.key)];
  return { lastSentAt: now.toISOString(), keys: keys.slice(-NOTICE_MEMORY) };
}

function brandGroups(items: NoticeItem[]): Array<{ brand: string; items: NoticeItem[] }> {
  const map = new Map<string, NoticeItem[]>();
  for (const item of items) map.set(item.brand, [...(map.get(item.brand) ?? []), item]);
  return Array.from(map.entries())
    .map(([brand, list]) => ({ brand, items: list }))
    .sort((a, b) => b.items.length - a.items.length || a.brand.localeCompare(b.brand));
}

function brandsPhrase(names: string[]): string {
  if (names.length === 1) return names[0]!;
  if (names.length === 2) return `${names[0]} y ${names[1]}`;
  return `${names[0]}, ${names[1]} y ${names.length - 2} ${names.length - 2 === 1 ? "marca más" : "marcas más"}`;
}

/** «Soundtec · 12 productos nuevos de Atlona para revisar». */
export function noticeSubject(items: NoticeItem[]): string {
  const brands = brandGroups(items).map((g) => g.brand);
  const count = items.length;
  return `Soundtec · ${count.toLocaleString("es-AR")} ${count === 1 ? "producto nuevo" : "productos nuevos"} de ${brandsPhrase(brands)} para revisar`;
}

export function buildNewProductsNotice(items: NoticeItem[], portalUrl: string): RenderedMail | null {
  if (items.length === 0) return null;
  const base = portalUrl.replace(/\/+$/, "");
  const groups = brandGroups(items);
  const sections: MailSection[] = groups.map((group) => {
    const runIds = Array.from(new Set(group.items.map((i) => i.runId)));
    const runUrl = `${base}/admin/sync/corridas/${runIds[0]}`;
    const rows: MailListRow[] = group.items.slice(0, NOTICE_ROWS_PER_BRAND).map((item) => ({
      label: item.sku,
      hint: item.name ?? undefined,
      value: "Revisar",
      url: `${base}/admin/sync/corridas/${item.runId}`,
    }));
    const rest = group.items.length - rows.length;
    return {
      title: group.brand,
      aside: `${group.items.length} ${group.items.length === 1 ? "nuevo" : "nuevos"}`,
      rows,
      more: { label: rest > 0 ? `Ver los ${group.items.length} y aprobar` : "Aprobar o descartar", url: runUrl },
    };
  });
  const count = items.length;
  return renderTransactional(
    {
      subject: noticeSubject(items),
      kicker: "Sincronización",
      title: count === 1 ? "Hay un producto nuevo para revisar" : `Hay ${count.toLocaleString("es-AR")} productos nuevos para revisar`,
      paragraphs: [
        "La sincronización encontró en la web del fabricante productos que no están en el sistema. No se crearon solos: en la corrida se eligen y con «Crear seleccionados» entran con la ficha de la web y «Consultá precio»; lo que no interese se descarta y no vuelve a avisarse.",
      ],
      sections,
      button: { label: "Ver novedades en Reportes", url: `${base}/admin/reportes#catalogo` },
      note: "Aviso automático: cada código se avisa una sola vez y, si corren varias sincronizaciones seguidas, llegan juntas en un mail por hora como máximo. Se apaga en Reportes › Configurar mails.",
      internal: true,
    },
    base
  );
}
