/**
 * Envío del resumen de novedades y del aviso de productos nuevos. Sale por el
 * mail transaccional (portal@, MailLog, tope por hora: lo que no entra queda
 * en cola). Antes de mandar se reserva el período en AdminSetting con un
 * UPDATE condicional, así dos crons a la vez no mandan dos veces.
 */
import { prisma } from "@/lib/prisma";
import { appUrl } from "@/lib/app-url";
import { getSetting, setSetting } from "@/lib/settings";
import { buildDigestMail } from "@/lib/reports/digest-mail";
import {
  DIGEST_SENT_KEY,
  DIGEST_SETTING_KEY,
  NOTICE_STATE_KEY,
  digestDue,
  parseDigestSettings,
  resolveRecipients,
  serializeDigestSettings,
  type DigestSettings,
} from "@/lib/reports/digest-settings";
import { NOTICE_LOOKBACK_MS, buildNewProductsNotice, nextNoticeState, noticeAllowed, parseNoticeState, pickNoticeItems } from "@/lib/reports/new-products-notice";
import { rangeLabel } from "@/lib/reports/period";
import { sendTransactional } from "@/server/mail/transactional";
import { loadDetectionRuns, loadReport, systemViewer } from "./load";

export async function getDigestSettings(): Promise<DigestSettings> {
  return parseDigestSettings(await getSetting(DIGEST_SETTING_KEY, ""));
}

export async function saveDigestSettings(settings: DigestSettings): Promise<void> {
  await setSetting(DIGEST_SETTING_KEY, serializeDigestSettings(settings), { description: "Reportes: resumen por mail y aviso de productos nuevos" });
}

/** Usuarios del panel que pueden recibir el resumen (para elegir en la pantalla). */
export async function listStaffRecipients() {
  return prisma.user.findMany({
    where: { role: { in: ["SUPER_ADMIN", "ADMIN", "STAFF"] } },
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
    select: { id: true, name: true, email: true, role: true, isActive: true },
  });
}

export async function digestRecipients(settings: DigestSettings): Promise<string[]> {
  return resolveRecipients(settings, await listStaffRecipients());
}

/**
 * Reserva atómica de un valor en AdminSetting: pasa de `expected` a `next` solo
 * si nadie lo cambió en el medio. Devuelve si la reserva es nuestra.
 */
async function claimSetting(key: string, expected: string | null, next: string): Promise<boolean> {
  if (expected === null) {
    const created = await prisma.adminSetting.createMany({ data: [{ key, value: next }], skipDuplicates: true });
    return created.count === 1;
  }
  const updated = await prisma.adminSetting.updateMany({ where: { key, value: expected }, data: { value: next } });
  return updated.count === 1;
}

async function rawSetting(key: string): Promise<string | null> {
  const row = await prisma.adminSetting.findUnique({ where: { key }, select: { value: true } });
  return row ? row.value : null;
}

export type DigestOutcome = { status: "off" | "not_due" | "already_sent" | "empty" | "no_recipients" | "sent" | "queued" | "failed"; detail?: string };

/** Arma el resumen de un período (para mandar o para la vista previa). */
export async function buildDigest(settings: DigestSettings, range: { from: Date; to: Date; label: string }, now: Date = new Date()) {
  const data = await loadReport(systemViewer(), { from: range.from, to: range.to, label: rangeLabel(range.from, range.to) }, { now, fresh: true });
  return buildDigestMail({ data, sections: settings.sections, portalUrl: appUrl(), label: range.label, frequency: settings.frequency === "daily" ? "daily" : "weekly", now });
}

/** Lo llama el cron: si toca y no se mandó, arma y manda el resumen. */
export async function sendDigestIfDue(now: Date = new Date()): Promise<DigestOutcome> {
  const settings = await getDigestSettings();
  if (settings.frequency === "off") return { status: "off" };
  const due = digestDue(settings.frequency, now);
  if (!due) return { status: "not_due" };
  const previous = await rawSetting(DIGEST_SENT_KEY);
  if (previous === due.periodKey) return { status: "already_sent" };
  const to = await digestRecipients(settings);
  if (!to.length) return { status: "no_recipients" };
  // Se reserva antes de armar: si el armado tarda y entra otro cron, no repite.
  if (!(await claimSetting(DIGEST_SENT_KEY, previous, due.periodKey))) return { status: "already_sent" };
  const mail = await buildDigest(settings, due, now);
  if (!mail) return { status: "empty" };
  const result = await sendTransactional({ kind: "report_digest", to, ...mail });
  if (result.sent) return { status: "sent", detail: `${to.length} destinatarios` };
  return result.status === "QUEUED" ? { status: "queued" } : { status: "failed", detail: result.error ?? undefined };
}

export type NoticeOutcome = { status: "off" | "nothing_new" | "waiting" | "no_recipients" | "busy" | "sent" | "queued" | "failed"; items?: number; detail?: string };

/** Lo llama el cron: avisa los productos nuevos detectados que todavía no se avisaron. */
export async function sendNewProductsNoticeIfAny(now: Date = new Date()): Promise<NoticeOutcome> {
  const settings = await getDigestSettings();
  if (!settings.instantNew) return { status: "off" };
  const raw = await rawSetting(NOTICE_STATE_KEY);
  const state = parseNoticeState(raw);
  const runs = await loadDetectionRuns(new Date(now.getTime() - NOTICE_LOOKBACK_MS));
  const items = pickNoticeItems(runs, state.keys, now);
  if (!items.length) return { status: "nothing_new" };
  if (!noticeAllowed(state, now)) return { status: "waiting", items: items.length };
  const to = await digestRecipients(settings);
  if (!to.length) return { status: "no_recipients" };
  const next = nextNoticeState(state, items, now);
  if (!(await claimSetting(NOTICE_STATE_KEY, raw, JSON.stringify(next)))) return { status: "busy" };
  const mail = buildNewProductsNotice(items, appUrl());
  if (!mail) return { status: "nothing_new" };
  const result = await sendTransactional({ kind: "report_new_products", to, ...mail });
  if (result.sent) return { status: "sent", items: items.length };
  return result.status === "QUEUED" ? { status: "queued", items: items.length } : { status: "failed", items: items.length, detail: result.error ?? undefined };
}
