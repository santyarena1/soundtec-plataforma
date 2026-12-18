"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { Search } from "lucide-react";

/**
 * Buscador del encabezado neutro. En el listado del catálogo no aparece:
 * ahí ya está el buscador de la página (con filtros y orden), y dos juntos confunden.
 */
export function PresentationSearch() {
  const pathname = usePathname();
  const params = useSearchParams();
  if (pathname === "/catalogo" && params.toString() !== "") return <div className="ml-auto" />;
  return (
    <form action="/catalogo" method="get" role="search" className="relative ml-auto hidden max-w-md flex-1 sm:block">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <input
        type="search"
        name="q"
        placeholder="Buscar por modelo, marca o palabra clave…"
        aria-label="Buscar productos"
        enterKeyHint="search"
        autoComplete="off"
        className="h-10 w-full rounded-full border border-border bg-card pl-9 pr-4 text-sm shadow-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-accent/40"
      />
    </form>
  );
}
