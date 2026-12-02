"use client";

import { Suspense, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { ownerStorageKey, type BrowserOwner } from "@/lib/browser-owner";
import { getBrowserOwner, useBrowserOwner } from "@/components/session/browser-owner";

/**
 * Dónde se guarda la última vista de cada catálogo (por pestaña del navegador y
 * por usuario: otro que entre en la misma pestaña no hereda la búsqueda).
 */
export type CatalogMemoryKey = "portal" | "public" | "admin";

const legacyKey = (key: CatalogMemoryKey) => `soundtec:catalog:${key}`;
const storageKey = (key: CatalogMemoryKey, owner: BrowserOwner | null) => ownerStorageKey(legacyKey(key), owner);

function readSaved(key: CatalogMemoryKey): string | null {
  const scoped = storageKey(key, getBrowserOwner());
  if (!scoped) return null;
  try {
    return window.sessionStorage.getItem(scoped);
  } catch {
    return null;
  }
}

function SaveCatalogUrl({ memoryKey }: { memoryKey: CatalogMemoryKey }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const owner = useBrowserOwner();
  useEffect(() => {
    // Se lee el dueño vigente (no el del render): nunca se guarda con la clave del usuario anterior.
    const scoped = storageKey(memoryKey, getBrowserOwner());
    if (!scoped) return;
    const query = searchParams.toString();
    try {
      window.sessionStorage.removeItem(legacyKey(memoryKey));
      window.sessionStorage.setItem(scoped, query ? `${pathname}?${query}` : pathname);
    } catch {
      // Sin almacenamiento (modo privado estricto): "Volver" usa el catálogo inicial.
    }
  }, [memoryKey, pathname, searchParams, owner]);
  return null;
}

/** Se monta en la página del catálogo: recuerda la búsqueda, filtros, orden y página actuales. */
export function RememberCatalog({ memoryKey }: { memoryKey: CatalogMemoryKey }) {
  return (
    <Suspense fallback={null}>
      <SaveCatalogUrl memoryKey={memoryKey} />
    </Suspense>
  );
}

/** "Volver al catálogo": vuelve a la última búsqueda guardada; si no hay, al catálogo inicial. */
export function BackToCatalogLink({
  memoryKey,
  fallbackHref,
  className,
  children,
  ...rest
}: {
  memoryKey: CatalogMemoryKey;
  fallbackHref: string;
  className?: string;
  children: ReactNode;
  "data-tour"?: string;
}) {
  const [href, setHref] = useState(fallbackHref);
  const owner = useBrowserOwner();
  useEffect(() => {
    const saved = readSaved(memoryKey);
    // Solo rutas internas del mismo catálogo.
    setHref(saved && saved.startsWith(fallbackHref.split("?")[0]) ? saved : fallbackHref);
  }, [memoryKey, fallbackHref, owner]);
  return (
    <Link href={href} className={className} {...rest}>
      {children}
    </Link>
  );
}
