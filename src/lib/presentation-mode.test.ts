import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { decodePresentationCookie, encodePresentationCookie, isValidPin, isWeakPin, pinChoiceError, portalPathAfterExit, presentationRedirect, withoutCommercialParams } from "./presentation-mode";

describe("Modo presentación: PIN", () => {
  it("acepta solo 4 números", () => {
    assert.equal(isValidPin("4821"), true);
    assert.equal(isValidPin("482"), false);
    assert.equal(isValidPin("48211"), false);
    assert.equal(isValidPin("48a1"), false);
    assert.equal(isValidPin(" 4821"), false);
  });

  it("rechaza los PIN que cualquiera adivina", () => {
    for (const pin of ["0000", "1111", "1234", "4321", "6789", "9876"]) assert.equal(isWeakPin(pin), true, pin);
    for (const pin of ["4821", "1357", "2580", "1123"]) assert.equal(isWeakPin(pin), false, pin);
  });

  it("explica qué está mal al elegirlo", () => {
    assert.equal(pinChoiceError("12", "12"), "El PIN tiene que tener 4 números.");
    assert.match(pinChoiceError("1234", "1234") ?? "", /fácil de adivinar/);
    assert.match(pinChoiceError("4821", "4812") ?? "", /no coinciden/);
    assert.equal(pinChoiceError("4821", "4821"), null);
  });
});

describe("Modo presentación: cookie", () => {
  it("guarda y lee quién lo prendió y el PIN cifrado", () => {
    const state = { userId: "ckuser123", pinHash: "$2a$10$abc./XYZ+ñ" };
    const value = encodePresentationCookie(state);
    assert.match(value, /^[A-Za-z0-9_-]+$/);
    assert.deepEqual(decodePresentationCookie(value), state);
  });

  it("una cookie vacía, rota o incompleta no cuenta", () => {
    assert.equal(decodePresentationCookie(undefined), null);
    assert.equal(decodePresentationCookie(""), null);
    assert.equal(decodePresentationCookie("no-es-base64-json"), null);
    assert.equal(decodePresentationCookie(encodePresentationCookie({ userId: "", pinHash: "x" })), null);
  });
});

describe("Modo presentación: adónde va cada dirección", () => {
  it("el catálogo neutro y sus fichas se ven tal cual", () => {
    assert.equal(presentationRedirect("/catalogo", ""), null);
    assert.equal(presentationRedirect("/catalogo/abc", ""), null);
    assert.equal(presentationRedirect("/catalogo/comparar", "?ids=a,b"), null);
  });

  it("el portal va a su equivalente sin precios", () => {
    assert.equal(presentationRedirect("/portal/products", "?brand=x"), "/catalogo?brand=x");
    assert.equal(presentationRedirect("/portal/products/p1", "?x=1"), "/catalogo/p1");
    assert.equal(presentationRedirect("/portal/comparar", "?ids=a,b"), "/catalogo/comparar?ids=a,b");
  });

  it("todo lo demás (inicio, pedidos, panel, login) vuelve al catálogo", () => {
    for (const path of ["/", "/portal", "/portal/wishlist", "/portal/lists/1", "/portal/requests", "/admin", "/login", "/expo", "/catalogos"]) {
      assert.equal(presentationRedirect(path, "?q=1"), "/catalogo", path);
    }
  });
});

describe("Modo presentación: al salir vuelve a la misma pantalla con precios", () => {
  it("catálogo, ficha y comparación", () => {
    assert.equal(portalPathAfterExit("/catalogo", "?brand=x"), "/portal/products?brand=x");
    assert.equal(portalPathAfterExit("/catalogo/p1", ""), "/portal/products/p1");
    assert.equal(portalPathAfterExit("/catalogo/comparar", "?ids=a,b"), "/portal/comparar?ids=a,b");
    assert.equal(portalPathAfterExit("/otra", ""), "/portal/products");
  });
});

describe("Modo presentación: filtros comerciales fuera de la URL", () => {
  it("saca etiquetas, descuento, favoritos, precio y orden por precio", () => {
    assert.equal(withoutCommercialParams("/catalogo", { brand: "b1", tag: "liquidacion", discount: "1", sort: "price_asc" }), "/catalogo?brand=b1");
    assert.equal(withoutCommercialParams("/catalogo", { label: ["a", "b"], fav: "1", minPrice: "10" }), "/catalogo");
  });

  it("sin filtros comerciales no cambia nada", () => {
    assert.equal(withoutCommercialParams("/catalogo", { brand: "b1", q: "parlante", sort: "name_asc" }), null);
  });
});
