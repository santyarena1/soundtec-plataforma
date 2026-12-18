import bcrypt from "bcryptjs";
import { mkdirSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import type { Page } from "@playwright/test";
import { expect, test } from "./test";

/**
 * «Ocultar precios para mostrar a tus clientes»: un cliente lo prende con un
 * PIN, el navegador queda en el catálogo sin precios ni marca SOUNDTEC (ni en
 * el HTML que manda el servidor), el portal redirige ahí, y solo sale con el
 * PIN. Base de PRUEBA: usa un usuario propio de la empresa del cliente demo.
 */
const prisma = new PrismaClient();
const DEMO_EMAIL = "cliente.demo@soundtec.com.ar";
const stamp = Date.now().toString(36);
const user = { email: `e2e-presentacion-${stamp}@soundtec.test`, password: `Clave-e2e-P-${stamp}!` };
const PIN = "4821";
const SHOTS = process.env.PRESENTATION_SHOTS_DIR ?? "test-results/modo-presentacion";
let userId = "";

test.beforeAll(async () => {
  mkdirSync(SHOTS, { recursive: true });
  const demo = await prisma.user.findUnique({ where: { email: DEMO_EMAIL }, select: { clientId: true } });
  if (!demo) throw new Error(`Falta el cliente demo ${DEMO_EMAIL} en la base de prueba.`);
  const created = await prisma.user.create({
    data: { email: user.email, name: "Integrador Prueba", role: "CLIENT", clientId: demo.clientId, passwordHash: await bcrypt.hash(user.password, 10), isActive: true },
    select: { id: true },
  });
  userId = created.id;
});

test.afterAll(async () => {
  await prisma.rateLimitBucket.deleteMany({ where: { key: { in: [`presentation-exit:${userId}`] } } }).catch(() => null);
  await prisma.rateLimitBucket.deleteMany({ where: { key: { startsWith: "login:" } } }).catch(() => null);
  await prisma.user.deleteMany({ where: { email: user.email } });
  await prisma.$disconnect();
});

const shot = (page: Page, name: string) => page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });

async function login(page: Page) {
  await page.goto("/login");
  await page.locator("#email").fill(user.email);
  await page.locator("#password").fill(user.password);
  await page.getByRole("button", { name: /iniciar sesi/i }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 120_000 });
}

async function dismissTutorial(page: Page) {
  const skip = page.getByRole("button", { name: "Ahora no" });
  // El handler de e2e/test.ts puede cerrarlo antes: el click no tiene que fallar si ya no está.
  if (await skip.isVisible({ timeout: 5_000 }).catch(() => false)) await skip.click({ timeout: 5_000 }).catch(() => null);
}

/**
 * En `next dev` desde un worktree con node_modules enlazado, la primera página
 * después de compilar /api/actividad a veces sale 500 (dos copias de React en
 * el compilador de desarrollo). Se reintenta una vez; en producción no pasa.
 */
async function gotoOk(page: Page, path: string) {
  const res = await page.goto(path);
  if (res && res.status() >= 500) await page.goto(path);
}

/** Lo que manda el servidor (no lo que se ve): ni precios ni SOUNDTEC. */
async function assertNeutralHtml(page: Page, path: string) {
  const res = await page.request.get(path, { maxRedirects: 0 });
  expect(res.status(), path).toBe(200);
  const html = await res.text();
  expect(html, `${path}: logo`).not.toContain("logo_soundtec");
  expect(html, `${path}: precio`).not.toMatch(/finalPriceUsd|priceBeforeDiscountUsd|USD\s?\d/);
  expect(html, `${path}: textos comerciales`).not.toMatch(/Consultá precio|Consultá stock|Activá tus descuentos|Preguntale a SOUNDTEC|Hablá con SOUNDTEC/);
  // El nombre de la empresa como texto (no en direcciones de imágenes ni claves internas).
  const text = html.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<[^>]+>/g, " ");
  expect(text, `${path}: SOUNDTEC en el texto`).not.toMatch(/soundtec/i);
}

