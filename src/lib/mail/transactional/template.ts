/**
 * Plantilla de los mails del portal (clientes, avisos al equipo y reportes):
 * franja azul con el logo, título grande, cuerpo aireado, botón sólido,
 * recuadro gris para lo secundario y pie tipo firma. Las piezas de marca están
 * en `@/lib/mail/brand` y las comparten campañas e invitaciones. Siempre con
 * versión de texto plano. Pura.
 */
import { MAIL_FONT, escapeHtml } from "@/lib/mail/html";
import {
  BRAND_NAVY,
  BODY_TEXT,
  INK,
  MUTED_TEXT,
  RULE,
  brandHeader,
  grayBox,
  mailButton,
  mailDocument,
  paragraphHtml,
  signatureFooter,
  signatureText,
} from "@/lib/mail/brand";

export type MailDetail = { label: string; value: string };

/** Fila de una lista (resúmenes): texto, dato a la derecha y link opcional. */
export type MailListRow = { label: string; value?: string; url?: string; hint?: string };

/** Bloque con título y filas (resúmenes de Reportes). */
export type MailSection = { title: string; aside?: string; intro?: string; rows: MailListRow[]; more?: { label: string; url: string } };

export type TransactionalContent = {
  subject: string;
  /** Rótulo chico arriba del título («SOLICITUD RECIBIDA», «Aviso del portal»). */
  kicker: string;
  title: string;
  /** Texto que se ve al lado del asunto en la bandeja (si falta, sale de los párrafos). */
  preheader?: string;
  paragraphs: string[];
  details?: MailDetail[];
  /** Listas con título (van después de los párrafos). */
  sections?: MailSection[];
  /** `fallback`: texto antes del enlace visible («Si el botón no funciona…»). */
  button?: { label: string; url: string; fallback?: string };
  /** Párrafos después del botón (vencimiento del link, etc.). */
  afterButton?: string[];
  /** Recuadro gris (condiciones de uso, aclaraciones). */
  box?: { title?: string; paragraphs: string[] };
  /** Cierre en letra normal (consultas, teléfono). */
  closing?: string;
  /** Texto chico al final (por qué le llega, qué hacer si no lo pidió). */
  note?: string;
  /** Para avisos internos: sin la línea de términos, con la marca de aviso automático. */
  internal?: boolean;
};

export type RenderedMail = { subject: string; html: string; text: string };

const FONT = MAIL_FONT;
const DEFAULT_FALLBACK = "Si el botón no funciona, copiá este enlace en el navegador:";
export const INTERNAL_FOOTER = "Aviso automático del PORTAL SOUNDTEC";

const row = (inner: string, padding = "0 48px") => `<tr><td class="px" style="padding:${padding}">${inner}</td></tr>`;

function detailsHtml(details: MailDetail[]): string {
  const rows = details.filter((d) => d.label.trim() && d.value.trim()).slice(0, 14);
  if (!rows.length) return "";
  const body = rows
    .map(
      (d) =>
        `<tr><td valign="top" style="padding:10px 14px 10px 0;width:34%;font-family:${FONT};font-size:12px;line-height:1.4;color:${MUTED_TEXT};border-bottom:1px solid ${RULE}">${escapeHtml(d.label)}</td><td valign="top" style="padding:10px 0;font-family:${FONT};font-size:14px;line-height:1.45;color:${INK};font-weight:600;border-bottom:1px solid ${RULE}">${escapeHtml(d.value).replace(/\n/g, "<br>")}</td></tr>`
    )
    .join("");
  return row(`<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-top:1px solid ${RULE};margin:0 0 20px">${body}</table>`);
}

