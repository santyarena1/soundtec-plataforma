import { notFound } from "next/navigation";
import { headers } from "next/headers";
import type { Metadata } from "next";
import Link from "next/link";
import { CalendarClock, CalendarDays, FileText, ImageOff, Images, TriangleAlert } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { getViewerSession } from "@/lib/auth-helpers";
import { isPanelRole } from "@/lib/permissions";
import { formatUsd } from "@/lib/utils";
import { expiredText, quoteDate, VALIDITY_LABEL } from "@/lib/cotizador/core";
import { recordPublicView } from "@/server/cotizador/quotes";
import { clientQuoteDoc, type ClientQuoteLine } from "@/server/cotizador/document";
import { isQuoteToken, quoteByToken } from "@/server/cotizador/public-link";
import { PhotoButton } from "@/components/cotizador/public/photo-lightbox";
import { BTN_OUTLINE, MobileActionBar, QuoteFooter, QuoteTopBar, SellerButtons } from "./quote-chrome";

export const dynamic = "force-dynamic";

const PREVIEW_BOTS = /facebookexternalhit|facebot|whatsapp|twitterbot|linkedinbot|slackbot|telegrambot|discordbot|skypeuripreview|googlebot|bingbot|applebot|embedly|iframely/i;

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params;
  const row = isQuoteToken(token) ? await prisma.cotizadorQuote.findUnique({ where: { shareToken: token }, select: { number: true } }) : null;
  return {
    title: row ? `Cotización ${row.number} · SOUNDTEC` : "Cotización · SOUNDTEC",
    robots: { index: false, follow: false },
  };
}

const KICKER = "text-xs font-semibold uppercase tracking-[0.14em]";

/**
 * Link que recibe el cliente: la cotización lista para leer, sin login, con
 * fotos (se ven en grande), la ficha de cada producto, precios, total + IVA,
 * validez y el PDF. Es solo para ver: el estado «Aceptada» lo marca el
 * vendedor. Abrirlo la deja «Vista».
 */
