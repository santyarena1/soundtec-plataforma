import { cookies } from "next/headers";
import { PRESENTATION_COOKIE, decodePresentationCookie, type PresentationState } from "@/lib/presentation-mode";

/** Estado del modo presentación en este navegador (null = apagado). */
export function getPresentationMode(): PresentationState | null {
  return decodePresentationCookie(cookies().get(PRESENTATION_COOKIE)?.value);
}

/** ¿Este navegador está mostrando el catálogo sin precios ni marca SOUNDTEC? */
export function isPresentationModeOn(): boolean {
  return getPresentationMode() !== null;
}
