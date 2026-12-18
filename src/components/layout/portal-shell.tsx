import Link from "next/link";
import { signOut } from "@/lib/auth";
import { getImpersonation, getSessionBrowserOwner, getSessionUser } from "@/lib/auth-helpers";
import { BrowserOwnerSync } from "@/components/session/browser-owner";
import { ImpersonationBanner } from "@/components/impersonation/impersonation-banner";
import { redirect } from "next/navigation";
import { ButtonLink } from "@/components/ui/button";
import { Bookmark, Heart, LayoutDashboard, Package, Send } from "lucide-react";
import { getSetting } from "@/lib/settings";
import { DraftMiniCart } from "@/components/portal/draft-mini-cart";
import { PortalToaster } from "@/components/portal/portal-toaster";
import { PortalBottomNav } from "@/components/layout/portal-bottom-nav";
import { CompareTray } from "@/components/compare/compare-tray";
import { getActiveDraftSummary } from "@/lib/draft-request";
import { OnboardingHost } from "@/components/onboarding/onboarding-host";
import { PortalOnboardingButton } from "@/components/onboarding/portal-onboarding-button";
import { getSessionOnboardingState } from "@/server/onboarding-state";
import { CUSTOMER_ORDERS_ENABLED } from "@/lib/customer-orders";
import { canUseFeature } from "@/lib/portal-access";
import { getViewerPortalAccess } from "@/server/portal-access-viewer";
import { getQuoterContext } from "@/server/cotizador/access";
import { loadSnapshot } from "@/server/cotizador/quotes";
import { quoterInboxCount } from "@/server/cotizador/collab";
import { QuoterProvider } from "@/components/cotizador/quoter-context";
import { QuoterHeaderButton, QuoterStrip } from "@/components/cotizador/quoter-bar";
import { QuoterPanel } from "@/components/cotizador/quoter-panel";
import { ClientPicker } from "@/components/cotizador/client-picker";
import { FileText } from "lucide-react";

const navItems = [
  { href: "/portal", label: "Inicio", icon: LayoutDashboard },
  { href: "/portal/products", label: "Catálogo", icon: Package },
  { href: "/portal/wishlist", label: "Favoritos", icon: Heart },
];

/** Secciones que se ven en el menú pero todavía no se usan: «Próximamente», sin link. */
const comingSoonItems = [
  { label: "Mis listas", icon: Bookmark },
  { label: "Mis pedidos", icon: Send },
];

