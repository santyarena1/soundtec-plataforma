import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { IMPERSONATION_COOKIE } from "@/lib/impersonation/token";
import { impersonationGate } from "@/lib/impersonation/middleware-gate";
import { PRESENTATION_COOKIE, presentationRedirect } from "@/lib/presentation-mode";

const PREVIEW_BOTS =
  /facebookexternalhit|facebot|whatsapp|twitterbot|linkedinbot|slackbot|slack-imgproxy|telegrambot|discordbot|skypeuripreview|pinterest|redditbot|applebot|embedly|iframely|vkshare|google-inspectiontool|googlebot|bingbot/i;

function isPreviewBot(userAgent: string | null): boolean {
  return Boolean(userAgent && PREVIEW_BOTS.test(userAgent));
}

export default auth(async (req) => {
  // «Ver como este usuario» (admin en solo lectura): frena todo envío antes que nada.
  const viewCookie = req.cookies.get(IMPERSONATION_COOKIE)?.value;
  if (viewCookie) {
    const gate = await impersonationGate(req, viewCookie, req.auth?.user?.id);
    if (gate) return gate;
  }
  // La API entra al middleware solo por «Ver como»; el resto sigue como siempre.
  if (req.nextUrl.pathname.startsWith("/api/")) return NextResponse.next();

  // Server Actions POST al URL de la página. Un 302 acá hace que
  // `await action()` resuelva a undefined y el cliente reviente en `.error`.
  if (req.method === "POST" && req.headers.get("next-action")) {
    return NextResponse.next();
  }

  const { pathname } = req.nextUrl;
  const isLogged = !!req.auth?.user;

  // «Ocultar precios para mostrar a tus clientes» (un cliente le muestra el catálogo a los suyos):
  // este navegador queda trabado en /catalogo, sin precios ni marca. Se sale con el PIN desde el encabezado.
  if (req.cookies.get(PRESENTATION_COOKIE)?.value) {
    const target = presentationRedirect(pathname, req.nextUrl.search);
    if (target) return NextResponse.redirect(new URL(target, req.nextUrl));
    return NextResponse.next();
  }

  // Modo "Catálogo sin precios" (un vendedor le muestra el catálogo a un cliente):
  // el portal y el panel quedan cerrados en este navegador; se ve el catálogo público.
  // Para salir hay que confirmar la clave desde la cinta del catálogo.
  if (req.cookies.get("st_catalogo")?.value === "1" && (pathname.startsWith("/portal") || pathname.startsWith("/admin"))) {
    const product = pathname.match(/^\/portal\/products\/([^/]+)\/?$/);
    const compare = /^\/portal\/comparar\/?$/.test(pathname);
    const target = new URL(product ? `/catalogo/${product[1]}` : compare ? "/catalogo/comparar" : "/catalogo", req.nextUrl);
    if (pathname.startsWith("/portal/products") || compare) target.search = req.nextUrl.search;
    return NextResponse.redirect(target);
  }
  const role = req.auth?.user?.role;
  const perms = req.auth?.user?.perms;

  // Panel: admins y equipo interno (cada pantalla verifica además el permiso puntual).
  const isAdminBase = role === "ADMIN" || role === "SUPER_ADMIN" || role === "STAFF";
  const hasAdminScope =
    perms?.fullAccess === true ||
    (Array.isArray(perms?.scopes) && perms.scopes.some((s) => !s.startsWith("portal.")));

  // Lectores de vista previa (WhatsApp, Facebook, X, LinkedIn, Telegram…): no siempre siguen
  // redirecciones, así que en la misma dirección se les sirve la página pública que tiene la tarjeta.
  if (!isLogged && isPreviewBot(req.headers.get("user-agent")) && (pathname.startsWith("/portal") || pathname.startsWith("/admin"))) {
    const product = pathname.match(/^\/portal\/products\/([^/]+)\/?$/);
    const target = new URL(product ? `/catalogo/${product[1]}` : pathname.startsWith("/portal/products") ? "/catalogo" : "/login", req.nextUrl);
    return NextResponse.rewrite(target);
  }

  if (pathname.startsWith("/admin")) {
    if (!isLogged) {
      const loginUrl = new URL("/login", req.nextUrl);
      loginUrl.searchParams.set("callbackUrl", pathname);
      return NextResponse.redirect(loginUrl);
    }
    if (!isAdminBase && !hasAdminScope) {
      return NextResponse.redirect(new URL("/portal", req.nextUrl));
    }
  }

  if (pathname.startsWith("/portal")) {
    if (!isLogged) {
      // Un link de producto compartido debe abrir igual: versión pública sin precios.
      // Una comparación compartida también abre: la pública, sin precios.
      if (/^\/portal\/comparar\/?$/.test(pathname)) {
        const publicUrl = new URL("/catalogo/comparar", req.nextUrl);
        publicUrl.search = req.nextUrl.search;
        return NextResponse.redirect(publicUrl);
      }
      const productMatch = pathname.match(/^\/portal\/products(?:\/([^/]+))?\/?$/);
      if (productMatch) {
        const publicUrl = new URL(
          productMatch[1] ? `/catalogo/${productMatch[1]}` : "/catalogo",
          req.nextUrl
        );
        publicUrl.search = req.nextUrl.search;
        return NextResponse.redirect(publicUrl);
      }
      const loginUrl = new URL("/login", req.nextUrl);
      loginUrl.searchParams.set("callbackUrl", pathname);
      return NextResponse.redirect(loginUrl);
    }
  }

  // "/login?sesion=..." llega desde /salir: no rebotar al panel con una sesión que se está cerrando.
  if (pathname === "/login" && isLogged && !req.nextUrl.searchParams.has("sesion")) {
    const target = isAdminBase || hasAdminScope ? "/admin" : "/portal";
    return NextResponse.redirect(new URL(target, req.nextUrl));
  }

  return NextResponse.next();
});

export const config = {
  // La segunda entrada suma la API (menos NextAuth) solo para frenar envíos durante «Ver como».
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|.*\\..*).*)", "/api/((?!auth/).*)"],
};
