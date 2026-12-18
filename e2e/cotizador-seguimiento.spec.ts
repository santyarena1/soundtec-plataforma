import { randomBytes } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { expect, test } from "./test";
import { AUTH_FILES } from "./global-setup";
import { COTIZADOR_FIXTURES, ensureCotizadorFixtures } from "./cotizador-fixtures";

/**
 * Cotizador: seguimiento y trabajo en equipo. Recontacto con próximo contacto,
 * «En espera», reordenar líneas, pedir revisión, pedir un descuento a una
 * persona puntual (solo a ella le llega), asignar a otro usuario y «Para mí».
 */
const prisma = new PrismaClient();
const slow = expect.configure({ timeout: 90_000 });

test.describe.configure({ mode: "serial" });

let quoteId = "";
let quoteNumber = "";
let adminName = "";
let sellerName = "";
let lineNames: string[] = [];

const todayInput = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });

test.beforeAll(async () => {
  const seller = await prisma.user.findUniqueOrThrow({ where: { email: process.env.QA_SELLER_EMAIL! } });
  const admin = await prisma.user.findUniqueOrThrow({ where: { email: process.env.QA_ADMIN_EMAIL! } });
  adminName = admin.name;
  sellerName = seller.name;
  const { own } = await ensureCotizadorFixtures(prisma, { sellerId: seller.id, adminId: admin.id });
  const quick = await prisma.cotizadorClient.findFirst({ where: { linkedClientId: own.id } });
  // Dos productos de una cotización anterior (para reordenar).
  const source = await prisma.cotizadorItem.findMany({ where: { productId: { not: null } }, distinct: ["productId"], take: 2, orderBy: { createdAt: "desc" } });
  if (source.length < 2) throw new Error("Hacen falta cotizaciones anteriores con productos (corré antes e2e/cotizador.spec.ts).");
  const number = `COTR-E2E${Date.now().toString().slice(-6)}`;
  const quote = await prisma.cotizadorQuote.create({
    data: {
      number,
      status: "SENT",
      sentAt: new Date(),
      ownerId: seller.id,
      createdById: seller.id,
      clientId: quick?.id ?? null,
      shareToken: randomBytes(24).toString("base64url"),
      validUntil: new Date(Date.now() + 7 * 86_400_000),
      items: {
        create: source.map((i, index) => ({
          productId: i.productId,
          position: index + 1,
          quantity: 1,
          code: i.code,
          brand: i.brand,
          name: i.name,
          imageUrl: i.imageUrl,
          listPriceUsd: i.listPriceUsd,
          unitPriceUsd: i.unitPriceUsd,
          conditionLabel: i.conditionLabel,
        })),
      },
    },
  });
  quoteId = quote.id;
  quoteNumber = number;
  lineNames = source.map((i) => i.name);
});

test.afterAll(async () => {
  await prisma.$disconnect();
});

