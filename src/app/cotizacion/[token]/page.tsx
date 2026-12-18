import { notFound } from "next/navigation";
import { headers } from "next/headers";
import type { Metadata } from "next";
import { CalendarClock, Download, ImageOff, Mail, Phone } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { getViewerSession } from "@/lib/auth-helpers";
import { isPanelRole } from "@/lib/permissions";
import { optimizedImage } from "@/lib/image-url";
import { formatUsd } from "@/lib/utils";
import { loadQuote, recordPublicView } from "@/server/cotizador/quotes";
import { clientQuoteDoc } from "@/server/cotizador/document";

export const dynamic = "force-dynamic";

const PREVIEW_BOTS = /facebookexternalhit|facebot|whatsapp|twitterbot|linkedinbot|slackbot|telegrambot|discordbot|skypeuripreview|googlebot|bingbot|applebot|embedly|iframely/i;
const TOKEN = /^[A-Za-z0-9_-]{20,80}$/;

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params;
  const row = TOKEN.test(token) ? await prisma.cotizadorQuote.findUnique({ where: { shareToken: token }, select: { number: true } }) : null;
  return {
    title: row ? `Cotización ${row.number} · SOUNDTEC` : "Cotización · SOUNDTEC",
    robots: { index: false, follow: false },
  };
}

const date = (d: Date) => d.toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Argentina/Buenos_Aires" });

/**
 * Link que recibe el cliente: la cotización lista para leer, sin login, con
 * fotos, precios, total + IVA, vencimiento y el PDF. Es solo para ver: el
 * estado «Aceptada» lo marca el vendedor. Abrirlo la deja «Vista».
 */
