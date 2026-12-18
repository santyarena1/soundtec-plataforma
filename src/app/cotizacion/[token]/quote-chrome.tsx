/**
 * Piezas comunes del link de la cotización y de la ficha de cada producto:
 * barra superior con la marca, contacto del vendedor, pie con los datos de
 * SOUNDTEC y la barra fija de acciones en el celular.
 */
import Link from "next/link";
import { ArrowLeft, Download, Mail, MessageCircle, Phone } from "lucide-react";
import { SOUNDTEC_PHONE, SOUNDTEC_PHONE_HREF, SOUNDTEC_SALES_EMAIL } from "@/lib/company-contact";
import { sellerMailHref } from "@/lib/cotizador/public-view";
import { cn } from "@/lib/utils";
import type { ClientQuoteDoc } from "@/server/cotizador/document";

type Seller = ClientQuoteDoc["seller"];

const BTN = "inline-flex h-11 items-center justify-center gap-2 rounded-lg px-4 text-[15px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2";
export const BTN_PRIMARY = `${BTN} bg-primary text-primary-foreground shadow-sm hover:bg-primary/90`;
export const BTN_ACCENT = `${BTN} bg-accent text-accent-foreground shadow-sm hover:bg-accent/90`;
export const BTN_OUTLINE = `${BTN} border border-border bg-card text-foreground hover:border-primary/40 hover:bg-secondary`;

const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, "")}`;

/** Lo primero que se ofrece para escribirle al vendedor: WhatsApp si tiene celular, si no, mail. */
export function primaryContactHref(seller: Seller, number: string): string {
  return seller.whatsappHref ?? sellerMailHref(seller.email ?? SOUNDTEC_SALES_EMAIL, number);
}

export function QuoteTopBar({ token, number, back }: { token: string; number: string; back?: boolean }) {
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/85">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
        {back ? (
          <Link href={`/cotizacion/${token}`} className="inline-flex min-h-11 min-w-0 items-center gap-2 rounded-lg pr-2 text-[15px] font-semibold text-primary hover:underline">
            <ArrowLeft className="h-5 w-5 shrink-0" aria-hidden />
            <span className="truncate">Volver a la cotización {number}</span>
          </Link>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img src="/landing/logo_soundtec.png" alt="SOUNDTEC" width={120} height={48} className="h-10 w-auto sm:h-12" />
        )}
        <a href={`/api/cotizacion/${token}/pdf`} className={cn(BTN_PRIMARY, "shrink-0 px-3 sm:px-4")}>
          <Download className="h-4 w-4" aria-hidden /> Descargar PDF
        </a>
      </div>
    </header>
  );
}

/** Botones para escribirle al vendedor (WhatsApp, mail y teléfono). */
export function SellerButtons({ seller, number, className }: { seller: Seller; number: string; className?: string }) {
  const email = seller.email ?? SOUNDTEC_SALES_EMAIL;
  return (
    <div className={cn("grid gap-2 sm:flex sm:flex-wrap", className)}>
      {seller.whatsappHref ? (
        <a href={seller.whatsappHref} target="_blank" rel="noopener noreferrer" className={BTN_ACCENT}>
          <MessageCircle className="h-4 w-4" aria-hidden /> Escribir por WhatsApp
        </a>
      ) : null}
      <a href={sellerMailHref(email, number)} className={seller.whatsappHref ? BTN_OUTLINE : BTN_ACCENT}>
        <Mail className="h-4 w-4" aria-hidden /> {seller.whatsappHref ? "Mandar un mail" : "Escribir al vendedor"}
      </a>
      {seller.phone && !seller.whatsappHref ? (
        <a href={telHref(seller.phone)} className={BTN_OUTLINE}>
          <Phone className="h-4 w-4" aria-hidden /> {seller.phone}
        </a>
      ) : null}
    </div>
  );
}

export function QuoteFooter() {
  return (
    <footer className="border-t border-border bg-card">
      <div className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-6 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/landing/logo_soundtec.png" alt="" width={80} height={32} className="h-8 w-auto opacity-90" loading="lazy" />
          <p className="leading-relaxed">
            <strong className="font-semibold text-foreground">SOUNDTEC</strong> · Equipamiento audiovisual
            <br />
            <a href={SOUNDTEC_PHONE_HREF} className="hover:text-foreground hover:underline">{SOUNDTEC_PHONE}</a>
            {" · "}
            <a href={`mailto:${SOUNDTEC_SALES_EMAIL}`} className="hover:text-foreground hover:underline">{SOUNDTEC_SALES_EMAIL}</a>
          </p>
        </div>
        <Link href="/terminos" target="_blank" className="font-medium text-primary hover:underline">
          Términos y condiciones
        </Link>
      </div>
    </footer>
  );
}

/** Celular: PDF y contacto siempre a mano, abajo de todo. */
export function MobileActionBar({ token, seller, number }: { token: string; seller: Seller; number: string }) {
  return (
    <>
      <div aria-hidden className="h-20 md:hidden" />
      <div data-testid="mobile-actions" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] gap-2 border-t border-border bg-card/95 px-3 pt-2.5 shadow-[0_-8px_24px_-12px_rgba(15,23,42,0.25)] backdrop-blur md:hidden" style={{ paddingBottom: "max(0.625rem, env(safe-area-inset-bottom))" }}>
        <a href={`/api/cotizacion/${token}/pdf`} className={cn(BTN_OUTLINE, "whitespace-nowrap px-1.5 text-sm")}>
          <Download className="h-4 w-4" aria-hidden /> Descargar PDF
        </a>
        <a href={primaryContactHref(seller, number)} {...(seller.whatsappHref ? { target: "_blank", rel: "noopener noreferrer" } : {})} className={cn(BTN_ACCENT, "whitespace-nowrap px-1.5 text-sm")}>
          {seller.whatsappHref ? <MessageCircle className="h-4 w-4" aria-hidden /> : <Mail className="h-4 w-4" aria-hidden />} Escribir al vendedor
        </a>
      </div>
    </>
  );
}
