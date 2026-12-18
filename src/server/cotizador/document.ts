/**
 * Lo que ve el cliente de una cotización (link público, PDF y mail). Sale de
 * un solo modelo para que los tres digan lo mismo, y solo lleva datos para el
 * cliente: nada de costos, márgenes, reglas ni el historial interno.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { appUrl } from "@/lib/app-url";
import { effectiveStatus, lineSubtotal, lineUnitFinal, type CotizadorStatusKey, type EffectiveStatus, type QuoteTotals } from "@/lib/cotizador/core";
import { SOUNDTEC_PHONE, SOUNDTEC_SALES_EMAIL } from "@/lib/company-contact";
import { optimizedImage } from "@/lib/image-url";
import { totalsOf, type LoadedQuote } from "./quotes";

export interface ClientQuoteLine {
  name: string;
  brand: string | null;
  code: string | null;
  imageUrl: string | null;
  quantity: number;
  note: string | null;
  unitUsd: number;
  /** Precio antes del descuento especial aprobado (si hubo). */
  unitBeforeUsd: number | null;
  subtotalUsd: number;
}

export interface ClientQuoteDoc {
  number: string;
  status: EffectiveStatus;
  issuedAt: Date;
  validUntil: Date | null;
  clientName: string | null;
  contactName: string | null;
  seller: { name: string; email: string | null; phone: string | null };
  lines: ClientQuoteLine[];
  totals: QuoteTotals;
  notes: string | null;
  terms: string | null;
  publicUrl: string;
  pdfUrl: string;
}

export function publicQuoteUrl(token: string): string {
  return `${appUrl()}/cotizacion/${token}`;
}

export function publicPdfUrl(token: string): string {
  return `${appUrl()}/api/cotizacion/${token}/pdf`;
}

export async function clientQuoteDoc(quote: LoadedQuote): Promise<ClientQuoteDoc> {
  const seller = await prisma.user.findUnique({ where: { id: quote.ownerId }, select: { name: true, email: true, phone: true } });
  return {
    number: quote.number,
    status: effectiveStatus(quote.status as CotizadorStatusKey, quote.validUntil),
    issuedAt: quote.sentAt ?? quote.createdAt,
    validUntil: quote.validUntil,
    clientName: quote.client?.name ?? null,
    contactName: quote.client?.contactName ?? null,
    seller: { name: seller?.name ?? "SOUNDTEC", email: seller?.email && !seller.email.endsWith(".test") ? seller.email : SOUNDTEC_SALES_EMAIL, phone: seller?.phone ?? SOUNDTEC_PHONE },
    lines: quote.items.map((i) => {
      const line = { quantity: i.quantity, unitPriceUsd: Number(i.unitPriceUsd), approvedDiscountPercent: i.approvedDiscountPercent == null ? null : Number(i.approvedDiscountPercent) };
      const unitUsd = lineUnitFinal(line);
      return {
        name: i.name,
        brand: i.brand,
        code: i.code,
        imageUrl: i.imageUrl,
        quantity: i.quantity,
        note: i.note,
        unitUsd,
        unitBeforeUsd: unitUsd < line.unitPriceUsd ? line.unitPriceUsd : null,
        subtotalUsd: lineSubtotal(line),
      };
    }),
    totals: totalsOf(quote),
    notes: quote.notes,
    terms: quote.terms,
    publicUrl: publicQuoteUrl(quote.shareToken),
    pdfUrl: publicPdfUrl(quote.shareToken),
  };
}

// ─── PDF ─────────────────────────────────────────────────────────────────────

const esc = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const usd = (n: number) => `USD ${n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const date = (d: Date) => d.toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Argentina/Buenos_Aires" });

async function logoSrc(): Promise<string> {
  try {
    const bytes = await readFile(path.join(process.cwd(), "public", "landing", "logo_soundtec.png"));
    return `data:image/png;base64,${bytes.toString("base64")}`;
  } catch {
    return `${appUrl()}/landing/logo_soundtec.png`;
  }
}

/** Foto chica (las de los fabricantes vienen enormes y el PDF pesaba megas). */
function thumb(url: string): string {
  const small = optimizedImage(url, 256) ?? url;
  return small.startsWith("/") ? `${appUrl()}${small}` : small;
}

/** HTML A4 de la cotización (lo pasa a PDF html-to-pdf). */
export async function quotePdfHtml(doc: ClientQuoteDoc): Promise<string> {
  const logo = await logoSrc();
  const rows = doc.lines
    .map(
      (l, i) => `<tr>
  <td class="n">${i + 1}</td>
  <td class="img">${l.imageUrl ? `<img src="${esc(thumb(l.imageUrl))}" alt="">` : ""}</td>
  <td class="desc"><div class="name">${esc(l.name)}</div><div class="meta">${esc([l.brand, l.code].filter(Boolean).join(" · "))}</div>${l.note ? `<div class="note">${esc(l.note)}</div>` : ""}</td>
  <td class="q">${l.quantity}</td>
  <td class="m">${l.unitBeforeUsd ? `<div class="before">${usd(l.unitBeforeUsd)}</div>` : ""}${usd(l.unitUsd)}</td>
  <td class="m strong">${usd(l.subtotalUsd)}</td>
