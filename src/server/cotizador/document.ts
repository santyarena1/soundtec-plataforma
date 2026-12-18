/**
 * Lo que ve el cliente de una cotización (link público, PDF y mail). Sale de
 * un solo modelo para que los tres digan lo mismo, y solo lleva datos para el
 * cliente: nada de costos, márgenes, reglas ni el historial interno.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { appUrl } from "@/lib/app-url";
import { effectiveStatus, lineSubtotal, lineUnitFinal, quoteDate, VALIDITY_LABEL, type CotizadorStatusKey, type EffectiveStatus, type QuoteTotals } from "@/lib/cotizador/core";
import { briefText, lineImages, sellerWhatsAppHref, sellerWhatsAppNumber, whatsAppDisplay } from "@/lib/cotizador/public-view";
import { SOUNDTEC_PHONE, SOUNDTEC_SALES_EMAIL } from "@/lib/company-contact";
import { customerHiddenCategoryIds } from "@/lib/customer-hidden-categories";
import { GALLERY_IMAGE_ORDER } from "@/lib/product-media";
import { optimizedImage } from "@/lib/image-url";
import { totalsOf, type LoadedQuote } from "./quotes";

export interface ClientQuoteLine {
  name: string;
  brand: string | null;
  code: string | null;
  /** Modelo del fabricante, si dice algo distinto del nombre. */
  model: string | null;
  /** Descripción breve del producto (una o dos líneas). */
  description: string | null;
  imageUrl: string | null;
  /** Todas las fotos del producto (para verlas en grande desde el link). */
  images: string[];
  /** Producto con ficha para el cliente dentro del link (null si no hay). */
  sheetProductId: string | null;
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
  clientTaxId: string | null;
  /** Sin teléfono para llamar: solo mail y WhatsApp (si el vendedor tiene celular cargado). */
  seller: { name: string; email: string | null; whatsappHref: string | null; whatsappDisplay: string | null };
  lines: ClientQuoteLine[];
  totals: QuoteTotals;
  notes: string | null;
  terms: string | null;
  publicUrl: string;
  pdfUrl: string;
  termsUrl: string;
}

export function publicQuoteUrl(token: string): string {
  return `${appUrl()}/cotizacion/${token}`;
}

export function publicPdfUrl(token: string): string {
  return `${appUrl()}/api/cotizacion/${token}/pdf`;
}

interface LineProduct {
  id: string;
  categoryId: string | null;
  normalizedName: string | null;
  modelNumber: string | null;
  shortDescription: string | null;
  images: Array<{ url: string }>;
}

/** Datos del catálogo de cada producto cotizado (fotos, modelo, descripción breve). Solo productos activos. */
async function lineProducts(productIds: string[]): Promise<Map<string, LineProduct & { hasSheet: boolean }>> {
  if (!productIds.length) return new Map();
  const [rows, hidden] = await Promise.all([
    prisma.product.findMany({
      where: { id: { in: productIds }, isActive: true },
      select: { id: true, categoryId: true, normalizedName: true, modelNumber: true, shortDescription: true, images: { orderBy: GALLERY_IMAGE_ORDER, select: { url: true }, take: 20 } },
    }),
    customerHiddenCategoryIds(),
  ]);
  // Rubros que solo ve el equipo (Indumentaria): se cotizan igual, pero sin ficha para el cliente.
  return new Map(rows.map((p) => [p.id, { ...p, hasSheet: !(p.categoryId && hidden.includes(p.categoryId)) }]));
}