export default async function PublicQuotePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!TOKEN.test(token)) notFound();
  const row = await prisma.cotizadorQuote.findUnique({ where: { shareToken: token }, select: { id: true } });
  const quote = row ? await loadQuote(row.id) : null;
  if (!quote || !quote.items.length) notFound();

  // Cuenta como «Vista» solo si la abre el cliente: no el equipo ni los lectores de vista previa de WhatsApp.
  const [session, requestHeaders] = await Promise.all([getViewerSession(), headers()]);
  const isBot = PREVIEW_BOTS.test(requestHeaders.get("user-agent") ?? "");
  if (!isBot && !isPanelRole(session?.user.role)) {
    await recordPublicView(quote.id).catch((error) => console.error("[cotizador] no se pudo registrar la vista", error));
  }

  const doc = await clientQuoteDoc(quote);
  const expired = doc.status === "EXPIRED";

  return (
    <div className="min-h-dvh bg-secondary/40">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/landing/logo_soundtec.png" alt="SOUNDTEC" className="h-10 w-auto sm:h-12" />
          <a
            href={`/api/cotizacion/${token}/pdf`}
            className="inline-flex h-11 items-center gap-2 rounded-lg bg-primary px-4 text-[15px] font-semibold text-primary-foreground shadow-sm hover:bg-primary/90"
          >
            <Download className="h-4 w-4" aria-hidden /> Descargar PDF
          </a>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-5 px-4 py-6 sm:px-6 sm:py-8">
        <section className="rounded-2xl border border-border bg-card p-5 shadow-card sm:p-7">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">Cotización</p>
          <div className="mt-1 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
            <h1 className="text-3xl font-bold tracking-tight text-primary sm:text-4xl">{doc.number}</h1>
            <p className="text-[15px] text-muted-foreground">Fecha: {date(doc.issuedAt)}</p>
          </div>
          {doc.clientName ? (
            <p className="mt-3 text-lg">
              Para <strong className="font-semibold">{doc.clientName}</strong>
              {doc.contactName ? <span className="text-muted-foreground"> · {doc.contactName}</span> : null}
            </p>
          ) : null}
          {doc.validUntil ? (
            <p className={`mt-3 inline-flex items-center gap-2 rounded-lg px-3 py-2 text-[15px] font-medium ${expired ? "bg-warning/10 text-warning" : "bg-secondary text-primary"}`}>
              <CalendarClock className="h-4 w-4" aria-hidden />
              {expired ? `Venció el ${date(doc.validUntil)}: consultá los precios actualizados con tu vendedor.` : `Vale hasta el ${date(doc.validUntil)}`}
            </p>
          ) : null}
        </section>

        <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-card" aria-label="Productos">
          <ul className="divide-y divide-border">
            {doc.lines.map((line, i) => (
              <li key={i} className="flex gap-4 p-4 sm:p-5">
                <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-white p-1.5 sm:h-24 sm:w-24">
                  {line.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={optimizedImage(line.imageUrl, 256) ?? line.imageUrl} alt="" className="h-full w-full object-contain" loading="lazy" />
                  ) : (
                    <ImageOff className="h-6 w-6 text-muted-foreground/40" aria-hidden />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{[line.brand, line.code].filter(Boolean).join(" · ")}</p>
                  <p className="mt-0.5 text-[17px] font-semibold leading-snug">{line.name}</p>
                  {line.note ? <p className="mt-1 text-[15px] italic text-foreground/75">{line.note}</p> : null}
                  <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <p className="text-[15px] text-muted-foreground">
                      {line.quantity} × {line.unitBeforeUsd ? <span className="mr-1 line-through">{formatUsd(line.unitBeforeUsd)}</span> : null}
                      {formatUsd(line.unitUsd)}
                    </p>
                    <p className="text-lg font-bold tabular-nums">{formatUsd(line.subtotalUsd)}</p>
                  </div>
                </div>
              </li>
            ))}
          </ul>
          <div className="space-y-1.5 border-t-2 border-primary/20 bg-secondary/30 p-5 sm:p-6">
            {doc.totals.discountUsd > 0 ? (
              <>
                <p className="flex justify-between text-[15px]"><span>Subtotal</span><span className="tabular-nums">{formatUsd(doc.totals.subtotalUsd)}</span></p>
                <p className="flex justify-between text-[15px] text-primary"><span>Descuento especial ({doc.totals.discountPercent.toLocaleString("es-AR")} %)</span><span className="tabular-nums">− {formatUsd(doc.totals.discountUsd)}</span></p>
              </>
            ) : null}
            <p className="flex items-baseline justify-between gap-3">
              <span className="text-lg font-semibold">Total</span>
              <span className="text-right">
                <span className="text-3xl font-bold tabular-nums text-primary">{formatUsd(doc.totals.totalUsd)}</span>
                <span className="ml-2 text-lg font-semibold text-muted-foreground">+ IVA</span>
              </span>
            </p>
            <p className="text-right text-sm text-muted-foreground">Precios en dólares estadounidenses. No incluyen IVA.</p>
          </div>
        </section>

        {doc.notes?.trim() ? (
          <section className="rounded-2xl border border-border bg-card p-5 shadow-card sm:p-6">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-primary">Observaciones</h2>
            <p className="mt-2 whitespace-pre-line text-[16px] leading-relaxed">{doc.notes}</p>
          </section>
        ) : null}

        {doc.terms?.trim() ? (
          <section className="rounded-2xl border border-border bg-card p-5 shadow-card sm:p-6">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-primary">Condiciones</h2>
            <ul className="mt-2 space-y-1 text-[15px] leading-relaxed text-foreground/85">
              {doc.terms.split("\n").filter((t) => t.trim()).map((t, i) => (
                <li key={i}>{t}</li>
              ))}
            </ul>
          </section>
        ) : null}

        <section className="rounded-2xl border border-border bg-card p-5 shadow-card sm:p-6">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-primary">Te atiende</h2>
          <p className="mt-2 text-lg font-semibold">{doc.seller.name}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {doc.seller.email ? (
              <a href={`mailto:${doc.seller.email}?subject=${encodeURIComponent(`Cotización ${doc.number}`)}`} className="inline-flex h-11 items-center gap-2 rounded-lg border border-border px-4 text-[15px] font-medium hover:bg-secondary">
                <Mail className="h-4 w-4" aria-hidden /> {doc.seller.email}
              </a>
            ) : null}
            {doc.seller.phone ? (
              <a href={`tel:${doc.seller.phone.replace(/[^\d+]/g, "")}`} className="inline-flex h-11 items-center gap-2 rounded-lg border border-border px-4 text-[15px] font-medium hover:bg-secondary">
                <Phone className="h-4 w-4" aria-hidden /> {doc.seller.phone}
              </a>
            ) : null}
          </div>
        </section>

        <p className="pb-6 text-center text-xs text-muted-foreground">SOUNDTEC · Equipamiento audiovisual para tus proyectos</p>
      </main>
    </div>
  );
}
