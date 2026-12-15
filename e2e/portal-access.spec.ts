import { PrismaClient } from "@prisma/client";
import type { Page } from "@playwright/test";
import { expect, test } from "./test";
import { AUTH_FILES } from "./global-setup";

/**
 * «Qué puede ver y usar»: el admin aprueba una solicitud de cuenta dejando
 * solo una marca y sin precios. El cliente activa su cuenta, entra y ve solo
 * esa marca, sin precios, y un producto de otra marca no abre ni por URL.
 * Base de PRUEBA; al final se borra todo lo creado.
 */
const prisma = new PrismaClient();
const stamp = Date.now().toString(36);
const email = `e2e-acceso-${stamp}@soundtec.test`;
const company = `E2E Restricciones ${stamp}`;
const cuit = `30${String(Date.now()).slice(-9)}`;
const password = `Clave-e2e-${stamp}9`;
const SHOTS = process.env.E2E_SHOTS_DIR ?? "test-results/portal-access";

let requestId = "";
let allowed: { brandId: string; brandName: string; productId: string };
let other: { productId: string; brandName: string };
/** Una tercera marca con un producto con precio (para ver que el resto sigue con precio). */
let third: { productId: string; brandName: string };

const shot = (page: Page, name: string) => page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });

/** Una marca con productos a la vista y un producto de otra marca. */
async function pickBrands() {
  const visible = { isActive: true, brand: { is: { hiddenFromCatalog: false, isActive: true } }, category: { is: { hiddenFromCustomers: false } } };
  const groups = await prisma.product.groupBy({ by: ["brandId"], where: visible, _count: { _all: true }, orderBy: { _count: { brandId: "desc" } }, take: 8 });
  if (groups.length < 3) throw new Error("Hacen falta tres marcas con productos en la base de prueba.");
  const [a, b] = groups;
  const [brandA, productA, productB, brandB] = await Promise.all([
    prisma.brand.findUniqueOrThrow({ where: { id: a.brandId! }, select: { name: true } }),
    prisma.product.findFirstOrThrow({ where: { ...visible, brandId: a.brandId }, select: { id: true } }),
    prisma.product.findFirstOrThrow({ where: { ...visible, brandId: b.brandId }, select: { id: true } }),
    prisma.brand.findUniqueOrThrow({ where: { id: b.brandId! }, select: { name: true } }),
  ]);
  allowed = { brandId: a.brandId!, brandName: brandA.name, productId: productA.id };
  other = { productId: productB.id, brandName: brandB.name };
  for (const g of groups.slice(2)) {
    const priced = await prisma.product.findFirst({
      where: { ...visible, brandId: g.brandId, requiresQuote: false, baseCostUsd: { gt: 50 } },
      select: { id: true, brand: { select: { name: true } } },
    });
    if (priced) {
      third = { productId: priced.id, brandName: priced.brand!.name };
      return;
    }
  }
  throw new Error("Falta una tercera marca con un producto con precio.");
}

/** Entra al portal con la cuenta creada (el tutorial de bienvenida se descarta solo). */
async function clientPage(browser: import("@playwright/test").Browser) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.addLocatorHandler(page.getByRole("button", { name: "Ahora no" }), async (button) => {
    await button.click();
  });
  return { context, page };
}

test.beforeAll(async () => {
  await pickBrands();
  const created = await prisma.accountRequest.create({
    data: { company, cuit, fullName: "Cliente E2E Restringido", email, phone: "1155550000", activity: "Integrador", origin: "web" },
  });
  requestId = created.id;
});

test.afterAll(async () => {
  const req = await prisma.accountRequest.findUnique({ where: { id: requestId }, select: { createdClientId: true, createdUserId: true } });
  if (req?.createdUserId) await prisma.user.deleteMany({ where: { id: req.createdUserId } });
  await prisma.user.deleteMany({ where: { email } });
  if (req?.createdClientId) await prisma.client.deleteMany({ where: { id: req.createdClientId } });
  await prisma.accountRequest.deleteMany({ where: { id: requestId } });
  await prisma.rateLimitBucket.deleteMany({ where: { key: { startsWith: "login:" } } }).catch(() => null);
  await prisma.$disconnect();
});

