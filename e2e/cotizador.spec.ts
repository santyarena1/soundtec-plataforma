import { PrismaClient } from "@prisma/client";
import { expect, test } from "./test";
import { AUTH_FILES } from "./global-setup";
import { COTIZADOR_FIXTURES, ensureCotizadorFixtures } from "./cotizador-fixtures";

/**
 * Cotizador (flujo principal): el vendedor arma una cotización desde el
 * catálogo para su cliente → pide un descuento → un admin lo aprueba → la
 * manda → el link público la muestra sin login y sin datos internos.
 */
const prisma = new PrismaClient();
// Cada paso guarda en la base y vuelve a calcular precios: en «next dev» contra Neon tarda.
const slow = expect.configure({ timeout: 90_000 });
const CATALOG = `/portal/products?brand=${COTIZADOR_FIXTURES.crestronBrandId}&q=DM-NVX`;

test.describe.configure({ mode: "serial" });

let quotePath = "";
let publicLink = "";
let quoteNumber = "";

test.beforeAll(async () => {
  const seller = await prisma.user.findUniqueOrThrow({ where: { email: process.env.QA_SELLER_EMAIL! } });
  const admin = await prisma.user.findUniqueOrThrow({ where: { email: process.env.QA_ADMIN_EMAIL! } });
  await ensureCotizadorFixtures(prisma, { sellerId: seller.id, adminId: admin.id });
  // Arranca con el Cotizador apagado y sin cotización abierta.
  await prisma.cotizadorState.deleteMany({ where: { userId: seller.id } });
  // Pedidos que quedaron de corridas anteriores.
  await prisma.cotizadorDiscountRequest.updateMany({ where: { status: "PENDING", comment: { startsWith: "Prueba automática" } }, data: { status: "REJECTED", decisionNote: "Prueba vieja" } });
});

test.afterAll(async () => {
  await prisma.$disconnect();
});

test.describe("vendedor", () => {
  test.use({ storageState: AUTH_FILES.seller });

  test("arma la cotización desde el catálogo con los precios de su cliente y pide un descuento", async ({ page }) => {
    await page.goto(CATALOG, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Cotizador", exact: true }).click();
    await slow(page.getByText("¿Para quién es la cotización?")).toBeVisible();
    await page.getByPlaceholder("Buscá por nombre").fill("QA Hotel");
    await page.getByRole("button", { name: new RegExp(COTIZADOR_FIXTURES.ownClient) }).click();

    const strip = page.getByTestId("quoter-strip");
    await slow(strip).toContainText(COTIZADOR_FIXTURES.ownClient);
    await slow(strip).toContainText("10 % en Crestron");
    // Las tarjetas muestran el precio de ese cliente.
    const card = page.locator("article").first();
    await slow(card).toContainText("Precio de QA Hotel");
    await slow(card).toContainText("10 % en Crestron");
    // Sin cartel rojo de descuento sobre la foto con el Cotizador prendido.
    await expect(card.getByText(/^Descuento/)).toHaveCount(0);

    const add = card.getByTestId("add-to-quote");
    await add.click();
    await slow(add).toContainText("En la cotización (1)");
    // Agregar no abre el panel: la pestaña de abajo muestra el total y lo abre.
    const pill = page.getByTestId("quoter-pill");
    await slow(pill).toContainText("1 producto");
    await slow(pill).toContainText("+ IVA");
    await pill.click();
    await slow(page.getByTestId("quoter-panel")).toContainText("+ IVA");

    await page.getByRole("link", { name: "Ver cotización completa y enviar" }).click();
    await page.waitForURL(/\/portal\/cotizaciones\/[^/]+$/);
    quotePath = new URL(page.url()).pathname;
    await slow(page.getByRole("heading", { level: 1 })).toContainText(/COTR-\d{4,}/);
    quoteNumber = (await page.getByRole("heading", { level: 1 }).innerText()).trim();

    // No hay dónde poner un descuento a mano: se pide.
    await page.getByRole("button", { name: "Pedir descuento", exact: true }).first().click();
    await page.getByPlaceholder(/compra 10 unidades/).fill("Prueba automática: compra varias unidades");
    await page.getByRole("button", { name: "Mandar pedido" }).click();
    await slow(page.getByText("Descuento pedido · esperando aprobación").first()).toBeVisible();
  });
});

test.describe("admin", () => {
  test.use({ storageState: AUTH_FILES.admin });

  test("aprueba el pedido de descuento", async ({ page }) => {
    await page.goto("/admin/cotizador", { waitUntil: "networkidle" });
    const request = page.getByTestId("discount-request").filter({ hasText: quoteNumber }).first();
    await slow(request).toBeVisible();
    await request.getByLabel("Porcentaje de descuento").fill("10");
    await request.getByRole("button", { name: /^Aprobar/ }).click();
    await slow(page.getByText("Descuento aprobado y aplicado")).toBeVisible();
  });
});

test.describe("vendedor (después)", () => {
  test.use({ storageState: AUTH_FILES.seller, permissions: ["clipboard-read", "clipboard-write"] });

  test("ve el descuento aplicado, la manda y el link público no muestra datos internos", async ({ page, browser }) => {
    await page.goto(quotePath, { waitUntil: "networkidle" });
    await slow(page.getByText(/descuento aprobado 10 %/).first()).toBeVisible();
    await slow(page.getByText(/Aprobado: 10 % por/)).toBeVisible();

    await page.getByRole("button", { name: "Copiar link" }).click();
    await slow(page.getByText("Link copiado")).toBeVisible();
    publicLink = await page.evaluate(() => navigator.clipboard.readText());
    expect(publicLink).toMatch(/\/cotizacion\/[A-Za-z0-9_-]{20,}$/);
    await page.reload({ waitUntil: "networkidle" });
    await slow(page.locator("header").filter({ hasText: /COTR-/ })).toContainText("Enviada");

    const anon = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const pub = await anon.newPage();
    await pub.goto(publicLink, { waitUntil: "networkidle" });
    await slow(pub.getByRole("heading", { level: 1 })).toContainText(/COTR-/);
    await slow(pub.getByText("+ IVA").first()).toBeVisible();
    await slow(pub.getByRole("link", { name: "Descargar PDF" })).toBeVisible();
    // Solo para ver: no hay botón de aceptar.
    await slow(pub.getByRole("button", { name: /aceptar/i })).toHaveCount(0);
    const html = (await pub.content()).toLowerCase();
    for (const word of ["costo", "margen", "basecost", "markup", "historial"]) expect(html, `el link no tiene que decir «${word}»`).not.toContain(word);
    await anon.close();

    // Abrirlo la deja «Vista».
    await page.reload({ waitUntil: "networkidle" });
    await slow(page.locator("header").filter({ hasText: /COTR-/ })).toContainText("Vista");
  });

  test("no ve cotizaciones de otro ni la pantalla de aprobación", async ({ page }) => {
    const admin = await prisma.user.findUniqueOrThrow({ where: { email: process.env.QA_ADMIN_EMAIL! } });
    const others = await prisma.cotizadorQuote.findFirst({ where: { ownerId: admin.id }, select: { id: true } });
    if (others) {
      const res = await page.goto(`/portal/cotizaciones/${others.id}`);
      expect(res?.status()).toBe(404);
    }
    await page.goto("/admin/cotizador");
    await slow(page).not.toHaveURL(/\/admin\/cotizador/);
    const res = await page.request.get("/cotizacion/token-que-no-existe-1234567890");
    expect(res.status()).toBe(404);
  });
});
