"use client";

import { useEffect, useSyncExternalStore } from "react";
import { sameOwner, type BrowserOwner } from "@/lib/browser-owner";

/**
 * Quién usa este navegador ahora (ver src/lib/browser-owner.ts). Lo fija el
 * layout (portal, catálogo público, admin) con el usuario de la sesión; lo
 * leen los guardados locales para usar la clave de ese usuario. Mientras no
 * se sabe (primer render) vale null y nadie lee ni escribe nada guardado.
 */

type Listener = () => void;

let current: BrowserOwner | null = null;
let announced: BrowserOwner | null = null;
const listeners = new Set<Listener>();

export function getBrowserOwner(): BrowserOwner | null {
  return current;
}

/** Fija el dueño y avisa a los guardados para que carguen lo suyo. */
export function setBrowserOwner(next: BrowserOwner) {
  current = next;
  if (sameOwner(announced, next)) return;
  announced = next;
  for (const l of listeners) l();
}

export function subscribeBrowserOwner(listener: Listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useBrowserOwner(): BrowserOwner | null {
  return useSyncExternalStore(subscribeBrowserOwner, getBrowserOwner, () => null);
}

/**
 * Va en el layout, antes del contenido. Al dibujar ya deja anotado el dueño
 * (sin avisar: así, al pasar de un usuario a otro sin recargar, nada muestra
 * lo del anterior ni por un instante) y después avisa para que cada guardado
 * cargue lo del usuario nuevo.
 */
export function BrowserOwnerSync({ owner }: { owner: BrowserOwner }) {
  if (typeof window !== "undefined" && !sameOwner(current, owner)) current = owner;
  useEffect(() => {
    setBrowserOwner(owner);
  }, [owner]);
  return null;
}
