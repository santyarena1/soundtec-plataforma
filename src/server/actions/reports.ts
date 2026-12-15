"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireStaff } from "@/lib/auth-helpers";
import { DIGEST_SECTIONS, digestDue, type DigestSection } from "@/lib/reports/digest-settings";
import { invalidRecipients, parseRecipientList } from "@/lib/mail/transactional/envelope";
import { DAY_MS } from "@/lib/dashboard/periods";
import { sendTransactional } from "@/server/mail/transactional";
import { buildDigest, getDigestSettings, saveDigestSettings } from "@/server/reports/send";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const SECTION_KEYS = DIGEST_SECTIONS.map((s) => s.key) as [DigestSection, ...DigestSection[]];

const settingsSchema = z.object({
  frequency: z.enum(["weekly", "daily", "off"]),
  sections: z.array(z.enum(SECTION_KEYS)).max(SECTION_KEYS.length),
  /** null = los SUPER_ADMIN (por defecto). */
  userIds: z.array(z.string().min(1).max(64)).max(50).nullable(),
  extraEmails: z.string().max(2000),
  instantNew: z.boolean(),
});

/** Solo administradores: decide qué datos (incluidos costos) salen por mail y a quién. */
async function requireReportsAdmin() {
  const staff = await requireStaff("reports.view");
  if (!staff.isAdmin) throw new Error("Solo un administrador cambia los mails de Reportes.");
  return staff;
}

export async function saveReportMailSettingsAction(input: unknown): Promise<Result> {
  await requireReportsAdmin();
  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Revisá los datos: algo no se pudo leer." };
  const bad = invalidRecipients(parsed.data.extraEmails);
  if (bad.length) return { ok: false, error: `Estos mails no son válidos: ${bad.slice(0, 3).join(", ")}.` };
  if (parsed.data.frequency !== "off" && parsed.data.sections.length === 0) return { ok: false, error: "Elegí al menos qué incluir en el resumen, o apagalo." };
  await saveDigestSettings({
    frequency: parsed.data.frequency,
    sections: parsed.data.sections,
    userIds: parsed.data.userIds,
    extraEmails: parseRecipientList(parsed.data.extraEmails),
    instantNew: parsed.data.instantNew,
  });
  revalidatePath("/admin/reportes/configuracion");
  return { ok: true };
}

/** Manda el resumen de los últimos 7 días (o del día) solo a quien lo pide, para ver cómo llega. */
export async function sendReportDigestTestAction(): Promise<Result<{ to: string; empty?: boolean }>> {
  const { user } = await requireReportsAdmin();
  if (!user.email) return { ok: false, error: "Tu usuario no tiene mail." };
  const settings = await getDigestSettings();
  const now = new Date();
  const daily = settings.frequency === "daily";
  const range = digestDue(settings.frequency, now) ?? { from: new Date(now.getTime() - (daily ? 1 : 7) * DAY_MS), to: now, label: daily ? "las últimas 24 horas" : "la semana" };
  const mail = await buildDigest({ ...settings, sections: settings.sections.length ? settings.sections : DIGEST_SECTIONS.map((s) => s.key) }, range, now);
  if (!mail) return { ok: true, to: user.email, empty: true };
  const result = await sendTransactional({ kind: "report_digest", to: [user.email], ...mail, subject: `[Prueba] ${mail.subject}` });
  if (!result.sent && result.status !== "QUEUED") return { ok: false, error: result.error || "No salió. Revisá Configuración › Correo." };
  return { ok: true, to: user.email };
}
