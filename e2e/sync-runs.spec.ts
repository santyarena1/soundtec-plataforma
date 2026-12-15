import { PrismaClient } from "@prisma/client";
import { expect, test } from "./test";
import { AUTH_FILES } from "./global-setup";

/**
 * Sincronizaciones: la pantalla muestra cada proveedor con su última corrida, y
 * «Ver detalle» abre producto por producto qué cambió (antes → después), con
 * filtros, búsqueda, CSV y los nuevos detectados de la web del fabricante.
 * Necesita al menos una corrida de Hall Research (web) con cambios en la base de prueba.
 */
const prisma = new PrismaClient();

test.describe.configure({ mode: "serial" });
test.afterAll(async () => prisma.$disconnect());
test.use({ storageState: AUTH_FILES.admin });

async function runWithChanges() {
  const staged = await prisma.syncStagedProduct.findFirst({
    where: { action: "update", status: "applied", syncRun: { source: "HALL_RESEARCH_WEB" } },
    orderBy: { createdAt: "desc" },
    select: { syncRunId: true, matchValue: true },
  });
  test.skip(!staged, "No hay corridas de Hall Research con cambios en esta base (correr la sync una vez).");
  return staged!;
}

test("la pantalla muestra cada proveedor con su última corrida en palabras", async ({ page }) => {
  await page.goto("/admin/sync", { waitUntil: "networkidle" });
  const hall = page.getByTestId("provider-hall-research");
  await expect(hall.getByRole("heading", { name: "Hall Research" })).toBeVisible();
  const web = hall.getByTestId("channel-hall-research-web");
  await expect(web.getByText("Web hallresearch.com")).toBeVisible();
  await expect(web.getByRole("button", { name: "Sincronizar ahora" })).toBeVisible();
  await expect(web.getByTestId("last-run-result")).toHaveText(/sin cambios|actualizad|nuevos detectados|creado/);
  await expect(hall.getByTestId("channel-hall-price-list").getByRole("link", { name: "Subir lista nueva" })).toBeVisible();
  await expect(page.getByTestId("provider-crestron")).toBeVisible();
  await expect(page.getByTestId("provider-sonance")).toBeVisible();
  await expect(page.getByTestId("provider-soundtube")).toBeVisible();
});

test("el detalle de una corrida muestra qué cambió en cada producto, con filtros, búsqueda y CSV", async ({ page }) => {
  const { syncRunId, matchValue } = await runWithChanges();
  await page.goto(`/admin/sync/corridas/${syncRunId}`, { waitUntil: "networkidle" });
  await expect(page.getByTestId("run-result")).toContainText("actualizado");
  await expect(page.getByRole("tab", { name: /Actualizados/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("field-chips")).toBeVisible();

  const rows = page.getByTestId("run-rows");
  await page.getByLabel("Buscar producto").fill(matchValue);
  const row = rows.locator("tr", { has: page.getByRole("link", { name: matchValue, exact: true }) });
  await expect(row).toBeVisible();
  await expect(row.getByText("→").first()).toBeVisible();
  await expect(row.getByRole("link", { name: matchValue, exact: true })).toHaveAttribute("href", /\/admin\/products\//);

  // Filtrar por un campo desde «Qué cambió».
  await page.getByLabel("Buscar producto").fill("");
  const chip = page.getByTestId("field-chips").getByRole("button").first();
  const chipLabel = (await chip.innerText()).replace(/\s*\d+$/, "").trim();
  await chip.click();
  await expect(page.getByText(`Solo «${chipLabel}» · quitar`)).toBeVisible();
  await expect(rows.locator("tbody tr").first()).toContainText(chipLabel);

  // CSV con encabezado y una línea por campo.
  const csv = await page.request.get(`/api/admin/sync/run/${syncRunId}/export?filter=updated`);
  expect(csv.status()).toBe(200);
  expect(csv.headers()["content-type"]).toContain("text/csv");
  const body = await csv.text();
  expect(body).toContain('"Código";"Producto";"Resultado";"Campo";"Antes";"Después"');
  expect(body).toContain("Actualizado");
});

test("los nuevos detectados de la web se listan para aprobar", async ({ page }) => {
  const run = await prisma.syncRun.findFirst({
    where: { source: "HALL_RESEARCH_WEB", stats: { path: ["newDetected", "checkedAt"], not: "" } },
    orderBy: { startedAt: "desc" },
    select: { id: true, stats: true },
  });
  const items = ((run?.stats as { newDetected?: { items?: Array<{ status: string }> } } | null)?.newDetected?.items ?? []).filter((item) => item.status === "pending");
  test.skip(!run || items.length === 0, "No hay nuevos detectados pendientes en esta base.");
  await page.goto(`/admin/sync/corridas/${run!.id}?ver=nuevos`, { waitUntil: "networkidle" });
  const panel = page.getByTestId("detected-panel");
  await expect(panel).toBeVisible();
  const total = (run!.stats as { newDetected: { items: unknown[] } }).newDetected.items.length;
  await expect(panel.getByTestId("detected-row")).toHaveCount(total);
  await expect(panel.getByRole("button", { name: /Crear/ })).toBeDisabled();
  await panel.getByTestId("detected-row").first().getByRole("checkbox").check();
  await expect(panel.getByRole("button", { name: "Crear 1 seleccionados" })).toBeEnabled();
});

test("otras marcas: la tarjeta avisa los nuevos de las webs de fabricantes y el detalle muestra el resumen por marca", async ({ page }) => {
  const run = await prisma.syncRun.findFirst({
    where: { source: "CATALOG_WEB", status: "COMPLETED" },
    orderBy: { startedAt: "desc" },
    select: { id: true },
  });
  test.skip(!run, "No hay corridas de «Otras marcas» en esta base (correr la sync una vez).");
  await page.goto("/admin/sync", { waitUntil: "networkidle" });
  const card = page.getByTestId("provider-catalog-web");
  await expect(card.getByRole("heading", { name: "Otras marcas" })).toBeVisible();
  await expect(card.getByTestId("provider-note-catalog-web")).toContainText("Yamaha");
  await expect(card.getByTestId("channel-catalog-web").getByRole("button", { name: "Sincronizar ahora" })).toBeVisible();
  await page.goto(`/admin/sync/corridas/${run!.id}?ver=nuevos`, { waitUntil: "networkidle" });
  const brands = page.getByTestId("detected-brands");
  await expect(brands).toContainText("Bluesound Professional");
  await expect(brands).toContainText("FlatPanel Audio");
  await expect(brands).toContainText("BrightSign");
});