test("activar, ver el catálogo sin precios ni marca y salir con el PIN", async ({ page }) => {
  await login(page);
  await page.goto("/portal/products?all=1");
  const toggle = page.getByRole("switch", { name: /Ocultar precios para mostrar a tus clientes/ }).first();
  await expect(toggle).toBeVisible();
  await dismissTutorial(page);
  await expect(page.getByRole("button", { name: "Ahora no" })).toBeHidden();
  await shot(page, "01-antes-portal-con-precios");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("switch", { name: /Ocultar precios para mostrar a tus clientes/ }).last().scrollIntoViewIfNeeded();
  await shot(page, "01b-antes-celular-interruptor");
  await page.setViewportSize({ width: 1280, height: 720 });

  // Activar: explica, pide PIN y rechaza los fáciles.
  await toggle.click();
  await expect(page.getByText("Sin precios, descuentos, ofertas ni stock.")).toBeVisible();
  await page.locator("#pm-pin").fill("1234");
  await page.locator("#pm-repeat").fill("1234");
  await page.getByRole("button", { name: "Ocultar precios" }).click();
  await expect(page.locator("p[role=alert]")).toContainText("fácil de adivinar");
  await page.locator("#pm-pin").fill(PIN);
  await page.locator("#pm-repeat").fill(PIN);
  await shot(page, "02-confirmacion-al-activar");
  await page.getByRole("button", { name: "Ocultar precios" }).click();
  await page.waitForURL((url) => url.pathname === "/catalogo", { timeout: 120_000 });
  await expect(page.locator("[data-presentation-header]")).toBeVisible();
  await expect(page.getByRole("button", { name: /Salir del modo presentación/ })).toBeVisible();
  await expect(page.locator("main article").first()).toBeVisible();
  await shot(page, "03-despues-catalogo-sin-precios");
  await expect(page).toHaveTitle("Catálogo");

  // El servidor no manda precios ni marca: catálogo, búsqueda, ficha y comparación.
  const firstHref = await page.locator("main article a[href^='/catalogo/']").first().getAttribute("href");
  expect(firstHref).toBeTruthy();
  await assertNeutralHtml(page, "/catalogo");
  await assertNeutralHtml(page, "/catalogo?all=1");
  await assertNeutralHtml(page, "/catalogo?q=parlante");
  await assertNeutralHtml(page, firstHref!);
  const hrefs = await page.locator("main article a[href^='/catalogo/']").evaluateAll((links) => links.map((l) => l.getAttribute("href")));
  const secondHref = hrefs.find((h) => h && h !== firstHref) ?? null;
  const compareUrl = `/catalogo/comparar?ids=${firstHref!.split("/").pop()},${secondHref!.split("/").pop()}`;
  await assertNeutralHtml(page, compareUrl);
  await page.goto(compareUrl);
  await expect(page.getByText("Precio", { exact: true })).toHaveCount(0);
  await shot(page, "04b-despues-comparar-sin-precios");

  // El portal (catálogo, ficha, favoritos, listas, pedidos) y el inicio redirigen al catálogo neutro.
  for (const path of ["/portal", "/portal/products?all=1", "/portal/wishlist", "/portal/lists", "/", "/login"]) {
    await page.goto(path);
    await expect(page, path).toHaveURL(/\/catalogo(\?|$)/);
  }
  await gotoOk(page, `/portal/products/${firstHref!.split("/").pop()}`);
  await expect(page).toHaveURL(firstHref!);
  await expect(page.locator("h1")).toBeVisible();
  await shot(page, "04-despues-ficha-sin-precios");

  // Celular.
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoOk(page, "/catalogo?all=1");
  await expect(page.getByRole("button", { name: "Salir", exact: true })).toBeVisible();
  await shot(page, "05-celular-catalogo");

  // Salir: PIN equivocado no sirve, el correcto vuelve al portal con precios.
  await page.getByRole("button", { name: "Salir", exact: true }).click();
  await page.locator("#pm-exit").fill("9999");
  await page.getByRole("button", { name: "Salir y ver precios" }).click();
  await expect(page.locator("p[role=alert]")).toContainText("El PIN no es correcto.");
  await page.locator("#pm-exit").fill(PIN);
  await shot(page, "06-celular-salir-con-pin");
  await page.getByRole("button", { name: "Salir y ver precios" }).click();
  await page.waitForURL((url) => url.pathname === "/portal/products", { timeout: 120_000 });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/portal/products?all=1");
  await expect(page.getByRole("switch", { name: /Ocultar precios para mostrar a tus clientes/ }).first()).toBeVisible();
});
