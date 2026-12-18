"use client";

import { useState, useTransition } from "react";
import { EyeOff, Loader2 } from "lucide-react";
import { Modal } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { cn } from "@/lib/utils";
import { pinChoiceError, presentationRedirect } from "@/lib/presentation-mode";
import { enablePresentationMode } from "@/server/actions/presentation-mode";

/**
 * «Ocultar precios para mostrar a tus clientes»: va debajo de «Activá tus
 * descuentos». Al prenderlo pide un PIN de 4 números y deja este navegador en
 * el catálogo sin precios ni marca SOUNDTEC hasta que se ponga ese PIN.
 */
export function PresentationToggle({ className }: { className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        role="switch"
        aria-checked={false}
        onClick={() => setOpen(true)}
        data-tour="presentation-toggle"
        className={cn(
          "group flex w-full items-center gap-3 rounded-xl border border-border bg-card p-3 text-left transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40",
          className
        )}
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-secondary text-foreground">
          <EyeOff className="h-4 w-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold leading-tight text-foreground">Ocultar precios para mostrar a tus clientes</span>
          <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">Muestra solo las fichas, sin precios ni la marca SOUNDTEC.</span>
        </span>
        <span aria-hidden className="relative h-5 w-9 shrink-0 rounded-full bg-muted-foreground/30 transition-colors">
          <span className="absolute top-0.5 h-4 w-4 translate-x-0.5 rounded-full bg-white shadow" />
        </span>
      </button>
      <PresentationConfirm open={open} onClose={() => setOpen(false)} />
    </>
  );
}

function PresentationConfirm({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function submit(form: HTMLFormElement) {
    const data = new FormData(form);
    const pin = String(data.get("pin") ?? "").trim();
    const repeat = String(data.get("repeat") ?? "").trim();
    const problem = pinChoiceError(pin, repeat);
    if (problem) return setError(problem);
    start(async () => {
      setError(null);
      const r = await enablePresentationMode(pin, repeat);
      if (!r.ok) return setError(r.error);
      const { pathname, search } = window.location;
      window.location.assign(presentationRedirect(pathname, search) ?? pathname + search);
    });
  }

  return (
    <Modal open={open} onClose={onClose} title="Ocultar precios para mostrar a tus clientes" icon={<EyeOff className="h-4 w-4" />}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit(e.currentTarget);
        }}
      >
        <div className="space-y-2 text-sm leading-relaxed">
          <p>El catálogo se va a ver como para tu cliente:</p>
          <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
            <li>Sin precios, descuentos, ofertas ni stock.</li>
            <li>Sin el logo ni los datos de SOUNDTEC, y sin tu nombre.</li>
            <li>Con fotos, marcas, modelos, descripciones, especificaciones y documentos, como siempre.</li>
          </ul>
          <p>
            Para volver a ver los precios vas a tener que escribir un <strong>PIN de 4 números</strong>. Elegilo ahora y anotalo. Si te lo olvidás, también sirve la
            contraseña de tu cuenta.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label htmlFor="pm-pin">PIN (4 números)</Label>
            <PasswordInput id="pm-pin" name="pin" inputMode="numeric" maxLength={4} autoComplete="off" required className="text-lg tracking-[0.3em]" />
          </div>
          <div>
            <Label htmlFor="pm-repeat">Repetí el PIN</Label>
            <PasswordInput id="pm-repeat" name="repeat" inputMode="numeric" maxLength={4} autoComplete="off" required className="text-lg tracking-[0.3em]" />
          </div>
        </div>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
            Cancelar
          </Button>
          <Button type="submit" disabled={pending}>
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <EyeOff className="h-4 w-4" />}
            Ocultar precios
          </Button>
        </div>
      </form>
    </Modal>
  );
}