test.describe.serial("aprobar con restricciones", () => {
  let activationUrl = "";

  test.describe("admin", () => {
    test.use({ storageState: AUTH_FILES.admin });

    test("aprueba dejando una sola marca y sin precios", async ({ page }) => {
      await page.goto("/admin/account-requests?status=PENDING");
      const card = page.locator("div.rounded-lg, [class*='card']").filter({ hasText: company }).first();
      await card.getByTestId("approve-request").click();
      const dialog = page.getByRole("dialog", { name: `Aprobar a ${company}` });
      await expect(dialog).toBeVisible({ timeout: 60_000 });
      await shot(page, "01-aprobar-sin-tocar");

      await dialog.getByRole("radiogroup", { name: "Marcas" }).getByRole("radio", { name: "Solo estas" }).click();
      await dialog.getByPlaceholder("Buscar marca…").fill(allowed.brandName);
      await dialog.getByTestId("brand-chooser").getByLabel(allowed.brandName, { exact: true }).check();
      await dialog.getByLabel(/Ver precios/).uncheck();
      await expect(dialog.getByText(`1 marca elegida: ${allowed.brandName}`)).toBeVisible({ timeout: 60_000 });
      await shot(page, "02-aprobar-con-restricciones");

      await dialog.getByTestId("confirm-approve").click();
      await expect(page.getByText(/^Aprobada\./)).toBeVisible({ timeout: 60_000 });
      await expect(page.getByText(new RegExp(`Qué puede ver y usar: Ve solo ${allowed.brandName} · sin precios`))).toBeVisible({ timeout: 60_000 });
      activationUrl = await page.locator("input[readonly]").first().inputValue();
      expect(activationUrl).toContain("/activar/");
      await shot(page, "03-aprobada");

      const req = await prisma.accountRequest.findUniqueOrThrow({ where: { id: requestId }, select: { createdClientId: true, createdUserId: true } });
      const activity = await prisma.clientActivity.findFirst({ where: { clientId: req.createdClientId!, referenceType: "portal_access" } });
      expect(activity?.body).toContain(`Ve solo ${allowed.brandName}`);

      // En Usuarios y permisos se ve el resumen y se puede cambiar.
      await page.goto(`/admin/users/${req.createdUserId}`);
      await expect(page.getByTestId("portal-access-summary")).toHaveText(`Ve solo ${allowed.brandName} · sin precios`);
      await shot(page, "04-usuario-que-puede-ver");
    });
  });

  test("el cliente ve solo esa marca, sin precios, y lo demás no abre", async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    // El tutorial de bienvenida del portal tapa la pantalla la primera vez.
    await page.addLocatorHandler(page.getByRole("button", { name: "Ahora no" }), async (button) => {
      await button.click();
    });
    const path = new URL(activationUrl).pathname;
    await page.goto(path);
    await page.locator("#pw").fill(password);
    await page.locator("#pw2").fill(password);
    await page.getByRole("button", { name: "Crear contraseña" }).click();
    await expect(page.getByText("¡Listo! Tu cuenta está activa.")).toBeVisible({ timeout: 60_000 });
    await page.goto("/login");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.getByRole("button", { name: /iniciar sesi/i }).click();
    await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 60_000 });

    await page.goto("/portal/products?all=1");
    await expect(page.getByText(allowed.brandName).first()).toBeVisible({ timeout: 60_000 });
    await expect(page.locator("body")).not.toContainText(other.brandName);
    await expect(page.locator("body")).not.toContainText(/USD\s*\d/);
    await shot(page, "05-cliente-catalogo");

    await page.goto(`/portal/products?brand=${allowed.brandId}`);
    await expect(page.locator(`a[href^="/portal/products/"]`).first()).toBeVisible({ timeout: 60_000 });
    await expect(page.locator("body")).not.toContainText(/USD\s*\d/);
    await shot(page, "05b-cliente-listado-sin-precios");

    // Buscar la otra marca no trae nada.
    await page.goto(`/portal/products?q=${encodeURIComponent(other.brandName)}`);
    await expect(page.getByText("Sin resultados")).toBeVisible({ timeout: 60_000 });

    await page.goto(`/portal/products/${allowed.productId}`);
    await expect(page.getByText("Consultá precio").first()).toBeVisible({ timeout: 60_000 });
    await expect(page.locator("body")).not.toContainText(/USD\s*\d/);
    await shot(page, "06-cliente-ficha-sin-precio");

    const blocked = await page.goto(`/portal/products/${other.productId}`);
    expect(blocked?.status()).toBe(404);
    await shot(page, "07-cliente-otra-marca-404");
    // También la ficha pública, con la sesión del cliente.
    // En `next dev` la primera vez que compila la ruta puede dar 500: se reintenta hasta el 404.
    await expect.poll(async () => (await page.request.get(`/catalogo/${other.productId}`)).status(), { timeout: 90_000 }).toBe(404);

    // El asistente tampoco conoce la otra marca (si la consulta llega a responder).
    const res = await page.request.post("/api/expo/chat", { data: { message: other.brandName, surface: "PUBLIC" } });
    if (res.ok()) {
      const body = (await res.json()) as { products?: Array<{ brandName?: string | null }> };
      expect((body.products ?? []).every((p) => p.brandName !== other.brandName)).toBe(true);
    }
    await context.close();
  });

  test.describe("admin cambia los modos", () => {
    test.use({ storageState: AUTH_FILES.admin });

    test("en Usuarios y permisos: una marca «Próximamente» y otra «Sin precios»", async ({ page }) => {
      const req = await prisma.accountRequest.findUniqueOrThrow({ where: { id: requestId }, select: { createdUserId: true } });
      await page.goto(`/admin/users/${req.createdUserId}`);
      const card = page.getByTestId("portal-access-card");
      await card.getByRole("button", { name: "Cambiar" }).click();
      await card.getByRole("radiogroup", { name: "Marcas" }).getByRole("radio", { name: "Todas menos estas" }).click();
      const chooser = card.getByTestId("brand-chooser");
      // La marca que estaba elegida sigue tildada; se suma la otra.
      await card.getByPlaceholder("Buscar marca…").fill(other.brandName);
      await chooser.getByLabel(other.brandName, { exact: true }).check();
      const modes = card.getByTestId("brand-modes");
      await modes.getByRole("radiogroup", { name: allowed.brandName, exact: true }).getByRole("radio", { name: "Sin precios" }).click();
      await modes.getByRole("radiogroup", { name: other.brandName, exact: true }).getByRole("radio", { name: "Próximamente" }).click();
      await card.getByLabel(/Ver precios/).check();
      await shot(page, "08-admin-modos-por-marca");
      await card.getByRole("button", { name: "Guardar" }).click();
      await expect(page.getByTestId("portal-access-summary")).toHaveText(`${other.brandName}: próximamente · ${allowed.brandName}: sin precios`);
      await shot(page, "09-admin-resumen-modos");
    });
  });

  test("el cliente ve la marca «Próximamente» atenuada y la «Sin precios» sin precio", async ({ browser }) => {
    const { context, page } = await clientPage(browser);
    await page.goto("/login");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.getByRole("button", { name: /iniciar sesi/i }).click();
    await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 60_000 });

    // Menú de marcas: la «Próximamente» se ve, atenuada y sin enlace.
    await page.goto("/portal/products");
    const soon = page.getByLabel(`${other.brandName} · Próximamente`).first();
    await expect(soon).toBeVisible({ timeout: 60_000 });
    expect(await soon.evaluate((el) => el.closest("a") === null)).toBe(true);
    await shot(page, "10-cliente-menu-proximamente");

    // Sus productos no se abren ni por URL.
    await expect.poll(async () => (await page.request.get(`/portal/products/${other.productId}`)).status(), { timeout: 90_000 }).toBe(404);

    // «Sin precios»: la ficha se ve, sin precio.
    await page.goto(`/portal/products/${allowed.productId}`);
    await expect(page.locator("p.text-3xl", { hasText: "Consultá precio" })).toBeVisible({ timeout: 60_000 });
    await shot(page, "11-cliente-marca-sin-precios");

    // El resto sigue con precio.
    await page.goto(`/portal/products/${third.productId}`);
    await expect(page.getByText(/USD\s*\d/).first()).toBeVisible({ timeout: 60_000 });
    await shot(page, "12-cliente-otra-marca-con-precio");
    await context.close();
  });
});
