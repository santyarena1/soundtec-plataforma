import { Suspense } from "react";
import Link from "next/link";
import { LayoutGrid } from "lucide-react";
import { NeutralFavicon, PresentationExit } from "./presentation-exit";
import { PresentationSearch } from "./presentation-search";

/**
 * Encabezado del modo presentación: neutro, sin logo ni datos de SOUNDTEC ni
 * del cliente. Solo «Catálogo», el buscador y la salida con PIN.
 */
export function PresentationHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/90 backdrop-blur supports-[backdrop-filter]:bg-background/70" data-presentation-header>
      <NeutralFavicon />
      <div className="container-page flex h-16 items-center gap-3">
        <Link href="/catalogo" className="flex shrink-0 items-center gap-2 text-base font-semibold text-foreground hover:text-accent">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-700 text-white">
            <LayoutGrid className="h-4 w-4" />
          </span>
          Catálogo
        </Link>
        <Suspense fallback={<div className="ml-auto" />}>
          <PresentationSearch />
        </Suspense>
        <PresentationExit />
      </div>
    </header>
  );
}
