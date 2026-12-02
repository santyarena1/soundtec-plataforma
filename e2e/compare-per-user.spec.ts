import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";
import type { Page } from "@playwright/test";
import { expect, test } from "./test";
import { AUTH_FILES } from "./global-setup";

/**
 * La selección para comparar es de cada usuario aunque compartan el navegador
 * (reporte: «Comparar 2 de 4» le mostraba a otro usuario lo elegido por el
 * anterior). A elige 2, sale, entra B en el mismo navegador → B no ve nada;
 * vuelve A → recupera los suyos. Con «Ver como», la vista no muestra lo del
 * admin. Base de PRUEBA.
 */
const prisma = new PrismaClient();
const DEMO_EMAIL = "cliente.demo@soundtec.com.ar";
const stamp = Date.now().toString(36);
const users = {
  a: { email: `e2e-comparar-a-${stamp}@soundtec.test`, password: `Clave-e2e-A-${stamp}!` },
  b: { email: `e2e-comparar-b-${stamp}@soundtec.test`, password: `Clave-e2e-B-${stamp}!` },
};
let demoId = "";

test.beforeAll(async () => {
  const demo = await prisma.user.findUnique({ where: { email: DEMO_EMAIL }, select: { id: true, clientId: true } });
  if (!demo) throw new Error(`Falta el cliente demo ${DEMO_EMAIL} en la base de prueba.`);
  demoId = demo.id;
  for (const [key, u] of Object.entries(users)) {
    await prisma.user.create({
      data: { email: u.email, name: `E2E comparar ${key.toUpperCase()}`, role: "CLIENT", clientId: demo.clientId, passwordHash: await bcrypt.hash(u.password, 10), isActive: true },
    });
  }
});

test.afterAll(async () => {
  await prisma.user.deleteMany({ where: { email: { in: [users.a.email, users.b.email] } } });
  await prisma.rateLimitBucket.deleteMany({ where: { key: { startsWith: "login:" } } }).catch(() => null);
  await prisma.$disconnect();
});

const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/comparar-por-usuario/${name}.png`, fullPage: false });
const tray = (page: Page) => page.locator('section[aria-label="Productos para comparar"]');
/** «Comparar» de cada producto (sin marcar / marcado), no otros botones con aria-pressed (p. ej. «Destacar» del admin). */
const freeToggles = (page: Page) => page.locator('main button[title^="Sumar a la comparación"]');
const pressedToggles = (page: Page) => page.locator('main button[title="Quitar de la comparación"]');

async function login(page: Page, u: { email: string; password: string }) {
  await page.goto("/login");
  await page.locator("#email").fill(u.email);
  await page.locator("#password").fill(u.password);
  await page.getByRole("button", { name: /iniciar sesi/i }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 120_000 });
}

async function logout(page: Page) {
  await page.goto("/portal");
  await page.getByRole("button", { name: "Salir", exact: true }).click();
  await page.waitForURL((url) => url.pathname.startsWith("/login"), { timeout: 120_000 });
}

/** Catálogo con productos a la vista y sus botones «Comparar». */
async function openCatalog(page: Page) {
  await page.goto("/portal/products?q=amplificador");
  await page.locator("main article").first().waitFor({ timeout: 180_000 });
  await expect(freeToggles(page).nth(1)).toBeAttached();
}

async function pickTwo(page: Page): Promise<string[]> {
  await openCatalog(page);
  // En PC el botón aparece al pasar el mouse: se le manda el clic directo. Reintenta
  // hasta que la página terminó de cargar (en dev la hidratación tarda).
  for (const n of [1, 2]) {
    await expect(async () => {
      if ((await pressedToggles(page).count()) < n) await freeToggles(page).first().dispatchEvent("click");
      expect(await pressedToggles(page).count()).toBe(n);
    }).toPass({ timeout: 60_000 });
  }
  await expect(tray(page)).toContainText("2 de 4");
  return tray(page).locator("img").evaluateAll((imgs) => imgs.map((img) => (img as HTMLImageElement).alt));
}

test.describe("mismo navegador, distintos usuarios", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("A elige 2, entra B y no ve nada; vuelve A y recupera los suyos", async ({ page }) => {
    await login(page, users.a);
    const picked = await pickTwo(page);
    await shot(page, "01-a-eligio-dos");

    await logout(page);
    await login(page, users.b);
    await openCatalog(page);
    await expect(pressedToggles(page)).toHaveCount(0);
    await expect(tray(page)).toHaveCount(0);
    await shot(page, "02-b-no-ve-nada");

    // Lo que guardó A sigue en el navegador, pero con su clave (no la de B ni sin dueño).
    const keys = await page.evaluate(() => Object.keys(window.localStorage).filter((k) => k.startsWith("soundtec:compare")));
    expect(keys.some((k) => k === "soundtec:compare:v1")).toBe(false);
    expect(keys.every((k) => k.startsWith("soundtec:compare:v2:u:"))).toBe(true);

    await logout(page);
    await login(page, users.a);
    await openCatalog(page);
    await expect(tray(page)).toContainText("2 de 4");
    const back = await tray(page).locator("img").evaluateAll((imgs) => imgs.map((img) => (img as HTMLImageElement).alt));
    expect(back).toEqual(picked);
    await shot(page, "03-a-recupera-los-suyos");
  });

  test("la selección vieja sin dueño se descarta", async ({ page }) => {
    await page.goto("/login");
    await page.evaluate(() =>
      window.localStorage.setItem("soundtec:compare:v1", JSON.stringify({ v: 1, items: [{ id: "viejo1", name: "Viejo 1" }, { id: "viejo2", name: "Viejo 2" }] }))
    );
    await login(page, users.b);
    await openCatalog(page);
    await expect(tray(page)).toHaveCount(0);
    expect(await page.evaluate(() => window.localStorage.getItem("soundtec:compare:v1"))).toBeNull();
  });
});

test.describe("admin con «Ver como»", () => {
  test.use({ storageState: AUTH_FILES.admin });

  test("la vista no muestra la selección del admin y al salir el admin tiene la suya", async ({ page }) => {
    await pickTwo(page);

    await page.goto(`/admin/users/${demoId}`);
    await page.getByTestId("ver-como-boton").click();
    await page.waitForURL(/\/portal(\/|$|\?)/);
    await openCatalog(page);
    await expect(page.getByTestId("ver-como-bar")).toBeVisible();
    await expect(pressedToggles(page)).toHaveCount(0);
    await expect(tray(page)).toHaveCount(0);
    await shot(page, "04-ver-como-sin-lo-del-admin");

    await Promise.all([
      page.waitForURL((url) => url.pathname === `/admin/users/${demoId}`, { timeout: 180_000 }),
      page.getByTestId("ver-como-salir").click({ noWaitAfter: true }),
    ]);
    await openCatalog(page);
    await expect(tray(page)).toContainText("2 de 4");
    await tray(page).getByRole("button", { name: "Vaciar" }).click();
    await expect(tray(page)).toHaveCount(0);
  });
});
