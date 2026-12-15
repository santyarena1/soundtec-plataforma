/**
 * Textos de la pantalla de sincronizaciones (puro, con tests): el resultado de
 * una corrida en palabras y los errores técnicos traducidos a algo que se
 * entienda.
 */

export interface RunCounts {
  status: string;
  mode: string;
  created: number;
  updated: number;
  unchanged: number;
  errors: number;
  processed?: number;
  totalItems?: number;
  newDetected?: number;
}

function plural(n: number, one: string, many: string): string {
  return `${n.toLocaleString("es-AR")} ${n === 1 ? one : many}`;
}

/** «3 actualizados · 246 sin cambios · 12 nuevos detectados · 1 error». */
export function runResultText(run: RunCounts): string {
  const preview = run.mode === "preview";
  const parts: string[] = [];
  if (run.created > 0) parts.push(preview ? plural(run.created, "se crearía", "se crearían") : plural(run.created, "creado", "creados"));
  if (run.updated > 0) parts.push(preview ? plural(run.updated, "cambiaría", "cambiarían") : plural(run.updated, "actualizado", "actualizados"));
  if (run.unchanged > 0) parts.push(`${run.unchanged.toLocaleString("es-AR")} sin cambios`);
  if ((run.newDetected ?? 0) > 0) parts.push(plural(run.newDetected!, "nuevo detectado", "nuevos detectados"));
  if (run.errors > 0) parts.push(plural(run.errors, "error", "errores"));
  if (run.status === "FAILED" && parts.length === 0) return "Falló antes de procesar productos";
  if (run.status === "ROLLED_BACK") return `Revertida${parts.length ? ` (${parts.join(" · ")})` : ""}`;
  if (["RUNNING", "APPLYING", "PENDING"].includes(run.status)) {
    const total = run.totalItems ?? 0;
    return total > 0 ? `En curso: ${(run.processed ?? 0).toLocaleString("es-AR")} de ${total.toLocaleString("es-AR")}` : "En curso";
  }
  return parts.length ? parts.join(" · ") : "Sin productos para revisar";
}

export type RunTone = "success" | "warning" | "destructive" | "muted";

export function runTone(run: Pick<RunCounts, "status" | "errors">): RunTone {
  if (run.status === "FAILED" || run.status === "CANCELLED") return "destructive";
  if (["RUNNING", "APPLYING", "PENDING", "PREVIEW_READY", "ROLLED_BACK"].includes(run.status)) return "warning";
  if (run.errors > 0) return "warning";
  if (run.status === "COMPLETED") return "success";
  return "muted";
}

const STATUS_LABELS: Record<string, string> = {
  PENDING: "Pendiente",
  RUNNING: "En curso",
  PREVIEW_READY: "Prueba a medias",
  APPLYING: "Aplicando",
  COMPLETED: "Terminada",
  FAILED: "Falló",
  CANCELLED: "Cancelada",
  ROLLED_BACK: "Revertida",
};

export function runStatusLabel(status: string, mode?: string): string {
  if (status === "COMPLETED" && mode === "preview") return "Prueba (no aplicó nada)";
  return STATUS_LABELS[status] ?? status;
}

const ERROR_RULES: Array<{ test: RegExp; text: string }> = [
  { test: /Reemplazada por una corrida nueva/i, text: "Se cortó porque arrancó otra sincronización de la misma fuente." },
  { test: /timeout|timed out|ETIMEDOUT|aborted|AbortError/i, text: "La web del proveedor tardó demasiado en responder. Probá de nuevo más tarde." },
  { test: /HTTP 401|HTTP 403|login|credenciales|unauthori[sz]ed|contraseña/i, text: "El proveedor rechazó el usuario o la contraseña. Revisalos en Configuración de fuentes." },
  { test: /HTTP 429|too many requests|rate limit/i, text: "El proveedor frenó las consultas por exceso. Esperá un rato antes de volver a correrla." },
  { test: /HTTP 5\d\d/i, text: "La web del proveedor está con problemas (error del lado de ellos). Probá más tarde." },
  { test: /ENOTFOUND|ECONNREFUSED|ECONNRESET|fetch failed|No se pudo descargar/i, text: "No se pudo conectar con la web del proveedor." },
  { test: /JSON inesperado|Unexpected token|invalid json/i, text: "La web del proveedor devolvió datos con un formato que no esperábamos. Puede que hayan cambiado su sitio." },
  { test: /Can't reach database|P1001|P1017|Connection terminated|connection closed/i, text: "Se cortó la conexión con la base de datos. Volvé a correrla: sigue desde donde quedó." },
  { test: /Unique constraint|P2002/i, text: "Hay dos productos con el mismo código; uno no se pudo guardar." },
  { test: /Translation failed/i, text: "No se pudieron traducir algunos textos; los productos se guardaron igual." },
];

/** Error técnico → explicación corta. Si no hay regla, devuelve el texto original recortado. */
export function friendlySyncError(message: string | null | undefined): string | null {
  const text = (message ?? "").trim();
  if (!text) return null;
  const rule = ERROR_RULES.find((candidate) => candidate.test.test(text));
  if (rule) return rule.text;
  return text.length > 200 ? `${text.slice(0, 200)}…` : text;
}
