"use client";

import { useEffect, useState, useTransition } from "react";
import { Loader2, Lock } from "lucide-react";
import { Modal } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { portalPathAfterExit } from "@/lib/presentation-mode";
import { disablePresentationMode } from "@/server/actions/presentation-mode";

/**
 * «Salir del modo presentación»: discreto pero a la vista en el encabezado.
 * Pide el PIN (o la contraseña de la cuenta) para que el cliente final no
 * pueda volver a ver precios tocando un botón.
 */
export function PresentationExit() {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-border px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
      >
        <Lock className="h-3.5 w-3.5" />
        <span className="sm:hidden">Salir</span>
        <span className="hidden sm:inline">Salir del modo presentación</span>
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="Volver a ver los precios" size="sm" icon={<Lock className="h-4 w-4" />}>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            const secret = String(new FormData(e.currentTarget).get("secret") ?? "");
            start(async () => {
              setError(null);
              const r = await disablePresentationMode(secret);
              if (!r.ok) return setError(r.error);
              window.location.assign(portalPathAfterExit(window.location.pathname, window.location.search));
            });
          }}
        >
          <p className="text-sm leading-relaxed text-muted-foreground">Escribí el PIN de 4 números que elegiste al ocultar los precios.</p>
          <div>
            <Label htmlFor="pm-exit">PIN</Label>
            <PasswordInput id="pm-exit" name="secret" autoComplete="off" required autoFocus />
            <p className="mt-1.5 text-xs text-muted-foreground">¿No te acordás del PIN? Escribí la contraseña de tu cuenta.</p>
          </div>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <Button type="submit" disabled={pending} className="w-full">
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {pending ? "Verificando…" : "Salir y ver precios"}
          </Button>
        </form>
      </Modal>
    </>
  );
}

/** Ícono neutro en la pestaña del navegador (el de la app es la «S» de SOUNDTEC). */
const NEUTRAL_ICON =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#334155"/><g fill="#fff"><rect x="7" y="7" width="8" height="8" rx="1.5"/><rect x="17" y="7" width="8" height="8" rx="1.5"/><rect x="7" y="17" width="8" height="8" rx="1.5"/><rect x="17" y="17" width="8" height="8" rx="1.5"/></g></svg>'
  );

export function NeutralFavicon() {
  useEffect(() => {
    const links = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"], link[rel="apple-touch-icon"]'));
    const previous = links.map((l) => [l, l.href, l.type] as const);
    for (const l of links) {
      l.href = NEUTRAL_ICON;
      l.type = "image/svg+xml";
    }
    return () => {
      for (const [l, href, type] of previous) {
        l.href = href;
        l.type = type;
      }
    };
  }, []);
  return null;
}