export async function clientQuoteDoc(quote: LoadedQuote): Promise<ClientQuoteDoc> {
  const productIds = [...new Set(quote.items.map((i) => i.productId).filter((id): id is string => !!id))];
  const [seller, products] = await Promise.all([
    prisma.user.findUnique({ where: { id: quote.ownerId }, select: { name: true, email: true, phone: true } }),
    lineProducts(productIds),
  ]);
  return {
    number: quote.number,
    status: effectiveStatus(quote.status as CotizadorStatusKey, quote.validUntil),
    issuedAt: quote.sentAt ?? quote.createdAt,
    validUntil: quote.validUntil,
    clientName: quote.client?.name ?? null,
    contactName: quote.client?.contactName ?? null,
    clientTaxId: quote.client?.taxId?.trim() || null,
    seller: {
      name: seller?.name ?? "SOUNDTEC",
      email: seller?.email && !seller.email.endsWith(".test") ? seller.email : SOUNDTEC_SALES_EMAIL,
      whatsappHref: sellerWhatsAppHref(seller?.phone, quote.number, seller?.name),
      whatsappDisplay: whatsAppDisplay(sellerWhatsAppNumber(seller?.phone)),
    },
    lines: quote.items.map((i) => {
      const line = { quantity: i.quantity, unitPriceUsd: Number(i.unitPriceUsd), approvedDiscountPercent: i.approvedDiscountPercent == null ? null : Number(i.approvedDiscountPercent) };
      const unitUsd = lineUnitFinal(line);
      const product = i.productId ? products.get(i.productId) : undefined;
      const model = product?.modelNumber?.trim() || null;
      return {
        name: i.name,
        brand: i.brand,
        code: i.code,
        model: model && model.toLowerCase() !== i.name.trim().toLowerCase() && model !== i.code ? model : null,
        description: briefText(product?.shortDescription && product.shortDescription.trim().toLowerCase() !== i.name.trim().toLowerCase() ? product.shortDescription : null),
        imageUrl: i.imageUrl,
        images: lineImages(i.imageUrl, product?.images.map((img) => img.url) ?? []),
        sheetProductId: product?.hasSheet ? product.id : null,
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
    termsUrl: `${appUrl()}/terminos`,
  };
}

// ─── PDF ─────────────────────────────────────────────────────────────────────

const esc = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const usd = (n: number) => `USD ${n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const date = quoteDate;
const bare = (url: string) => url.replace(/^https?:\/\//, "");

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

function pdfRow(l: ClientQuoteLine, i: number): string {
  const kicker = [l.brand, l.model ? `Modelo ${l.model}` : null].filter(Boolean).join(" · ");
  return `<tr>
  <td class="n">${i + 1}</td>
  <td class="img">${l.imageUrl ? `<img src="${esc(thumb(l.imageUrl))}" alt="">` : ""}</td>
  <td class="desc">${kicker ? `<div class="meta">${esc(kicker)}</div>` : ""}<div class="name">${esc(l.name)}</div>${l.description ? `<div class="brief">${esc(l.description)}</div>` : ""}${l.code ? `<div class="code">Cód. ${esc(l.code)}</div>` : ""}${l.note ? `<div class="note">${esc(l.note)}</div>` : ""}</td>
  <td class="q">${l.quantity}</td>
  <td class="m">${l.unitBeforeUsd ? `<div class="before">${usd(l.unitBeforeUsd)}</div>` : ""}${usd(l.unitUsd)}</td>
  <td class="m strong">${usd(l.subtotalUsd)}</td>
</tr>`;
}

const PDF_CSS = `
@page { size: A4; margin: 14mm 13mm 16mm; }
* { box-sizing: border-box; }
body { font-family: Inter, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #0f172a; font-size: 11.5px; margin: 0; }
header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 3px solid #1e3553; padding-bottom: 12px; }
header img { height: 48px; }
.doc { text-align: right; }
.doc .kicker { font-size: 10px; letter-spacing: 1.5px; text-transform: uppercase; color: #64748b; }
.doc .num { font-size: 24px; font-weight: 700; color: #1e3553; margin-top: 2px; }
.doc .dates { color: #334155; margin-top: 4px; line-height: 1.55; }
.doc .valid { display: inline-block; margin-top: 4px; background: #eaf1fd; color: #0f4fd1; border-radius: 6px; padding: 3px 8px; font-weight: 600; }
.doc .valid.expired { background: #fef3c7; color: #92400e; }
.parties { display: flex; gap: 12px; margin: 14px 0 14px; }
.parties > div { flex: 1; background: #f4f6fa; border-radius: 8px; padding: 10px 12px; line-height: 1.5; }
.parties .label { font-size: 9.5px; letter-spacing: 1.2px; text-transform: uppercase; color: #64748b; margin-bottom: 2px; }
.parties .big { font-size: 14px; font-weight: 700; color: #0f172a; }
.parties .muted { color: #475569; }
table.items { width: 100%; border-collapse: collapse; }
table.items th { text-align: left; font-size: 9.5px; letter-spacing: 1px; text-transform: uppercase; color: #fff; background: #1e3553; padding: 7px 6px; }
table.items th:first-child { border-radius: 6px 0 0 6px; } table.items th:last-child { border-radius: 0 6px 6px 0; }
table.items td { border-bottom: 1px solid #e5e7eb; padding: 8px 6px; vertical-align: middle; }
table.items tr { page-break-inside: avoid; }
td.n { width: 22px; color: #94a3b8; }
td.img { width: 58px; } td.img img { width: 52px; height: 42px; object-fit: contain; }
td.desc .meta { color: #64748b; font-size: 9.5px; letter-spacing: .6px; text-transform: uppercase; font-weight: 600; }
td.desc .name { font-weight: 700; font-size: 12.5px; margin-top: 1px; }
td.desc .brief { color: #334155; font-size: 10.5px; margin-top: 2px; line-height: 1.4; }
td.desc .code { color: #94a3b8; font-size: 9.5px; margin-top: 2px; }
td.desc .note { color: #334155; font-size: 10.5px; margin-top: 3px; font-style: italic; }
td.q { text-align: center; width: 40px; font-weight: 600; } th.q { text-align: center !important; }
td.m, th.m { text-align: right !important; white-space: nowrap; width: 96px; } td.strong { font-weight: 700; }
.before { color: #94a3b8; text-decoration: line-through; font-size: 10px; }
.totals { margin-top: 12px; display: flex; justify-content: flex-end; }
.totals table { border-collapse: collapse; min-width: 290px; }
.totals td { padding: 4px 0 4px 18px; text-align: right; color: #334155; }
.totals tr.total td { font-size: 18px; font-weight: 700; color: #1e3553; border-top: 2px solid #1e3553; padding-top: 8px; }
.totals .iva { font-size: 13px; color: #475569; }
.ivanote { text-align: right; color: #64748b; font-size: 10.5px; margin-top: 3px; }
.box { margin-top: 14px; border: 1px solid #e5e7eb; border-left: 3px solid #1e3553; border-radius: 6px; padding: 9px 12px; page-break-inside: avoid; }
.box h3 { margin: 0 0 5px; font-size: 10px; letter-spacing: 1.2px; text-transform: uppercase; color: #1e3553; }
.box ul { margin: 0; padding-left: 16px; } .box li, .box p { margin: 2px 0; line-height: 1.45; }
footer { margin-top: 18px; color: #64748b; font-size: 9.8px; border-top: 1px solid #e5e7eb; padding-top: 8px; display: flex; justify-content: space-between; gap: 12px; line-height: 1.5; }
footer strong { color: #1e3553; }
`;

/** HTML A4 de la cotización (lo pasa a PDF html-to-pdf). */
export async function quotePdfHtml(doc: ClientQuoteDoc): Promise<string> {
  const logo = await logoSrc();
  const expired = doc.status === "EXPIRED";
  const discountRow = doc.totals.discountUsd > 0
    ? `<tr><td>Subtotal</td><td>${usd(doc.totals.subtotalUsd)}</td></tr><tr><td>Descuento especial (${doc.totals.discountPercent.toLocaleString("es-AR")} %)</td><td>− ${usd(doc.totals.discountUsd)}</td></tr>`
    : "";
  const terms = doc.terms?.trim() ? `<section class="box"><h3>Condiciones comerciales</h3><ul>${doc.terms.split("\n").filter((x) => x.trim()).map((x) => `<li>${esc(x)}</li>`).join("")}</ul></section>` : "";
  const notes = doc.notes?.trim() ? `<section class="box"><h3>Observaciones</h3>${doc.notes.split("\n").map((x) => `<p>${esc(x)}</p>`).join("")}</section>` : "";
  const validity = doc.validUntil
    ? `<div class="valid${expired ? " expired" : ""}">${expired ? `Venció el ${date(doc.validUntil)}` : `${VALIDITY_LABEL}: hasta el ${date(doc.validUntil)}`}</div>`
    : "";
  const sellerContact = [
    doc.seller.email ? `<div class="muted">${esc(doc.seller.email)}</div>` : "",
    doc.seller.whatsappHref && doc.seller.whatsappDisplay ? `<div class="muted">WhatsApp: <a href="${esc(doc.seller.whatsappHref)}">${esc(doc.seller.whatsappDisplay)}</a></div>` : "",
  ].join("");
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${esc(doc.number)}</title><style>${PDF_CSS}</style></head><body>
<header>
  <img src="${logo}" alt="SOUNDTEC">
  <div class="doc"><div class="kicker">Cotización</div><div class="num">${esc(doc.number)}</div>
  <div class="dates">Fecha de emisión: <strong>${date(doc.issuedAt)}</strong></div>${validity}</div>
</header>
<div class="parties">
  <div><div class="label">Cliente</div><div class="big">${esc(doc.clientName ?? "—")}</div>${doc.contactName ? `<div class="muted">Atención: ${esc(doc.contactName)}</div>` : ""}${doc.clientTaxId ? `<div class="muted">CUIT ${esc(doc.clientTaxId)}</div>` : ""}</div>
  <div><div class="label">Vendedor</div><div class="big">${esc(doc.seller.name)}</div>${sellerContact}</div>
</div>
<table class="items"><thead><tr><th></th><th></th><th>Producto</th><th class="q">Cant.</th><th class="m">Precio unitario</th><th class="m">Subtotal</th></tr></thead><tbody>${doc.lines.map(pdfRow).join("")}</tbody></table>
<div class="totals"><table>${discountRow}<tr class="total"><td>Total</td><td>${usd(doc.totals.totalUsd)} <span class="iva">+ IVA</span></td></tr></table></div>
<p class="ivanote">Precios en dólares estadounidenses (USD). No incluyen IVA.</p>
${notes}${terms}
<footer><span><strong>SOUNDTEC</strong> · ${esc(SOUNDTEC_PHONE)} · ${esc(SOUNDTEC_SALES_EMAIL)}<br>Términos y condiciones: ${esc(bare(doc.termsUrl))}</span><span style="text-align:right">Ver online, con fotos y fichas:<br>${esc(bare(doc.publicUrl))}</span></footer>
</body></html>`;
}

export function pdfFileName(number: string, clientName: string | null): string {
  const client = (clientName ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  return `SOUNDTEC-${number}${client ? `-${client}` : ""}.pdf`;
}
