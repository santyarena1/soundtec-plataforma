/**
 * Piezas de marca compartidas por todos los mails (transaccionales, avisos,
 * reportes, campañas e invitaciones de formularios): encabezado con el logo
 * real sobre la franja azul, botón compatible con Outlook, recuadro gris y pie
 * tipo firma. Tablas y estilos en línea, ancho 600, siempre en modo claro.
 *
 * El logo es un PNG @2x con URL absoluta del dominio del portal: Gmail y
 * Outlook bloquean SVG e imágenes en base64, y en local `appUrl()` no es
 * alcanzable desde un programa de mail.
 */
import { MAIL_FONT, escapeHtml } from "@/lib/mail/html";
import { SOUNDTEC_PHONE, SOUNDTEC_SALES_EMAIL } from "@/lib/company-contact";

export const MAIL_ASSET_ORIGIN = "https://www.soundtecportal.com.ar";

/** Logo del portal (azul sobre blanco, fondo opaco: no depende del modo oscuro). */
export const MAIL_LOGO = { src: `${MAIL_ASSET_ORIGIN}/mail/logo-soundtec@2x.png`, width: 104, height: 62, alt: "SOUNDTEC" } as const;

/** Azul del logo: franja y botones. */
export const BRAND_NAVY = "#104773";
export const INK = "#0f1b2d";
export const BODY_TEXT = "#334155";
export const MUTED_TEXT = "#64748b";
export const PAGE_BG = "#eef1f5";
export const BOX_BG = "#f3f5f8";
export const RULE = "#e3e7ee";

export const SIGNATURE = {
  tagline: "SOUNDTEC · EQUIPAMIENTO AUDIOVISUAL PARA TUS PROYECTOS",
  contact: `Tel. ${SOUNDTEC_PHONE} · ${SOUNDTEC_SALES_EMAIL}`,
  web: "www.soundtecportal.com.ar",
  address: "Av. Donato Álvarez 1526, C.A.B.A.",
} as const;

const FONT = MAIL_FONT;

export function paragraphHtml(text: string, opts: { size?: number; color?: string; margin?: string } = {}): string {
  const size = opts.size ?? 16;
  return `<p style="margin:${opts.margin ?? "0 0 16px"};font-family:${FONT};font-size:${size}px;line-height:1.65;color:${opts.color ?? BODY_TEXT}">${escapeHtml(text).replace(/\n/g, "<br>")}</p>`;
}

/**
 * Botón «a prueba de balas»: VML para Outlook de escritorio y un <a> con
 * fondo sólido para el resto. El ancho sale del largo del texto.
 */
export function mailButton(label: string, url: string, color: string = BRAND_NAVY): string {
  const href = escapeHtml(url);
  const text = escapeHtml(label);
  const width = Math.min(340, Math.max(200, Math.round(label.length * 10.5 + 80)));
  return `<table role="presentation" class="btn-table" cellspacing="0" cellpadding="0" border="0" style="margin:4px 0 0"><tr><td align="left">
<!--[if mso]><v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${href}" style="height:50px;v-text-anchor:middle;width:${width}px;" arcsize="8%" stroke="f" fillcolor="${color}"><w:anchorlock/><center style="color:#ffffff;font-family:Arial,sans-serif;font-size:16px;font-weight:bold;">${text}</center></v:roundrect><![endif]-->
<!--[if !mso]><!-- --><a href="${href}" class="btn" style="background-color:${color};border-radius:4px;color:#ffffff;display:inline-block;font-family:${FONT};font-size:16px;font-weight:700;line-height:50px;text-align:center;text-decoration:none;width:${width}px;-webkit-text-size-adjust:none;mso-hide:all">${text}</a><!--<![endif]-->
</td></tr></table>`;
}

/** Recuadro gris para lo secundario (condiciones de uso, aclaraciones). */
export function grayBox(input: { title?: string; paragraphs: string[] }): string {
  const title = input.title?.trim()
    ? `<p style="margin:0 0 10px;font-family:${FONT};font-size:14px;line-height:1.4;color:${INK};font-weight:700">${escapeHtml(input.title)}</p>`
    : "";
  const body = input.paragraphs
    .filter((p) => p.trim())
    .map((p, i, all) => paragraphHtml(p, { size: 14, margin: i === all.length - 1 ? "0" : "0 0 10px" }))
    .join("");
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:${BOX_BG};border-left:3px solid ${BRAND_NAVY}"><tr><td style="padding:18px 20px">${title}${body}</td></tr></table>`;
}