</tr>`
    )
    .join("");
  const discountRow = doc.totals.discountUsd > 0
    ? `<tr><td>Subtotal</td><td>${usd(doc.totals.subtotalUsd)}</td></tr><tr><td>Descuento especial (${doc.totals.discountPercent.toLocaleString("es-AR")} %)</td><td>− ${usd(doc.totals.discountUsd)}</td></tr>`
    : "";
  const terms = doc.terms?.trim() ? `<section class="box"><h3>Condiciones</h3>${doc.terms.split("\n").filter((x) => x.trim()).map((x) => `<p>${esc(x)}</p>`).join("")}</section>` : "";
  const notes = doc.notes?.trim() ? `<section class="box"><h3>Observaciones</h3>${doc.notes.split("\n").map((x) => `<p>${esc(x)}</p>`).join("")}</section>` : "";
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${esc(doc.number)}</title>
<style>
@page { size: A4; margin: 14mm 13mm 16mm; }
* { box-sizing: border-box; }
body { font-family: Inter, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #0f172a; font-size: 11.5px; margin: 0; }
header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #1e3553; padding-bottom: 12px; }
header img { height: 46px; }
.doc { text-align: right; }
.doc .kicker { font-size: 10px; letter-spacing: 1.5px; text-transform: uppercase; color: #64748b; }
.doc .num { font-size: 22px; font-weight: 700; color: #1e3553; margin-top: 2px; }
.doc .dates { color: #334155; margin-top: 4px; line-height: 1.5; }
.parties { display: flex; gap: 16px; margin: 14px 0 12px; }
.parties > div { flex: 1; background: #f4f6fa; border-radius: 8px; padding: 10px 12px; }
.parties .label { font-size: 9.5px; letter-spacing: 1.2px; text-transform: uppercase; color: #64748b; margin-bottom: 3px; }
.parties .big { font-size: 14px; font-weight: 700; }
table.items { width: 100%; border-collapse: collapse; }
table.items th { text-align: left; font-size: 9.5px; letter-spacing: 1px; text-transform: uppercase; color: #64748b; border-bottom: 1px solid #cbd5e1; padding: 6px 6px; }
table.items td { border-bottom: 1px solid #e5e7eb; padding: 7px 6px; vertical-align: middle; }
table.items tr { page-break-inside: avoid; }
td.n { width: 22px; color: #94a3b8; }
td.img { width: 52px; } td.img img { width: 46px; height: 38px; object-fit: contain; }
td.desc .name { font-weight: 600; font-size: 12px; } td.desc .meta { color: #64748b; font-size: 10px; margin-top: 1px; } td.desc .note { color: #334155; font-size: 10.5px; margin-top: 3px; font-style: italic; }
td.q { text-align: center; width: 40px; font-weight: 600; } th.q { text-align: center; }
td.m, th.m { text-align: right; white-space: nowrap; width: 96px; } td.strong { font-weight: 700; }
.before { color: #94a3b8; text-decoration: line-through; font-size: 10px; }
.totals { margin-top: 10px; display: flex; justify-content: flex-end; }
.totals table { border-collapse: collapse; min-width: 270px; }
.totals td { padding: 4px 0 4px 18px; text-align: right; color: #334155; }
.totals tr.total td { font-size: 17px; font-weight: 700; color: #1e3553; border-top: 2px solid #1e3553; padding-top: 7px; }
.iva { text-align: right; color: #64748b; font-size: 10.5px; margin-top: 3px; }
.box { margin-top: 14px; border: 1px solid #e5e7eb; border-radius: 8px; padding: 9px 12px; page-break-inside: avoid; }
.box h3 { margin: 0 0 4px; font-size: 10px; letter-spacing: 1.2px; text-transform: uppercase; color: #1e3553; }
.box p { margin: 2px 0; line-height: 1.45; }
footer { margin-top: 16px; color: #64748b; font-size: 10px; border-top: 1px solid #e5e7eb; padding-top: 8px; display: flex; justify-content: space-between; }
</style></head><body>
<header>
  <img src="${logo}" alt="SOUNDTEC">
  <div class="doc"><div class="kicker">Cotización</div><div class="num">${esc(doc.number)}</div>
  <div class="dates">Fecha: ${date(doc.issuedAt)}${doc.validUntil ? `<br>Vale hasta: <strong>${date(doc.validUntil)}</strong>` : ""}</div></div>
</header>
<div class="parties">
  <div><div class="label">Para</div><div class="big">${esc(doc.clientName ?? "—")}</div>${doc.contactName ? `<div>${esc(doc.contactName)}</div>` : ""}</div>
  <div><div class="label">Te atiende</div><div class="big">${esc(doc.seller.name)}</div><div>${esc([doc.seller.email, doc.seller.phone].filter(Boolean).join(" · "))}</div></div>
</div>
<table class="items"><thead><tr><th></th><th></th><th>Producto</th><th class="q">Cant.</th><th class="m">Precio c/u</th><th class="m">Subtotal</th></tr></thead><tbody>${rows}</tbody></table>
<div class="totals"><table>${discountRow}<tr class="total"><td>Total</td><td>${usd(doc.totals.totalUsd)} + IVA</td></tr></table></div>
<p class="iva">Precios en dólares estadounidenses (USD). No incluyen IVA.</p>
${notes}${terms}
<footer><span>SOUNDTEC · Equipamiento audiovisual para tus proyectos · ${esc(SOUNDTEC_PHONE)} · ${esc(SOUNDTEC_SALES_EMAIL)}</span><span>Online: ${esc(doc.publicUrl.replace(/^https?:\/\//, ""))}</span></footer>
</body></html>`;
}

export function pdfFileName(number: string, clientName: string | null): string {
  const client = (clientName ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  return `SOUNDTEC-${number}${client ? `-${client}` : ""}.pdf`;
}
