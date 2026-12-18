"use client";

import { useEffect } from "react";
import type { SearchSurface, ViewSurface } from "@/lib/activity/audience";

export type ActivityEvent =
  | { kind: "view"; productId: string; surface: ViewSurface }
  | { kind: "search"; query: string; results: number; surface: SearchSurface };

/** Una búsqueda se manda cuando quedó quieta este tiempo: no se registra cada tecla. */
export const SEARCH_SETTLE_MS = 1500;
/** La ficha cuenta si la página quedó abierta al menos esto (descarta prefetch y rebotes instantáneos). */
const VIEW_SETTLE_MS = 600;

function send(event: ActivityEvent) {
  try {
    void fetch("/api/actividad", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(event),
      keepalive: true,
      credentials: "same-origin",
    }).catch(() => undefined);
  } catch {
    // Registro best-effort: nunca molesta a quien navega.
  }
}

/**
 * Registra una vista o una búsqueda desde el navegador (ver /api/actividad).
 * null = nada que registrar. Si el evento cambia antes de asentarse (sigue
 * escribiendo), el anterior no se manda.
 */
export function useActivityBeacon(event: ActivityEvent | null) {
  const key = event ? JSON.stringify(event) : "";
  useEffect(() => {
    if (!key) return;
    const parsed = JSON.parse(key) as ActivityEvent;
    if (parsed.kind === "search" && !parsed.query.trim()) return;
    const timer = window.setTimeout(() => send(parsed), parsed.kind === "search" ? SEARCH_SETTLE_MS : VIEW_SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [key]);
}

/** Versión componente, para páginas de servidor. No dibuja nada. */
export function ActivityBeacon({ event }: { event: ActivityEvent | null }) {
  useActivityBeacon(event);
  return null;
}