export default async function PublicQuotePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const quote = await quoteByToken(token);
  if (!quote) notFound();

  // Cuenta como «Vista» solo si la abre el cliente: no el equipo ni los lectores de vista previa de WhatsApp.
  const [session, requestHeaders] = await Promise.all([getViewerSession(), headers()]);
  const isBot = PREVIEW_BOTS.test(requestHeaders.get("user-agent") ?? "");
  if (!isBot && !isPanelRole(session?.user.role)) {
    await recordPublicView(quote.id).catch((error) => console.error("[cotizador] no se pudo registrar la vista", error));
  }

  const doc = await clientQuoteDoc(quote);
  const expired = doc.status === "EXPIRED";
  const terms = (doc.terms ?? "").split("\n").map((t) => t.trim()).filter(Boolean);

  return (
    <div className="min-h-dvh bg-secondary/40">
      <QuoteTopBar token={token} number={doc.number} />

      <main className="mx-auto max-w-5xl space-y-5 px-4 py-5 sm:space-y-6 sm:px-6 sm:py-8">
        {/* Encabezado: número, fechas y total */}
        <section className="overflow-hidden rounded-2xl bg-primary text-primary-foreground shadow-elevated">
          <div className="flex flex-col gap-5 p-5 sm:flex-row sm:items-end sm:justify-between sm:p-8">
            <div className="min-w-0">
              <p className={`${KICKER} text-primary-foreground/70`}>Cotización</p>
              <h1 className="mt-1 text-[2rem] font-bold leading-none tracking-tight sm:text-5xl">{doc.number}</h1>
              <dl className="mt-5 flex flex-wrap gap-x-10 gap-y-3">
                <div>
                  <dt className="flex items-center gap-1.5 text-[13px] text-primary-foreground/75">
                    <CalendarDays className="h-3.5 w-3.5 shrink-0" aria-hidden /> Fecha de emisión
                  </dt>
                  <dd className="mt-0.5 text-[17px] font-semibold tabular-nums">{quoteDate(doc.issuedAt)}</dd>
                </div>
                {doc.validUntil && !expired ? (
                  <div>
                    <dt className="flex items-center gap-1.5 text-[13px] text-primary-foreground/75">
                      <CalendarClock className="h-3.5 w-3.5 shrink-0" aria-hidden /> {VALIDITY_LABEL}
                    </dt>
                    <dd className="mt-0.5 text-[17px] font-semibold tabular-nums">hasta el {quoteDate(doc.validUntil)}</dd>
                  </div>
                ) : null}
              </dl>
            </div>
            <div className="shrink-0 rounded-xl bg-white/10 px-4 py-3 ring-1 ring-white/15 sm:text-right">
              <p className={`${KICKER} text-primary-foreground/70`}>Total</p>
              <p className="mt-1 whitespace-nowrap text-2xl font-bold tabular-nums sm:text-3xl">
                {formatUsd(doc.totals.totalUsd)} <span className="text-base font-semibold text-primary-foreground/80">+ IVA</span>
              </p>
            </div>
          </div>
          {expired && doc.validUntil ? (
            <p className="flex items-start gap-2 bg-warning px-5 py-3 text-[15px] font-medium text-warning-foreground sm:px-8">
              <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> {expiredText(doc.validUntil)}
            </p>
          ) : null}
        </section>

        {/* Cliente y vendedor */}
        <div className="grid gap-4 md:grid-cols-2">
          <section className="rounded-2xl border border-border bg-card p-5 shadow-card sm:p-6">
            <h2 className={`${KICKER} text-muted-foreground`}>Cliente</h2>
            <p className="mt-2 text-lg font-semibold leading-snug">{doc.clientName ?? "—"}</p>
            {doc.contactName ? <p className="mt-0.5 text-[15px] text-muted-foreground">Atención: {doc.contactName}</p> : null}
            {doc.clientTaxId ? <p className="mt-0.5 text-[15px] text-muted-foreground">CUIT {doc.clientTaxId}</p> : null}
          </section>
          <section className="rounded-2xl border border-border bg-card p-5 shadow-card sm:p-6">
            <h2 className={`${KICKER} text-muted-foreground`}>Tu vendedor</h2>
            <p className="mt-2 text-lg font-semibold leading-snug">{doc.seller.name}</p>
            <p className="mt-0.5 break-all text-[15px] text-muted-foreground">{[doc.seller.email, doc.seller.whatsappDisplay ? `WhatsApp ${doc.seller.whatsappDisplay}` : null].filter(Boolean).join(" · ")}</p>
            <SellerButtons seller={doc.seller} number={doc.number} className="mt-3" />
          </section>
        </div>

        {/* Productos */}
        <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-card" aria-labelledby="productos">
          <div className="flex items-baseline justify-between gap-3 border-b border-border px-5 py-4 sm:px-6">
            <h2 id="productos" className="text-lg font-semibold">Productos</h2>
            <p className="text-sm text-muted-foreground">{doc.lines.length} {doc.lines.length === 1 ? "producto" : "productos"} · {doc.totals.units} {doc.totals.units === 1 ? "unidad" : "unidades"}</p>
          </div>
          <div className="hidden grid-cols-[minmax(0,1fr)_4.5rem_9rem_9rem] gap-4 border-b border-border bg-secondary/50 px-6 py-2.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground md:grid">
            <span>Producto</span>
            <span className="text-center">Cant.</span>
            <span className="text-right">Precio unitario</span>
            <span className="text-right">Subtotal</span>
          </div>
          <ol className="divide-y divide-border">
            {doc.lines.map((line, i) => (
              <QuoteLine key={i} line={line} token={token} eager={i < 3} />
            ))}
          </ol>

          {/* Totales */}
          <div className="border-t-2 border-primary/20 bg-secondary/50 px-5 py-5 sm:px-6">
            <div className="ml-auto max-w-md space-y-1.5">
              {doc.totals.discountUsd > 0 ? (
                <>
                  <p className="flex justify-between gap-4 text-[15px]"><span>Subtotal</span><span className="tabular-nums">{formatUsd(doc.totals.subtotalUsd)}</span></p>
                  <p className="flex justify-between gap-4 text-[15px] text-primary"><span>Descuento especial ({doc.totals.discountPercent.toLocaleString("es-AR")} %)</span><span className="tabular-nums">− {formatUsd(doc.totals.discountUsd)}</span></p>
                </>
              ) : null}
              <p className="flex items-baseline justify-between gap-3 border-t border-border pt-2">
                <span className="text-lg font-semibold">Total</span>
                <span className="text-right">
                  <span className="whitespace-nowrap text-2xl font-bold tabular-nums text-primary sm:text-3xl">{formatUsd(doc.totals.totalUsd)}</span>
                  <span className="ml-1.5 whitespace-nowrap text-base font-semibold text-muted-foreground sm:text-lg">+ IVA</span>
                </span>
              </p>
              <p className="text-right text-sm text-muted-foreground">Precios en dólares estadounidenses (USD). No incluyen IVA.</p>
            </div>
          </div>
        </section>

        {doc.notes?.trim() ? (
          <section className="rounded-2xl border border-border bg-card p-5 shadow-card sm:p-6">
            <h2 className={`${KICKER} text-primary`}>Observaciones</h2>
            <p className="mt-2 whitespace-pre-line text-[16px] leading-relaxed">{doc.notes}</p>
          </section>
        ) : null}

        {terms.length ? (
          <section className="rounded-2xl border border-border border-l-4 border-l-primary bg-card p-5 shadow-card sm:p-6">
            <h2 className={`${KICKER} text-primary`}>Condiciones comerciales</h2>
            <ul className="mt-3 space-y-2 text-[15px] leading-relaxed text-foreground/90">
              {terms.map((t, i) => (
                <li key={i} className="flex gap-2.5">
                  <span className="mt-[0.6rem] h-1.5 w-1.5 shrink-0 rounded-full bg-accent" aria-hidden />
                  <span>{t}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 shadow-card sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div>
            <h2 className="text-lg font-semibold">¿Avanzamos o tenés dudas?</h2>
            <p className="mt-0.5 text-[15px] text-muted-foreground">Escribile a {doc.seller.name} y te responde por esta cotización.</p>
          </div>
          <SellerButtons seller={doc.seller} number={doc.number} className="shrink-0" />
        </section>
      </main>

      <QuoteFooter />
      <MobileActionBar token={token} seller={doc.seller} number={doc.number} />
    </div>
  );
}

function QuoteLine({ line, token, eager }: { line: ClientQuoteLine; token: string; eager: boolean }) {
  const kicker = [line.brand, line.model ? `Modelo ${line.model}` : null].filter(Boolean).join(" · ");
  return (
    <li className="grid gap-3 px-5 py-4 sm:px-6 md:grid-cols-[minmax(0,1fr)_4.5rem_9rem_9rem] md:items-center md:gap-4 md:py-5" data-testid="quote-line">
      <div className="flex min-w-0 gap-4">
        <div className="h-24 w-24 shrink-0 sm:h-28 sm:w-28">
          {line.images.length ? (
            <PhotoButton images={line.images} title={line.name} eager={eager} className="h-full w-full rounded-xl border border-border p-1.5">
              {line.images.length > 1 ? (
                <span className="absolute bottom-1 right-1 inline-flex items-center gap-1 rounded-md bg-primary/85 px-1.5 py-0.5 text-[11px] font-semibold text-primary-foreground">
                  <Images className="h-3 w-3" aria-hidden /> {line.images.length}
                </span>
              ) : null}
            </PhotoButton>
          ) : (
            <div className="flex h-full w-full items-center justify-center rounded-xl border border-border bg-white">
              <ImageOff className="h-6 w-6 text-muted-foreground/40" aria-hidden />
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1">
          {kicker ? <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{kicker}</p> : null}
          <p className="mt-0.5 text-[17px] font-semibold leading-snug">{line.name}</p>
          {line.description ? <p className="mt-1 line-clamp-3 text-[15px] leading-snug text-foreground/75">{line.description}</p> : null}
          {line.code ? <p className="mt-1 text-xs text-muted-foreground">Cód. {line.code}</p> : null}
          {line.note ? <p className="mt-1.5 rounded-md bg-secondary px-2.5 py-1.5 text-[14px] italic text-foreground/80">{line.note}</p> : null}
          {line.sheetProductId ? (
            <Link href={`/cotizacion/${token}/producto/${line.sheetProductId}`} className={`${BTN_OUTLINE} mt-2.5 h-10 px-3 text-sm`}>
              <FileText className="h-4 w-4 text-primary" aria-hidden /> Ver ficha
            </Link>
          ) : null}
        </div>
      </div>
      {/* Celular: renglones «rótulo … valor». Compu: columnas de la tabla. */}
      <dl className="space-y-1 rounded-lg bg-secondary/60 px-3 py-2.5 text-[15px] md:contents">
        <div className="flex items-baseline justify-between gap-3 md:block md:text-center">
          <dt className="text-sm text-muted-foreground md:sr-only">Cantidad</dt>
          <dd className="font-semibold tabular-nums">{line.quantity}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-3 md:block md:text-right">
          <dt className="whitespace-nowrap text-sm text-muted-foreground md:sr-only">Precio unitario</dt>
          <dd className="tabular-nums">
            {line.unitBeforeUsd ? <span className="mr-2 text-xs text-muted-foreground line-through md:mr-0 md:block">{formatUsd(line.unitBeforeUsd)}</span> : null}
            {formatUsd(line.unitUsd)}
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-3 border-t border-border pt-1 md:block md:border-0 md:pt-0 md:text-right">
          <dt className="text-sm font-medium md:sr-only">Subtotal</dt>
          <dd className="text-[16px] font-bold tabular-nums">{formatUsd(line.subtotalUsd)}</dd>
        </div>
      </dl>
    </li>
  );
}
