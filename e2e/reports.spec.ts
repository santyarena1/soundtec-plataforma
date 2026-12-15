import { PrismaClient } from "@prisma/client";
import { expect, test } from "./test";
import { AUTH_FILES } from "./global-setup";

/**
 * Reportes: la pantalla muestra las novedades del período con links a donde se
 * resuelven (búsquedas sin resultados, nuevos detectados, solicitudes…), el
 * período se cambia, y la configuración de mails muestra la vista previa.
 * Una búsqueda sin resultados se siembra con un texto único y se borra al final.
 */
const prisma = new PrismaClient();
const QUERY = `e2e reporte ${Date.now().toString(36)}`;
const ART_OFFSET_MS = 3 * 3_600_000;
const day = (offsetDays: number) => new Date(Date.now() - ART_OFFSET_MS - offsetDays * 86_400_000).toISOString().slice(0, 10);

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await prisma.catalogSearch.createMany({
    data: [
      { query: QUERY, results: 0, surface: "catalogo", visitorKey: "v:e2e-reportes-1" },
      { query: QUERY, results: 0, surface: "portal", visitorKey: "v:e2e-reportes-2" },
    ],
  });
});

test.afterAll(async () => {
  await prisma.catalogSearch.deleteMany({ where: { query: QUERY } });
  await prisma.$disconnect();
});

test.describe("admin", () => {
  test.use({ storageState: AUTH_FILES.admin });

  test("muestra las novedades del período y cada línea lleva a donde se resuelve", async ({ page }) => {
    await page.goto(`/admin/reportes?periodo=custom&desde=${day(2)}&hasta=${day(0)}`, { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: "Reportes", level: 1 })).toBeVisible();
    await expect(page.getByTestId("report-figures")).toContainText("búsquedas sin resultados");
    await expect(page.getByRole("heading", { name: "Nuevos detectados para aprobar" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Cambios de costo" })).toBeVisible();

    const row = page.getByTestId("report-no-results").filter({ hasText: QUERY });
    await expect(row).toContainText("2 personas");
    await expect(row.getByRole("link")).toHaveAttribute("href", `/admin/products?q=${encodeURIComponent(QUERY)}`);

    const pending = page.getByTestId("report-pending-new").first();
    if (await pending.isVisible().catch(() => false)) {
      await expect(pending.getByRole("link")).toHaveAttribute("href", /\/admin\/sync\/corridas\//);
    }
  });

  test("el período se cambia: 7 días, 30 días y de fecha a fecha", async ({ page }) => {
    await page.goto("/admin/reportes", { waitUntil: "networkidle" });
    await expect(page.getByText(/Novedades de los últimos 7 días/)).toBeVisible();
    await page.getByTestId("report-period").getByRole("link", { name: "30 días" }).click();
    await expect(page).toHaveURL(/periodo=30/);
    await expect(page.getByText(/Novedades de los últimos 30 días/)).toBeVisible();
    await page.locator("#report-from").fill(day(10));
    await page.locator("#report-to").fill(day(3));
    await page.getByRole("button", { name: "Ver" }).click();
    await expect(page).toHaveURL(/periodo=custom/);
    await expect(page.getByText(/Novedades del /)).toBeVisible();
  });

  test("configurar mails: destinatarios, frecuencia y vista previa del resumen y del aviso", async ({ page }) => {
    await page.goto("/admin/reportes", { waitUntil: "networkidle" });
    await page.getByRole("link", { name: "Configurar mails" }).click();
    await expect(page.getByRole("heading", { name: "Reportes por mail", level: 1 })).toBeVisible();
    const form = page.getByTestId("report-mail-form");
    await expect(form.getByLabel("Semanal")).toBeVisible();
    await expect(form.getByText("Mandar un mail cuando una sincronización detecta productos nuevos")).toBeVisible();
    await expect(page.getByTestId("report-mail-status")).toContainText("Hoy le llega a:");
    await expect(page.getByTestId("report-digest-preview")).toBeVisible();
    await expect(page.getByTestId("report-notice-preview")).toBeVisible();
    await expect(form.getByRole("button", { name: "Guardar" })).toBeDisabled();
    await form.getByLabel("Diario").check();
    await expect(form.getByRole("button", { name: "Guardar" })).toBeEnabled();
  });
});

test.describe("vendedor", () => {
  test.use({ storageState: AUTH_FILES.seller });

  test("sin el permiso «Reportes» no entra ni lo ve en el menú", async ({ page }) => {
    await page.goto("/admin/reportes");
    await expect(page).not.toHaveURL(/\/admin\/reportes/);
    await expect(page.getByRole("link", { name: "Reportes", exact: true })).toHaveCount(0);
  });
});