export async function PortalShell({ children }: { children: React.ReactNode }) {
  // Usuario vigente (validado contra la base). Con «Ver como», el usuario visto.
  const sessionUser = await getSessionUser();
  if (!sessionUser) redirect("/login?callbackUrl=/portal");
  const session = { user: sessionUser };
  const viewing = await getImpersonation();
  const browserOwner = await getSessionBrowserOwner();
  // «Qué puede ver y usar» de su empresa: sin favoritos ni comparar, no aparecen en el menú ni la bandeja.
  const { access: portalAccess } = await getViewerPortalAccess();
  const showFavorites = canUseFeature(portalAccess, "favorites");
  const showCompare = canUseFeature(portalAccess, "compare");
  const [appName, draftSummary, onboardingState] = await Promise.all([
    getSetting("app.name", "SOUNDTEC"),
    // Pedidos apagados (src/lib/customer-orders.ts): sin borrador ni flotante.
    CUSTOMER_ORDERS_ENABLED ? getActiveDraftSummary(session.user.id) : null,
    getSessionOnboardingState(),
  ]);

  // Cotizador: solo el equipo con el permiso (con «Ver como» la sesión es la del cliente y no aparece).
  // En «Ver como» el Cotizador del usuario visto se ve en solo lectura: menú y «Mis cotizaciones», sin panel.
  const quoterCtx = await getQuoterContext();
  const quoterReadOnly = Boolean(quoterCtx?.readOnly);
  const quoterInbox = quoterCtx && !quoterReadOnly ? await quoterInboxCount(quoterCtx).catch(() => 0) : 0;
  const quoterSnapshot = quoterCtx && !quoterReadOnly ? await loadSnapshot(quoterCtx).catch((error) => {
    console.error("[cotizador] no se pudo leer el estado", error);
    return null;
  }) : null;

  async function handleSignOut() {
    "use server";
    await signOut({ redirectTo: "/login" });
  }

  const shell = (
    <div className="flex min-h-dvh min-w-0 max-w-full flex-col">
      {/* Primero: lo guardado en el navegador (comparar, último catálogo…) es de este usuario. */}
      <BrowserOwnerSync owner={browserOwner} />
      <ImpersonationBanner />
      <header className="sticky top-0 z-30 border-b border-border bg-card/95 backdrop-blur">
        <div className="container-page 2xl:max-w-[96rem] flex h-14 min-w-0 items-center justify-between gap-1.5 sm:h-16 sm:gap-2">
          <Link href="/portal" className="flex min-w-0 flex-1 items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/landing/logo_soundtec.png" alt={appName} className="h-9 w-auto shrink-0 sm:h-11" />
            <div className="min-w-0 leading-tight">
              <p className="truncate text-sm font-semibold text-foreground">Portal</p>
              <p className="hidden truncate text-[11px] uppercase tracking-wider text-muted-foreground sm:block">
                {session.user.companyName || session.user.name}
              </p>
            </div>
          </Link>

          <nav className="hidden gap-1 md:flex" data-tour="portal-nav">
            {navItems.filter((item) => showFavorites || item.href !== "/portal/wishlist").map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
              >
                <item.icon className="h-4 w-4" />
                {item.label}
              </Link>
            ))}
            {quoterCtx ? (
              <Link
                href="/portal/cotizaciones"
                className="inline-flex items-center gap-2 whitespace-nowrap rounded-md px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
              >
                <FileText className="h-4 w-4" />
                Cotizaciones
                {quoterInbox ? (
                  <span className="rounded-full bg-accent px-1.5 text-[11px] font-bold leading-5 text-accent-foreground" aria-label={`${quoterInbox} pendientes para vos`} data-testid="quoter-inbox-count">
                    {quoterInbox}
                  </span>
                ) : null}
              </Link>
            ) : null}
            {comingSoonItems.map((item) => (
              <span
                key={item.label}
                aria-disabled="true"
                title="Próximamente"
                // Con el Cotizador (equipo) el menú suma «Cotizaciones»: los «Próximamente» solo entran en pantallas anchas.
                className={`${quoterCtx ? "hidden 2xl:inline-flex" : "inline-flex"} h-9 cursor-not-allowed items-center gap-2 rounded-md px-3 text-sm text-muted-foreground/60`}
              >
                <item.icon className="h-4 w-4" />
                {/* «Próximamente» en una línea mínima debajo: el botón no crece. */}
                <span className="flex flex-col leading-none">
                  <span className="leading-4">{item.label}</span>
                  <span className="mt-0.5 text-[9px] tracking-wide text-muted-foreground/80">Próximamente</span>
                </span>
              </span>
            ))}
          </nav>

          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            <PortalOnboardingButton />
            {quoterSnapshot ? <QuoterHeaderButton /> : null}
            {quoterReadOnly ? (
              <Link href="/portal/cotizaciones" className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-border bg-card px-2.5 text-xs font-medium text-foreground hover:bg-secondary sm:px-3" title="Cotizaciones del usuario que estás viendo (solo lectura)">
                <FileText className="h-3.5 w-3.5" aria-hidden /> Cotizador · solo lectura
              </Link>
            ) : null}
            {(session.user.role === "ADMIN" || session.user.role === "SUPER_ADMIN" || session.user.role === "STAFF") && (
              <ButtonLink
                href="/admin"
                size="sm"
                variant="outline"
                className="hidden sm:inline-flex"
                data-tour="mode-admin"
              >
                Modo admin
              </ButtonLink>
            )}
            {(session.user.role === "ADMIN" || session.user.role === "SUPER_ADMIN" || session.user.role === "STAFF") && (
              <ButtonLink href="/admin" size="sm" variant="outline" className="h-8 px-2 sm:hidden">
                Admin
              </ButtonLink>
            )}
            {viewing ? null : (
              <form action={handleSignOut}>
                <button className="shrink-0 px-0.5 text-sm text-muted-foreground hover:text-foreground" type="submit">
                  Salir
                </button>
              </form>
            )}
          </div>
        </div>
      </header>
      {quoterSnapshot ? <QuoterStrip /> : null}

      <main id="portal-main" className="container-page 2xl:max-w-[96rem] min-w-0 flex-1 py-5 pb-28 sm:py-8 md:pb-8">{children}</main>

      <footer className="mb-16 border-t border-border bg-card md:mb-0">
        <div className="container-page 2xl:max-w-[96rem] flex flex-col gap-1 py-4 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <span>© {new Date().getFullYear()} SOUNDTEC S.R.L. · <Link href="/terminos" className="hover:text-foreground hover:underline">Términos y condiciones</Link></span>
          <span className="truncate">{session.user.email}</span>
        </div>
      </footer>

      {CUSTOMER_ORDERS_ENABLED ? <DraftMiniCart draft={draftSummary} /> : null}
      {showCompare ? <CompareTray basePath="/portal" /> : null}
      <PortalBottomNav showFavorites={showFavorites} />
      {quoterSnapshot ? (
        <>
          <QuoterPanel />
          <ClientPicker />
        </>
      ) : null}
      <PortalToaster />
      {viewing ? null : <OnboardingHost surface="portal" initialState={onboardingState} />}
    </div>
  );

  return quoterSnapshot ? <QuoterProvider initial={quoterSnapshot}>{shell}</QuoterProvider> : shell;
}
