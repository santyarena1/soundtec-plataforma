/**
 * Mail de la cotización al cliente, con la plantilla de mails del sistema
 * (renderTransactional) y el servicio de envío de siempre (registro en
 * «Últimos envíos», tope por hora). Lleva el detalle, el total + IVA, el link
 * para verla online y el link para bajar el PDF.
 */
import { appUrl } from "@/lib/app-url";
import { formatUsdPlain } from "@/lib/cotizador/core";
import { renderTransactional, type RenderedMail } from "@/lib/mail/transactional/template";
import { sendTransactional } from "@/server/mail/transactional";
import type { ClientQuoteDoc } from "./document";

const date = (d: Date) => d.toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Argentina/Buenos_Aires" });

export function quoteMail(doc: ClientQuoteDoc, message: string | null): RenderedMail {
  const hello = doc.contactName?.trim() ? `Hola ${doc.contactName.trim().split(/\s+/)[0]}:` : "Hola:";
  const paragraphs = [
    hello,
    message?.trim() || `Te paso la cotización ${doc.number} que preparamos para ${doc.clientName ?? "vos"}${doc.clientName?.trim().endsWith(".") ? "" : "."} Abajo está el detalle; con el botón la ves completa y la podés bajar en PDF.`,
  ];
  return renderTransactional(
    {
      subject: `Cotización ${doc.number} · SOUNDTEC`,
      kicker: "Cotización",
      title: `${doc.number} · ${formatUsdPlain(doc.totals.totalUsd)} + IVA`,
      paragraphs,
      sections: [
        {
          title: "Detalle",
          aside: `${doc.lines.length} ${doc.lines.length === 1 ? "producto" : "productos"}`,
          rows: doc.lines.slice(0, 30).map((l) => ({
            label: `${l.quantity} × ${l.name}`,
            value: formatUsdPlain(l.subtotalUsd),
            hint: [l.brand, `${formatUsdPlain(l.unitUsd)} c/u`].filter(Boolean).join(" · "),
          })),
          more: doc.lines.length > 30 ? { label: "Ver el resto", url: doc.publicUrl } : undefined,
        },
      ],
      details: [
        ...(doc.totals.discountUsd > 0 ? [{ label: "Descuento especial", value: `− ${formatUsdPlain(doc.totals.discountUsd)}` }] : []),
        { label: "Total", value: `${formatUsdPlain(doc.totals.totalUsd)} + IVA` },
        ...(doc.validUntil ? [{ label: "Vale hasta", value: date(doc.validUntil) }] : []),
        { label: "Te atiende", value: [doc.seller.name, doc.seller.email, doc.seller.phone].filter(Boolean).join(" · ") },
        { label: "PDF", value: doc.pdfUrl },
      ],
      button: { label: "Ver la cotización", url: doc.publicUrl },
      note: "Precios en dólares estadounidenses (USD), no incluyen IVA. Si tenés dudas, respondé este mail o escribile a tu vendedor.",
    },
    appUrl()
  );
}

export async function sendQuoteMail(doc: ClientQuoteDoc, to: string, message: string | null): Promise<{ sent: boolean; queued: boolean; error: string | null }> {
  const mail = quoteMail(doc, message);
  const result = await sendTransactional({ kind: "cotizador_quote", to: [to], ...mail });
  return { sent: result.sent, queued: result.status === "QUEUED", error: result.sent ? null : result.error ?? null };
}
