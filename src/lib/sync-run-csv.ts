/**
 * CSV del detalle de una sincronización (puro, con tests): una línea por cada
 * campo que cambió, para abrir en Excel (separador «;» y BOM).
 */

import { fieldLabel } from "@/services/sync/change-diff";

export interface CsvRunRow {
  matchValue: string;
  productName: string | null;
  result: string;
  changes: Array<{ field: string; from: unknown; to: unknown }>;
  error: string | null;
  productUrl: string | null;
}

export function csvCell(value: unknown): string {
  let text: string;
  if (value == null) text = "";
  else if (typeof value === "string") text = value;
  else if (typeof value === "boolean") text = value ? "sí" : "no";
  else if (typeof value === "number") text = String(value).replace(".", ",");
  else text = JSON.stringify(value);
  // Evita que Excel interprete el texto como fórmula.
  if (typeof value === "string" && /^[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""').replace(/\r?\n/g, " ")}"`;
}

export const RUN_CSV_HEADER = ["Código", "Producto", "Resultado", "Campo", "Antes", "Después", "Error", "Ficha"];

export function runCsv(rows: CsvRunRow[]): string {
  const lines = [RUN_CSV_HEADER.map(csvCell).join(";")];
  for (const row of rows) {
    const base = [row.matchValue, row.productName ?? ""];
    const tail = (error: string | null) => [error ?? "", row.productUrl ?? ""];
    if (row.changes.length === 0) {
      lines.push([...base, row.result, "", "", "", ...tail(row.error)].map(csvCell).join(";"));
      continue;
    }
    for (const change of row.changes) {
      lines.push([...base, row.result, fieldLabel(change.field), change.from, change.to, ...tail(row.error)].map(csvCell).join(";"));
    }
  }
  return `﻿${lines.join("\r\n")}\r\n`;
}
