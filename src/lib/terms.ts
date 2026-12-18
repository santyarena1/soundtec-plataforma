/** Versión vigente de los Términos y condiciones. Cambiarla cuando cambie el texto de /terminos. */
export const TERMS_VERSION = "2026-12-18";
export const TERMS_UPDATED_LABEL = "18 de diciembre de 2026";
export const TERMS_PATH = "/terminos";

/** El tilde «Leí y acepto…» llega como "on" desde un checkbox de formulario. */
export function acceptedTerms(value: FormDataEntryValue | null): boolean {
  return value === "on" || value === "true";
}

export const TERMS_REQUIRED_MESSAGE = "Para continuar tenés que aceptar los Términos y condiciones.";
