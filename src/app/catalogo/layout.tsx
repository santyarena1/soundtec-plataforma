import { cookies, headers } from "next/headers";
import { PublicNavbar } from "@/components/layout/public-navbar";
import { ImpersonationBanner } from "@/components/impersonation/impersonation-banner";
import { PublicFooter } from "@/components/layout/public-footer";
import { CompareTray } from "@/components/compare/compare-tray";
import { WelcomeScreen } from "@/components/expo/welcome-screen";
import { getSessionBrowserOwner, getViewerSession } from "@/lib/auth-helpers";
import { BrowserOwnerSync } from "@/components/session/browser-owner";
import { resolveBrowserOwner } from "@/lib/browser-owner";
import { decideWelcome, isCrawlerUserAgent } from "@/lib/expo/welcome-gate";
import { LEAD_COOKIE, QR_COOKIE, SKIP_COOKIE, VISITOR_COOKIE } from "@/lib/expo/visitor-cookies";
import { findLiveQr, visitorHasLead } from "@/server/expo/visits";
import { isPresentationModeOn } from "@/lib/presentation-mode-server";
import { PresentationHeader } from "@/components/presentation-mode/presentation-header";
import type { Metadata } from "next";

export async function generateMetadata(): Promise<Metadata> {
  // Modo presentación: ni en la pestaña aparece SOUNDTEC.
  if (isPresentationModeOn()) return { title: { absolute: "Catálogo" }, description: null, robots: { index: false } };
  return {
    title: "Catálogo",
    description:
      "Catálogo público de SOUNDTEC: productos de audio, video, control y videoconferencia de las marcas que representamos. Precios para clientes con cuenta.",
  };
}

export default async function PublicCatalogLayout({ children }: { children: React.ReactNode }) {
  // «Ocultar precios para mostrar a tus clientes»: encabezado neutro, sin pie ni bienvenida de Expo.
  if (isPresentationModeOn()) {
    return (
      <>
        <BrowserOwnerSync owner={await getSessionBrowserOwner()} />
        <ImpersonationBanner />
        <PresentationHeader />
        <main className="container-page py-6 sm:py-8">{children}</main>
        <CompareTray basePath="/catalogo" mobileOffset="none" />
      </>
    );
  }
  const store = await cookies();
  const isCrawler = isCrawlerUserAgent((await headers()).get("user-agent"));
  const session = isCrawler ? null : await getViewerSession();
  const browserOwner = isCrawler ? resolveBrowserOwner({ userId: null }) : await getSessionBrowserOwner();
  const qr = isCrawler ? null : await findLiveQr(store.get(QR_COOKIE)?.value).catch(() => null);
  const skipGate = isCrawler || !!session?.user;
  // El lead tiene que existir de verdad (no alcanza con la cookie); "Saltear" no cuenta.
  const hasLead = skipGate
    ? false
    : await visitorHasLead(store.get(LEAD_COOKIE)?.value, store.get(VISITOR_COOKIE)?.value).catch(() => false);
  const mode =
    skipGate
      ? "NONE"
      : decideWelcome({
          hasLead,
          skipped: store.get(SKIP_COOKIE)?.value === "1",
          qrEventLive: !!qr,
        });

  // El catálogo se renderiza siempre; la bienvenida va encima como overlay.
  return (
    <>
      {/* Primero: la selección para comparar y el último catálogo son de este usuario (o del visitante). */}
      <BrowserOwnerSync owner={browserOwner} />
      <ImpersonationBanner />
      <PublicNavbar />
      <main className="container-page py-8 sm:py-10">{children}</main>
      <PublicFooter />
      <CompareTray basePath="/catalogo" mobileOffset="public" />
      {mode !== "NONE" ? <WelcomeScreen required={mode === "REQUIRED"} /> : null}
    </>
  );
}