test.describe("vendedor", () => {
  test.use({ storageState: AUTH_FILES.seller });

  test("anota un contacto con próximo contacto hoy y aparece «Para recontactar»", async ({ page }) => {
    await page.goto(`/portal/cotizaciones/${quoteId}`, { waitUntil: "networkidle" });
    const box = page.getByTestId("follow-up");
    await box.getByRole("combobox").selectOption("whatsapp");
    await box.getByPlaceholder(/espera la aprobación/).fill("Prueba automática: lo piensa con el socio");
    await box.locator('input[type="date"]').nth(1).fill(todayInput());
    await box.getByRole("button", { name: "Guardar contacto" }).click();
    await slow(box).toContainText("Prueba automática: lo piensa con el socio");
    await slow(box).toContainText("Recontactar hoy");

    await page.goto("/portal/cotizaciones?vista=recontactar", { waitUntil: "networkidle" });
    const row = page.getByTestId("quote-row").filter({ hasText: quoteNumber });
    await slow(row).toContainText("Recontactar hoy");
    await expect(row).toContainText("Último contacto");

    await page.goto("/portal/cotizaciones?vista=para-mi", { waitUntil: "networkidle" });
    await slow(page.getByTestId("for-me-due")).toContainText(quoteNumber);
  });

  test("la marca «En espera», reordena las líneas y deja una nota interna", async ({ page }) => {
    await page.goto(`/portal/cotizaciones/${quoteId}`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "En espera", exact: true }).click();
    await slow(page.locator("header").filter({ hasText: quoteNumber })).toContainText("En espera");

    const lines = page.getByTestId("quote-line");
    await slow(lines.first()).toContainText(lineNames[0]!);
    await page.getByRole("button", { name: `Bajar ${lineNames[0]}` }).click();
    await slow(lines.first()).toContainText(lineNames[1]!);
    const order = await prisma.cotizadorItem.findMany({ where: { quoteId }, orderBy: { position: "asc" }, select: { name: true } });
    expect(order.map((o) => o.name)).toEqual([lineNames[1], lineNames[0]]);

    const notes = page.getByTestId("internal-notes");
    await notes.getByLabel("Nota interna").fill("Prueba automática: nota que no ve el cliente");
    await notes.getByRole("button", { name: "Agregar nota" }).click();
    await slow(notes).toContainText("Prueba automática: nota que no ve el cliente");

    await page.goto("/portal/cotizaciones?estado=ON_HOLD", { waitUntil: "networkidle" });
    await slow(page.getByTestId("quote-row").filter({ hasText: quoteNumber })).toBeVisible();
  });

  test("pide revisión y un descuento a una persona puntual", async ({ page }) => {
    await page.goto(`/portal/cotizaciones/${quoteId}`, { waitUntil: "networkidle" });
    const team = page.getByTestId("quote-team");
    await team.getByRole("button", { name: "Pedir revisión" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Usuario").selectOption({ label: adminName });
    await dialog.locator("textarea").fill("Prueba automática: revisá el precio de la línea 2");
    await dialog.getByRole("button", { name: "Pedir revisión" }).click();
    await slow(team.getByTestId("review-item").first()).toContainText(`Esperando a ${adminName}`);

    await page.getByRole("button", { name: "Pedir descuento para toda la cotización" }).click();
    const discount = page.getByRole("dialog");
    await discount.getByLabel("A quién le pedís el descuento").selectOption({ label: adminName });
    await discount.getByPlaceholder(/compra 10 unidades/).fill("Prueba automática: pedido a una persona");
    await discount.getByRole("button", { name: "Mandar pedido" }).click();
    await slow(page.getByText(`Descuento pedido a ${adminName} · esperando`).first()).toBeVisible();

    // Le llega solo a esa persona: queda a su nombre, no «a cualquier administrador».
    const admin = await prisma.user.findUniqueOrThrow({ where: { email: process.env.QA_ADMIN_EMAIL! } });
    const request = await prisma.cotizadorDiscountRequest.findFirstOrThrow({ where: { quoteId, status: "PENDING" }, orderBy: { createdAt: "desc" } });
    expect(request.assigneeId).toBe(admin.id);
    // El vendedor no aprueba descuentos: en «Para mí» no tiene ese bloque.
    await page.goto("/portal/cotizaciones?vista=para-mi", { waitUntil: "networkidle" });
    await expect(page.getByTestId("for-me-discounts")).toHaveCount(0);
  });
});

test.describe("admin", () => {
  test.use({ storageState: AUTH_FILES.admin });

  test("en «Para mí» ve la revisión y el descuento pedidos a él, y responde la revisión", async ({ page }) => {
    await page.goto("/portal/cotizaciones?vista=para-mi", { waitUntil: "networkidle" });
    await slow(page.getByTestId("for-me-reviews")).toContainText(quoteNumber);
    await slow(page.getByTestId("for-me-discounts").getByTestId("discount-request").filter({ hasText: quoteNumber })).toBeVisible();

    await page.getByTestId("for-me-reviews").getByRole("link", { name: "Revisar" }).first().click();
    await page.waitForURL(new RegExp(`/portal/cotizaciones/${quoteId}$`));
    const item = page.getByTestId("review-item").first();
    await item.getByLabel("Tu respuesta").fill("Prueba automática: está bien");
    await item.getByRole("button", { name: "Revisada" }).click();
    await slow(page.getByTestId("review-item").first()).toContainText(`Revisada por ${adminName}`);
  });
});

test.describe("vendedor (asignar)", () => {
  test.use({ storageState: AUTH_FILES.seller });

  test("la asigna al admin: la sigue viendo pero ya no la puede cambiar", async ({ page }) => {
    await page.goto(`/portal/cotizaciones/${quoteId}`, { waitUntil: "networkidle" });
    await page.getByTestId("quote-team").getByRole("button", { name: "Asignar a…" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Usuario").selectOption({ label: adminName });
    await dialog.getByRole("button", { name: "Asignar" }).click();
    await slow(page.getByTestId("quote-team")).toContainText(`La tiene ${adminName}`);
    await expect(page.getByTestId("quote-team")).toContainText(`la armó ${sellerName}`);
    await expect(page.getByTestId("quote-team").getByRole("button", { name: "Asignar a…" })).toHaveCount(0);
    const events = await prisma.cotizadorEvent.findMany({ where: { quoteId, kind: "assigned" } });
    expect(events.length).toBeGreaterThan(0);
  });
});

test.describe("admin (asignada)", () => {
  test.use({ storageState: AUTH_FILES.admin });

  test("le aparece en «Te las asignaron» y en la ficha del cliente", async ({ page }) => {
    await page.goto("/portal/cotizaciones?vista=para-mi", { waitUntil: "networkidle" });
    await slow(page.getByTestId("for-me-assigned")).toContainText(quoteNumber);
    const client = await prisma.client.findFirstOrThrow({ where: { companyName: COTIZADOR_FIXTURES.ownClient } });
    await page.goto(`/admin/clients/${client.id}?tab=cotizador`, { waitUntil: "networkidle" });
    await slow(page.getByTestId("client-quoter-quotes")).toContainText(quoteNumber);
  });
});