/** Encabezado blanco con el logo del portal, rótulo a la derecha («PORTAL SOUNDTEC») y la franja azul debajo. */
export function brandHeader(label: string, homeUrl: string = MAIL_ASSET_ORIGIN): string {
  const right = label.trim()
    ? `<td valign="middle" align="right" style="font-family:${FONT};font-size:11px;line-height:1.3;letter-spacing:2px;text-transform:uppercase;color:${BRAND_NAVY};font-weight:700">${escapeHtml(label)}</td>`
    : "";
  return `<tr><td class="px" bgcolor="#ffffff" style="background-color:#ffffff;padding:24px 48px 22px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr>
<td valign="middle" width="${MAIL_LOGO.width}"><a href="${escapeHtml(homeUrl)}" style="text-decoration:none"><img src="${MAIL_LOGO.src}" width="${MAIL_LOGO.width}" height="${MAIL_LOGO.height}" alt="${MAIL_LOGO.alt}" style="display:block;width:${MAIL_LOGO.width}px;height:${MAIL_LOGO.height}px;border:0;outline:none;color:${BRAND_NAVY};font-family:${FONT};font-size:18px;font-weight:700;letter-spacing:3px"></a></td>
${right}
</tr></table></td></tr>
<tr><td bgcolor="${BRAND_NAVY}" style="background-color:${BRAND_NAVY};height:8px;line-height:8px;font-size:1px">&nbsp;</td></tr>`;
}

/** Pie tipo firma dentro de la tarjeta. */
export function signatureFooter(extraLines: string[] = []): string {
  const extra = extraLines
    .filter(Boolean)
    .map((line) => `<p style="margin:10px 0 0;font-family:${FONT};font-size:11px;line-height:1.55;color:#8a94a6">${line}</p>`)
    .join("");
  return `<tr><td class="px" style="padding:24px 48px 28px;border-top:1px solid ${RULE};background-color:#fafbfc">
<p style="margin:0 0 8px;font-family:${FONT};font-size:11px;line-height:1.4;letter-spacing:1.5px;color:${BRAND_NAVY};font-weight:700">${escapeHtml(SIGNATURE.tagline)}</p>
<p style="margin:0;font-family:${FONT};font-size:13px;line-height:1.6;color:${MUTED_TEXT}">Tel. <a href="tel:+541145860400" style="color:${MUTED_TEXT};text-decoration:none">${escapeHtml(SOUNDTEC_PHONE)}</a> · <a href="mailto:${SOUNDTEC_SALES_EMAIL}" style="color:${MUTED_TEXT};text-decoration:none">${SOUNDTEC_SALES_EMAIL}</a></p>
<p style="margin:0;font-family:${FONT};font-size:13px;line-height:1.6"><a href="${MAIL_ASSET_ORIGIN}" style="color:${BRAND_NAVY};text-decoration:none;font-weight:600">${SIGNATURE.web}</a></p>
<p style="margin:0;font-family:${FONT};font-size:13px;line-height:1.6;color:${MUTED_TEXT}">${escapeHtml(SIGNATURE.address)}</p>
<p style="margin:10px 0 0;font-family:${FONT};font-size:11px;line-height:1.55;color:#8a94a6">Al usar el portal aceptás los <a href="${MAIL_ASSET_ORIGIN}/terminos" style="color:#8a94a6;text-decoration:underline">Términos y condiciones</a>.</p>
${extra}
</td></tr>`;
}

/** Firma en texto plano. */
export function signatureText(): string {
  return [SIGNATURE.tagline, SIGNATURE.contact, SIGNATURE.web, SIGNATURE.address].join("\n");
}

/** Texto oculto que los programas de mail muestran al lado del asunto. */
export function preheaderHtml(text: string): string {
  const clean = escapeHtml(text.replace(/\s+/g, " ").trim().slice(0, 150));
  return `<div style="display:none;font-size:1px;color:${PAGE_BG};line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all">${clean}${"&#8199;&#847; ".repeat(30)}</div>`;
}

/**
 * Documento completo: modo claro forzado, centrado a 600 px (con tabla
 * fantasma para Outlook) y la tarjeta blanca con `rows` adentro.
 */
export function mailDocument(input: { title: string; preheader: string; rows: string; after?: string; extraCss?: string }): string {
  return `<!doctype html>
<html lang="es" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<meta name="x-apple-disable-message-reformatting">
<meta name="format-detection" content="telephone=no,address=no,email=no,date=no,url=no">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escapeHtml(input.title)}</title>
<!--[if mso]><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml><![endif]-->
<style>
:root{color-scheme:light;supported-color-schemes:light}
body{margin:0!important;padding:0!important;width:100%!important}
a{color:${BRAND_NAVY}}
@media only screen and (max-width:480px){
.card{width:100%!important}
.px{padding-left:24px!important;padding-right:24px!important}
.h1{font-size:24px!important;line-height:1.25!important}
.btn-table{width:100%!important}
.btn{width:100%!important;box-sizing:border-box}
.col{display:block!important;width:100%!important;padding:0 0 14px 0!important}
.outer{padding:0!important}
}${input.extraCss ?? ""}
</style>
</head>
<body style="margin:0;padding:0;background-color:${PAGE_BG};-webkit-font-smoothing:antialiased;-webkit-text-size-adjust:100%">
${preheaderHtml(input.preheader)}
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="${PAGE_BG}" style="background-color:${PAGE_BG}"><tr><td class="outer" align="center" style="padding:32px 12px">
<!--[if mso]><table role="presentation" width="600" align="center" cellspacing="0" cellpadding="0" border="0"><tr><td><![endif]-->
<table role="presentation" class="card" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#ffffff" style="width:100%;max-width:600px;background-color:#ffffff;border:1px solid ${RULE};border-radius:6px;overflow:hidden">
${input.rows}
</table>
${input.after ?? ""}
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table>
</body>
</html>`;
}
