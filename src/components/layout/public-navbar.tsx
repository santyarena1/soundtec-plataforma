import Link from "next/link";
import { getViewerSession } from "@/lib/auth-helpers";
import { ButtonLink } from "@/components/ui/button";
import { getSetting } from "@/lib/settings";
import { PublicMobileMenu } from "@/components/layout/public-mobile-menu";
import { isCatalogModeOn } from "@/lib/catalog-mode";
import { CatalogModeExit } from "@/components/catalog-mode/catalog-mode-controls";

export async function PublicNavbar() {
  let session: { user?: { role?: string } } | null = null;
  try {
    // Con «Ver como», el usuario visto (no el admin).
    session = await getViewerSession();
  } catch {
    session = null;
  }
  const role = session?.user?.role;
  const target = role === "ADMIN" || role === "SUPER_ADMIN" || role === "STAFF" ? "/admin" : "/portal";
  const catalogMode = Boolean(role) && isCatalogModeOn();
  let appName = "SOUNDTEC";
  try {
    appName = ((await getSetting("app.name", "SOUNDTEC")) || "SOUNDTEC").replace(/\bsoundtec\b/gi, "SOUNDTEC");
  } catch {
    appName = "SOUNDTEC";
  }

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/85 backdrop-blur supports-[backdrop-filter]:bg-background/65">
      <div className="container-page relative flex h-16 items-center justify-between gap-2">
        <Link href="/" className="flex min-w-0 items-center" aria-label={appName}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/landing/logo_soundtec.png" alt="SOUNDTEC" className="h-10 w-auto sm:h-11" />
        </Link>

        <nav className="hidden gap-6 text-sm text-muted-foreground md:flex">
          <Link href="/catalogo" className="font-medium text-foreground transition-colors hover:text-accent">
            Catálogo
          </Link>
          <Link href="/#como-funciona" className="transition-colors hover:text-foreground">
            Cómo funciona
          </Link>
          <Link href="/#plataforma" className="transition-colors hover:text-foreground">
            Plataforma
          </Link>
          <Link href="/#soluciones" className="transition-colors hover:text-foreground">
            Soluciones
          </Link>
          <Link href="/#marcas" className="transition-colors hover:text-foreground">
            Marcas
          </Link>
          <Link href="/#acceso" className="transition-colors hover:text-foreground">
            Contacto
          </Link>
        </nav>

        <div className="flex items-center gap-2">
          {catalogMode ? (
            <span className="flex items-center gap-2">
              <span className="hidden rounded-full bg-secondary px-2.5 py-1 text-[11px] font-medium text-muted-foreground sm:inline">Catálogo</span>
              <CatalogModeExit />
            </span>
          ) : session?.user?.role ? (
            <ButtonLink href={target} size="sm">
              Ir al portal
            </ButtonLink>
          ) : (
            <>
              <Link
                href="/login"
                className="hidden text-sm font-medium text-muted-foreground hover:text-foreground sm:inline-flex"
              >
                Acceder
              </Link>
              <ButtonLink href="/login" size="sm">
                <span className="sm:hidden">Portal</span>
                <span className="hidden sm:inline">Portal de clientes</span>
              </ButtonLink>
            </>
          )}
          <PublicMobileMenu />
        </div>
      </div>
    </header>
  );
}