function sectionHtml(section: MailSection): string {
  const rows = section.rows
    .map((r) => {
      const label = r.url
        ? `<a href="${escapeHtml(r.url)}" style="color:${INK};text-decoration:none;font-weight:600">${escapeHtml(r.label)}</a>`
        : `<span style="color:${INK};font-weight:600">${escapeHtml(r.label)}</span>`;
      const hint = r.hint ? `<br><span style="font-size:12px;color:${MUTED_TEXT};font-weight:400">${escapeHtml(r.hint)}</span>` : "";
      const value = r.value
        ? `<td valign="top" align="right" style="padding:9px 0 9px 12px;font-family:${FONT};font-size:13px;line-height:1.45;color:${BODY_TEXT};white-space:nowrap;border-bottom:1px solid ${RULE}">${escapeHtml(r.value)}</td>`
        : `<td style="border-bottom:1px solid ${RULE}"></td>`;
      return `<tr><td valign="top" style="padding:9px 0;font-family:${FONT};font-size:14px;line-height:1.45;border-bottom:1px solid ${RULE}">${label}${hint}</td>${value}</tr>`;
    })
    .join("");
  const aside = section.aside
    ? `<td align="right" style="padding-top:14px;font-family:${FONT};font-size:12px;color:${MUTED_TEXT};font-weight:600;white-space:nowrap">${escapeHtml(section.aside)}</td>`
    : "";
  const intro = section.intro ? paragraphHtml(section.intro, { size: 14, margin: "0 0 6px" }) : "";
  const more = section.more
    ? `<p style="margin:10px 0 0;font-family:${FONT};font-size:13px"><a href="${escapeHtml(section.more.url)}" style="color:${BRAND_NAVY};font-weight:700;text-decoration:none">${escapeHtml(section.more.label)} &rarr;</a></p>`
    : "";
  return row(
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-top:2px solid ${BRAND_NAVY};margin:0 0 6px"><tr><td style="padding-top:14px;font-family:${FONT};font-size:12px;letter-spacing:1.5px;text-transform:uppercase;color:${INK};font-weight:700">${escapeHtml(section.title)}</td>${aside}</tr></table>
${intro}${rows ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">${rows}</table>` : ""}${more}`,
    "6px 48px 22px"
  );
}

function sectionText(section: MailSection): string {
  const lines = section.rows.map((r) => `- ${r.label}${r.value ? `: ${r.value}` : ""}${r.hint ? ` (${r.hint})` : ""}${r.url ? `\n  ${r.url}` : ""}`);
  return [`${section.title.toUpperCase()}${section.aside ? ` · ${section.aside}` : ""}`, section.intro ?? "", ...lines, section.more ? `${section.more.label}: ${section.more.url}` : ""]
    .filter(Boolean)
    .join("\n");
}

function buttonHtml(button: NonNullable<TransactionalContent["button"]>, afterButton: string[]): string {
  const after = afterButton.map((p) => paragraphHtml(p)).join("");
  const fallback = `<p style="margin:0 0 24px;font-family:${FONT};font-size:13px;line-height:1.55;color:${MUTED_TEXT}">${escapeHtml(button.fallback ?? DEFAULT_FALLBACK)}<br><a href="${escapeHtml(button.url)}" style="color:${BRAND_NAVY};word-break:break-all">${escapeHtml(button.url)}</a></p>`;
  const label = button.label.trim().endsWith("→") ? button.label.trim() : `${button.label.trim()} →`;
  return row(`${mailButton(label, button.url)}<div style="height:24px;line-height:24px;font-size:1px">&nbsp;</div>${after}${fallback}`);
}

export function renderTransactional(content: TransactionalContent, _portalUrl: string): RenderedMail {
  const preheader = content.preheader ?? content.paragraphs.filter((p) => !/^Hola\b[^,]*,$/.test(p.trim())).join(" ");
  const paragraphs = content.paragraphs.map((p) => paragraphHtml(p)).join("");
  const rows = [
    brandHeader("PORTAL SOUNDTEC"),
    row(
      `<p style="margin:0;font-family:${FONT};font-size:12px;line-height:1.4;letter-spacing:2.5px;text-transform:uppercase;color:${BRAND_NAVY};font-weight:700">${escapeHtml(content.kicker)}</p>
<h1 class="h1" style="margin:10px 0 24px;font-family:${FONT};font-size:30px;line-height:1.2;color:${INK};font-weight:700;letter-spacing:-0.4px">${escapeHtml(content.title)}</h1>
${paragraphs}`,
      "40px 48px 8px"
    ),
    ...(content.sections ?? []).map(sectionHtml),
    detailsHtml(content.details ?? []),
    content.button ? buttonHtml(content.button, content.afterButton ?? []) : (content.afterButton ?? []).map((p) => row(paragraphHtml(p))).join(""),
    content.box ? row(`${grayBox(content.box)}<div style="height:24px;line-height:24px;font-size:1px">&nbsp;</div>`) : "",
    content.closing ? row(paragraphHtml(content.closing, { size: 15 })) : "",
    content.note
      ? row(`<p style="margin:0;padding-top:16px;border-top:1px solid ${RULE};font-family:${FONT};font-size:13px;line-height:1.55;color:${MUTED_TEXT}">${escapeHtml(content.note).replace(/\n/g, "<br>")}</p>`, "4px 48px 8px")
      : "",
    `<tr><td style="height:24px;line-height:24px;font-size:1px">&nbsp;</td></tr>`,
    signatureFooter(content.internal ? [escapeHtml(INTERNAL_FOOTER)] : []),
  ].join("\n");

  const html = mailDocument({ title: content.subject, preheader, rows });

  const detailText = (content.details ?? [])
    .filter((d) => d.label.trim() && d.value.trim())
    .map((d) => `${d.label}: ${d.value}`)
    .join("\n");
  const button = content.button;
  const text = [
    content.kicker.toUpperCase(),
    content.title,
    content.paragraphs.join("\n\n"),
    ...(content.sections ?? []).map(sectionText),
    detailText,
    button ? `${button.label}: ${button.url}` : "",
    (content.afterButton ?? []).join("\n\n"),
    content.box ? [content.box.title?.toUpperCase() ?? "", ...content.box.paragraphs].filter(Boolean).join("\n\n") : "",
    content.closing ?? "",
    content.note ?? "",
    `--\n${signatureText()}${content.internal ? `\n${INTERNAL_FOOTER}` : ""}`,
  ]
    .filter(Boolean)
    .join("\n\n");
  return { subject: content.subject, html, text };
}
