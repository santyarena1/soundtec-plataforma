import { notFound } from "next/navigation";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, FileText } from "lucide-react";
import { formatUsd } from "@/lib/utils";
import { clientQuoteDoc } from "@/server/cotizador/document";
import { publicSheetFor, quoteByToken } from "@/server/cotizador/public-link";
import { SheetGallery } from "@/components/cotizador/public/photo-lightbox";
import { ProductKeyFeatures } from "@/components/catalog/product-key-features";
import { ProductRichInfo } from "@/app/portal/products/[id]/product-rich-info";
import { ActivityBeacon } from "@/components/activity/activity-beacon";
import { BTN_OUTLINE, MobileActionBar, QuoteFooter, QuoteTopBar, SellerButtons } from "../../quote-chrome";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Ficha del producto · SOUNDTEC", robots: { index: false, follow: false } };

/**
 * Ficha de un producto cotizado, dentro del link de la cotización (sin
 * login): fotos, descripción, especificaciones y documentos. Solo para
 * productos de esa cotización; nada de precios de lista, costos ni stock.
 */
export default async function QuoteProductSheetPage({ params }: { params: Promise<{ token: string; productId: string }> }) {
  const { token, productId } = await params;
  const quote = await quoteByToken(token);
  if (!quote) notFound();
  const sheet = await publicSheetFor(quote, productId);
  if (!sheet) notFound();
  const doc = await clientQuoteDoc(quote);
  const line = doc.lines.find((l) => l.sheetProductId === sheet.id);
  const kicker = [sheet.brand, sheet.category].filter(Boolean).join(" · ");

  return (
    <div className="min-h-dvh bg-secondary/40">
      {/* «Fichas más vistas»: también cuentan las que abre el cliente desde el link de la cotización. */}
      <ActivityBeacon event={{ kind: "view", productId, surface: "cotizacion" }} />
      <QuoteTopBar token={token} number={doc.number} back />

      <main className="mx-auto max-w-5xl space-y-5 px-4 py-5 sm:space-y-6 sm:px-6 sm:py-8">
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:items-start">
          <SheetGallery images={sheet.images.map((i) => i.url)} title={sheet.title} />

          <div className="space-y-4">
            <div>
              {kicker ? <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">{kicker}</p> : null}
              <h1 className="mt-1 text-2xl font-bold leading-tight tracking-tight text-primary sm:text-3xl">{sheet.title}</h1>
              {sheet.subtitle ? <p className="mt-2 text-[16px] leading-relaxed text-foreground/80">{sheet.subtitle}</p> : null}
              {sheet.model ? <p className="mt-2 text-sm text-muted-foreground">Modelo: {sheet.model}</p> : null}
            </div>

            {line ? (
              <div className="rounded-xl border border-primary/15 bg-card p-4 shadow-card" data-testid="sheet-quoted">
                <p className="text-sm text-muted-foreground">En la cotización {doc.number}</p>
                <p className="mt-1 text-[17px]">
                  <strong className="font-semibold tabular-nums">{line.quantity}</strong> {line.quantity === 1 ? "unidad" : "unidades"} ×{" "}
                  <span className="tabular-nums">{formatUsd(line.unitUsd)}</span>
                  <span className="text-muted-foreground"> + IVA</span>
                </p>
              </div>
            ) : null}

            <div className="flex flex-wrap gap-2">
              <Link href={`/cotizacion/${token}`} className={BTN_OUTLINE}>
                <ArrowLeft className="h-4 w-4" aria-hidden /> Volver a la cotización
              </Link>
            </div>
            <div className="rounded-xl border border-border bg-card p-4 shadow-card">
              <p className="text-[15px] font-semibold">¿Consultas sobre este producto?</p>
              <SellerButtons seller={doc.seller} number={doc.number} className="mt-2.5" />
            </div>
          </div>
        </div>

        {sheet.longDescription || sheet.keyFeatures.length ? (
          <section className="rounded-2xl border border-border bg-card p-5 shadow-card sm:p-6">
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              <FileText className="h-5 w-5 text-primary" aria-hidden /> Descripción
            </h2>
            {sheet.longDescription ? (
              <Description paragraphs={sheet.longDescription.split("\n").filter((p) => p.trim())} />
            ) : null}
            <ProductKeyFeatures features={sheet.keyFeatures} translated={sheet.translated} />
          </section>
        ) : null}

        <ProductRichInfo
          specifications={sheet.specifications}
          documents={sheet.documents}
          badges={sheet.badges}
          videoUrl={sheet.videoUrl}
          htmlContent={null}
          widthCm={sheet.widthCm}
          heightCm={sheet.heightCm}
          depthCm={sheet.depthCm}
          weight={sheet.weight}
          modelNumber={sheet.model}
          manufacturerItem={sheet.manufacturerItem}
          productLine={sheet.productLine}
          isCrestronHomeCompatible={sheet.isCrestronHomeCompatible}
        />
      </main>

      <QuoteFooter />
      <MobileActionBar token={token} seller={doc.seller} number={doc.number} />
    </div>
  );
}

/** Las descripciones de fábrica son larguísimas: se ven los primeros párrafos y el resto con un botón. */
const PREVIEW_PARAGRAPHS = 4;

function Description({ paragraphs }: { paragraphs: string[] }) {
  const head = paragraphs.slice(0, PREVIEW_PARAGRAPHS);
  const rest = paragraphs.slice(PREVIEW_PARAGRAPHS);
  return (
    <div className="mt-2 space-y-2 text-[16px] leading-relaxed text-foreground/90">
      {head.map((p, i) => (
        <p key={i}>{p}</p>
      ))}
      {rest.length ? (
        <details className="group">
          <summary className="inline-flex min-h-11 cursor-pointer list-none items-center rounded-lg border border-border px-4 text-[15px] font-semibold text-primary hover:bg-secondary group-open:mb-2">
            <span className="group-open:hidden">Ver la descripción completa</span>
            <span className="hidden group-open:inline">Mostrar menos</span>
          </summary>
          <div className="space-y-2">
            {rest.map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </div>
        </details>
      ) : null}
    </div>
  );
}
