import type { InfoItem } from "@/lib/forms/types";
import { MAIL_FONT, escapeHtml } from "@/lib/mail/html";
import { BRAND_NAVY, INK, MUTED_TEXT, RULE, brandHeader, mailButton, mailDocument, paragraphHtml, signatureFooter, signatureText } from "@/lib/mail/brand";

/**
 * Mail de invitación con la plantilla de marca de todos los mails (franja azul
 * con el logo y pie tipo firma) más el encabezado del evento (red de puntos y
 * su logo), título grande, datos del evento y un botón bien visible. Tablas y
 * estilos en línea para Gmail, Outlook y el celular. Sin dependencias de
 * servidor: también arma la vista previa del panel.
 */

export const DEFAULT_INVITE_MESSAGE =
  "Hola {nombre},\n\nTe invitamos a nuestro próximo evento. Confirmá tu asistencia desde el botón: te lleva a un formulario corto.\n\n¡Te esperamos!";

const FONT = MAIL_FONT;

const ACCENTS = { black: "#0a0a0a", blue: BRAND_NAVY } as const;

export function fillPlaceholders(text: string, invite: { name?: string | null; company?: string | null }): string {
  const first = (invite.name ?? "").split(" ")[0] ?? "";
  return text
    .replace(/\{nombre\}/gi, first)
    .replace(/\{empresa\}/gi, invite.company ?? "")
    .replace(/[ \t]+([,.!?])/g, "$1")
    .replace(/Hola\s*,/gi, "Hola,");
}

export type InviteEmailInput = {
  formTitle: string;
  /** Título grande del mail (el de la bienvenida del formulario o su nombre). */
  eventTitle?: string;
  subject?: string;
  message?: string;
  button?: string;
  url: string;
  /** Imagen del encabezado (red de puntos + logo), URL absoluta. */
  headerUrl?: string | null;
  /** Datos del evento (los de «Información útil» de la confirmación). */
  details?: InfoItem[];
  accent?: "black" | "blue";
  invite: { name?: string | null; company?: string | null };
  reminder?: boolean;
  /** Píxel de apertura (URL absoluta). Solo en el envío real, no en la vista previa. */
  openPixelUrl?: string;
};

function detailsTable(details: InfoItem[]): string {
  const rows = details.filter((d) => d.label.trim() && d.value.trim()).slice(0, 6);
  if (!rows.length) return "";
  const cells = rows.map(
    (d) =>
      `<td valign="top" width="50%" style="padding:14px 12px 14px 0"><p style="margin:0;font-family:${FONT};font-size:10px;letter-spacing:2px;text-transform:uppercase;color:${MUTED_TEXT};font-weight:700">${escapeHtml(d.label)}</p><p style="margin:5px 0 0;font-family:${FONT};font-size:15px;line-height:1.4;color:${INK};font-weight:600">${escapeHtml(d.value).replace(/\n/g, "<br>")}</p></td>`
  );
  const pairs: string[] = [];
  for (let i = 0; i < cells.length; i += 2) pairs.push(`<tr>${cells[i]}${cells[i + 1] ?? '<td width="50%"></td>'}</tr>`);
  return `<tr><td class="px" style="padding:8px 48px 4px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-top:1px solid ${RULE};border-bottom:1px solid ${RULE}">${pairs.join("")}</table></td></tr>`;
}

export function renderInviteEmail(input: InviteEmailInput): { subject: string; html: string; text: string } {
  const baseSubject = fillPlaceholders(input.subject?.trim() || input.formTitle, input.invite);
  const subject = input.reminder ? `Recordatorio: ${baseSubject}` : baseSubject;
  const message = fillPlaceholders(input.message?.trim() || DEFAULT_INVITE_MESSAGE, input.invite);
  const button = input.button?.trim() || "Confirmar asistencia";
  const title = input.eventTitle?.trim() || input.formTitle;
  const accent = ACCENTS[input.accent ?? "black"];
  const kicker = input.reminder ? "Recordatorio" : "Invitación";
  const preheader = message.replace(/\s+/g, " ").slice(0, 120);
  const paragraphs = message
    .split(/\n{2,}/)
    .map((p) => paragraphHtml(p))
    .join("");
  const header = input.headerUrl
    ? `<tr><td style="padding:0"><img src="${escapeHtml(input.headerUrl)}" width="600" alt="${escapeHtml(title)}" style="display:block;width:100%;max-width:600px;height:auto;border:0"></td></tr>`
    : "";
  const label = button.endsWith("→") ? button : `${button} →`;
  const rows = [
    brandHeader(kicker),
    header,
    `<tr><td class="px" style="padding:40px 48px 6px">
<p style="margin:0;font-family:${FONT};font-size:12px;letter-spacing:2.5px;text-transform:uppercase;color:${BRAND_NAVY};font-weight:700">${kicker}</p>
<h1 class="h1" style="margin:10px 0 24px;font-family:${FONT};font-size:30px;line-height:1.2;color:${INK};font-weight:700;letter-spacing:-0.4px">${escapeHtml(title)}</h1>
${paragraphs}
</td></tr>`,
    detailsTable(input.details ?? []),
    `<tr><td class="px" style="padding:26px 48px 8px">${mailButton(label, input.url, accent)}
<p style="margin:24px 0 0;font-family:${FONT};font-size:13px;line-height:1.55;color:${MUTED_TEXT}">Si el botón no funciona, copiá este enlace en el navegador:<br><a href="${escapeHtml(input.url)}" style="color:${BRAND_NAVY};word-break:break-all">${escapeHtml(input.url)}</a></p>
<p style="margin:20px 0 28px;padding-top:16px;border-top:1px solid ${RULE};font-family:${FONT};font-size:13px;line-height:1.55;color:${MUTED_TEXT}">Es tu enlace personal: no lo reenvíes. Si ya confirmaste, al abrirlo ves la información del evento.</p>
</td></tr>`,
    signatureFooter(),
  ].join("\n");
  const pixel = input.openPixelUrl
    ? `<img src="${escapeHtml(input.openPixelUrl)}" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0;opacity:0">`
    : "";
  const html = mailDocument({ title: subject, preheader, rows, after: pixel });

  const detailText = (input.details ?? [])
    .filter((d) => d.label.trim() && d.value.trim())
    .map((d) => `${d.label}: ${d.value}`)
    .join("\n");
  const text = `${title}\n\n${message}${detailText ? `\n\n${detailText}` : ""}\n\n${button}: ${input.url}\n\nEs tu enlace personal: no lo reenvíes.\n\n--\n${signatureText()}`;
  return { subject, html, text };
}
