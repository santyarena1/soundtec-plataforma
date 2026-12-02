import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isDarkenedPixel, isSamsungInternet, isSnoozed, parseDismissedAt, shouldShowSamsungNotice } from "./notice";

const SAMSUNG_UA =
  "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/27.0 Chrome/125.0.0.0 Mobile Safari/537.36";
const CHROME_UA = "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const NOW = Date.parse("2026-12-02T12:00:00.000Z");
const DAY = 24 * 60 * 60 * 1000;

describe("aviso de modo oscuro de Samsung Internet", () => {
  it("reconoce Samsung Internet solo por su UA", () => {
    assert.equal(isSamsungInternet(SAMSUNG_UA), true);
    assert.equal(isSamsungInternet(CHROME_UA), false);
    assert.equal(isSamsungInternet(""), false);
    assert.equal(isSamsungInternet(undefined), false);
  });

  it("el píxel blanco oscurecido se detecta; blanco puro o datos raros, no", () => {
    assert.equal(isDarkenedPixel([179, 179, 179]), true);
    assert.equal(isDarkenedPixel([255, 255, 249]), true);
    assert.equal(isDarkenedPixel([255, 255, 255]), false);
    assert.equal(isDarkenedPixel([250, 250, 250]), false);
    assert.equal(isDarkenedPixel(new Uint8ClampedArray([255, 255, 255, 255])), false);
    assert.equal(isDarkenedPixel(null), false);
    assert.equal(isDarkenedPixel([0, 0]), false);
  });

  it("la fecha de cierre vale 30 días; inválida o en el futuro no cuenta", () => {
    assert.equal(parseDismissedAt(null), null);
    assert.equal(parseDismissedAt("cualquier cosa"), null);
    assert.equal(isSnoozed(NOW - 29 * DAY, NOW), true);
    assert.equal(isSnoozed(NOW - 30 * DAY, NOW), false);
    assert.equal(isSnoozed(NOW + DAY, NOW), false);
    assert.equal(isSnoozed(null, NOW), false);
  });

  it("se muestra solo en Samsung, oscurecido y sin cierre vigente", () => {
    const base = { userAgent: SAMSUNG_UA, darkened: true, dismissedAtRaw: null, now: NOW };
    assert.equal(shouldShowSamsungNotice(base), true);
    assert.equal(shouldShowSamsungNotice({ ...base, userAgent: CHROME_UA }), false);
    assert.equal(shouldShowSamsungNotice({ ...base, darkened: false }), false);
    assert.equal(shouldShowSamsungNotice({ ...base, dismissedAtRaw: new Date(NOW - 5 * DAY).toISOString() }), false);
    assert.equal(shouldShowSamsungNotice({ ...base, dismissedAtRaw: new Date(NOW - 31 * DAY).toISOString() }), true);
    assert.equal(shouldShowSamsungNotice({ ...base, dismissedAtRaw: "roto" }), true);
  });

  it("Chrome nunca lo muestra, aunque el detector diera oscurecido", () => {
    assert.equal(shouldShowSamsungNotice({ userAgent: CHROME_UA, darkened: true, dismissedAtRaw: null, now: NOW }), false);
  });
});

describe("lugar de la franja", () => {
  it("queda arriba de la barra más alta que esté fija abajo", async () => {
    const { bottomOffsetFrom, NOTICE_GAP_PX } = await import("./notice");
    assert.equal(bottomOffsetFrom(800, []), NOTICE_GAP_PX);
    assert.equal(bottomOffsetFrom(800, [{ top: 736, bottom: 800 }]), 64 + NOTICE_GAP_PX);
    // El botón del catálogo flota a 12 px del borde: cuenta igual.
    assert.equal(bottomOffsetFrom(800, [{ top: 736, bottom: 800 }, { top: 720, bottom: 788 }]), 80 + NOTICE_GAP_PX);
    assert.equal(bottomOffsetFrom(800, [{ top: Number.NaN, bottom: 800 }, { top: 900, bottom: 960 }]), NOTICE_GAP_PX);
  });

  it("una barra de arriba (menú del encabezado en PC) no la empuja", async () => {
    const { bottomOffsetFrom, NOTICE_GAP_PX } = await import("./notice");
    assert.equal(bottomOffsetFrom(800, [{ top: 12, bottom: 52 }]), NOTICE_GAP_PX);
  });
});
