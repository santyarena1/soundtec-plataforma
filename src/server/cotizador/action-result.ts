/** Respuesta común de las acciones del Cotizador: ok, o el texto del error para mostrar. */
import { z } from "zod";
import { QuoterError, requireQuoter, type QuoterContext } from "./access";

export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

export function failure(error: unknown): { ok: false; error: string } {
  if (error instanceof QuoterError) return { ok: false, error: error.message };
  if (error instanceof z.ZodError) return { ok: false, error: error.issues[0]?.message ?? "Revisá los datos." };
  // Las redirecciones de Next (sesión vencida) siguen su camino.
  if (error && typeof error === "object" && "digest" in error && String((error as { digest?: unknown }).digest).startsWith("NEXT_REDIRECT")) throw error;
  console.error("[cotizador]", error);
  return { ok: false, error: "No se pudo guardar. Probá de nuevo en un momento." };
}

export async function runQuoter<T extends object>(fn: (ctx: QuoterContext) => Promise<T>): Promise<Result<T>> {
  try {
    const ctx = await requireQuoter();
    return { ok: true, ...(await fn(ctx)) };
  } catch (error) {
    return failure(error);
  }
}
