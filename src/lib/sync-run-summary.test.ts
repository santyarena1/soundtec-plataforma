import { test } from "node:test";
import assert from "node:assert/strict";
import { friendlySyncError, runResultText, runStatusLabel, runTone } from "./sync-run-summary";
import { csvCell, runCsv } from "./sync-run-csv";

const base = { status: "COMPLETED", mode: "apply", created: 0, updated: 0, unchanged: 0, errors: 0 };

test("resultado en palabras", () => {
  assert.equal(runResultText({ ...base, updated: 3, unchanged: 246, newDetected: 12, errors: 1 }), "3 actualizados · 246 sin cambios · 12 nuevos detectados · 1 error");
  assert.equal(runResultText({ ...base, created: 1 }), "1 creado");
  assert.equal(runResultText({ ...base, unchanged: 249 }), "249 sin cambios");
  assert.equal(runResultText(base), "Sin productos para revisar");
});

test("una prueba habla en condicional", () => {
  assert.equal(runResultText({ ...base, mode: "preview", created: 2, updated: 1 }), "2 se crearían · 1 cambiaría");
  assert.equal(runStatusLabel("COMPLETED", "preview"), "Prueba (no aplicó nada)");
});

test("en curso muestra el avance", () => {
  assert.equal(runResultText({ ...base, status: "APPLYING", processed: 50, totalItems: 250 }), "En curso: 50 de 250");
});

test("tono", () => {
  assert.equal(runTone({ status: "COMPLETED", errors: 0 }), "success");
  assert.equal(runTone({ status: "COMPLETED", errors: 2 }), "warning");
  assert.equal(runTone({ status: "FAILED", errors: 0 }), "destructive");
});

test("errores técnicos traducidos", () => {
  assert.match(friendlySyncError("hallresearch.com respondió HTTP 503 al pedir …")!, /problemas/);
  assert.match(friendlySyncError("The operation was aborted due to timeout")!, /tardó demasiado/);
  assert.match(friendlySyncError("Reemplazada por una corrida nueva")!, /otra sincronización/);
  assert.equal(friendlySyncError(""), null);
  assert.equal(friendlySyncError("algo raro"), "algo raro");
});

test("CSV: una línea por campo cambiado, separador ; y BOM", () => {
  const csv = runCsv([
    { matchValue: "AT-1", productName: "Extensor", result: "Actualizado", changes: [{ field: "baseCostUsd", from: 10.5, to: 12 }, { field: "images", from: "1 foto", to: "2 fotos" }], error: null, productUrl: "https://x/admin/products/1" },
    { matchValue: "AT-2", productName: null, result: "Sin cambios", changes: [], error: null, productUrl: null },
  ]);
  const lines = csv.replace("﻿", "").trim().split("\r\n");
  assert.equal(csv.charCodeAt(0), 0xfeff);
  assert.equal(lines.length, 4);
  assert.equal(lines[1], '"AT-1";"Extensor";"Actualizado";"Costo USD";"10,5";"12";"";"https://x/admin/products/1"');
  assert.equal(lines[2].split(";")[3], '"Fotos"');
  assert.equal(lines[3], '"AT-2";"";"Sin cambios";"";"";"";"";""');
});

test("CSV: comillas, saltos y fórmulas", () => {
  assert.equal(csvCell('dice "hola"\nchau'), '"dice ""hola"" chau"');
  assert.equal(csvCell("=SUM(A1)"), `"'=SUM(A1)"`);
  assert.equal(csvCell(-3.5), '"-3,5"');
  assert.equal(csvCell(true), '"sí"');
});
