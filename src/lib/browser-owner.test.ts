import { describe, it, before } from "node:test";
import assert from "node:assert/strict";
import { VISITOR_OWNER_ID, ownerStorageKey, resolveBrowserOwner, sameOwner } from "./browser-owner";
import { initialSeenIds } from "./changelog-seen";

describe("dueño de lo guardado en el navegador", () => {
  it("cada usuario tiene su clave y el visitante la suya, aparte", () => {
    const a = resolveBrowserOwner({ userId: "userA" });
    const b = resolveBrowserOwner({ userId: "userB" });
    const visitor = resolveBrowserOwner({ userId: null });
    assert.deepEqual(a, { id: "u:userA", persist: true });
    assert.equal(visitor.id, VISITOR_OWNER_ID);
    const keys = [a, b, visitor].map((o) => ownerStorageKey("soundtec:compare:v2", o));
    assert.deepEqual(keys, ["soundtec:compare:v2:u:userA", "soundtec:compare:v2:u:userB", "soundtec:compare:v2:visitante"]);
    assert.equal(new Set(keys).size, 3);
  });

  it("un id raro (vacío, con separadores) cuenta como visitante, nunca arma una clave ajena", () => {
    for (const userId of ["", undefined, "a:b", "x".repeat(65), "../u"]) {
      assert.equal(resolveBrowserOwner({ userId }).id, VISITOR_OWNER_ID);
    }
  });

  it("«Ver como» no usa la clave del admin ni la del cliente y no guarda nada", () => {
    const view = resolveBrowserOwner({ userId: "cliente1", viewing: { actorId: "admin1", targetId: "cliente1" } });
    assert.equal(view.persist, false);
    assert.equal(ownerStorageKey("soundtec:compare:v2", view), null);
    assert.notEqual(view.id, resolveBrowserOwner({ userId: "admin1" }).id);
    assert.notEqual(view.id, resolveBrowserOwner({ userId: "cliente1" }).id);
    // Otra vista (otro cliente) es otro dueño: no arrastra lo de la anterior.
    const other = resolveBrowserOwner({ userId: "cliente2", viewing: { actorId: "admin1", targetId: "cliente2" } });
    assert.equal(sameOwner(view, other), false);
  });

  it("sin dueño todavía no hay clave", () => {
    assert.equal(ownerStorageKey("x", null), null);
    assert.equal(sameOwner(null, null), true);
    assert.equal(sameOwner(null, resolveBrowserOwner({ userId: "u1" })), false);
  });

  it("novedades: la primera vez se dan por vistas todas menos la última", () => {
    const entries = [
      { id: "a", releasedAt: "2026-11-01T00:00:00Z" },
      { id: "c", releasedAt: "2026-12-01T00:00:00Z" },
      { id: "b", releasedAt: "2026-11-15T00:00:00Z" },
    ];
    assert.deepEqual(initialSeenIds(entries).sort(), ["a", "b"]);
    assert.deepEqual(initialSeenIds([]), []);
  });
});

/** localStorage de mentira para probar el guardado de comparar como en el navegador. */
class MemoryStorage {
  private data = new Map<string, string>();
  getItem(k: string) {
    return this.data.has(k) ? (this.data.get(k) as string) : null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, String(v));
  }
  removeItem(k: string) {
    this.data.delete(k);
  }
  keys() {
    return [...this.data.keys()];
  }
}

describe("selección para comparar por usuario (mismo navegador)", () => {
  const storage = new MemoryStorage();
  let store: typeof import("../components/compare/compare-store");
  let owners: typeof import("../components/session/browser-owner");
  const item = (id: string) => ({ id, name: `Producto ${id}`, brand: null, image: null });
  const ids = () => store.compareStore.get().map((i) => i.id);

  before(async () => {
    // Selección vieja, sin dueño: no se le tiene que pasar a nadie.
    storage.setItem("soundtec:compare:v1", JSON.stringify({ v: 1, items: [item("viejo1"), item("viejo2")] }));
    (globalThis as unknown as { window: unknown }).window = { localStorage: storage, addEventListener() {}, removeEventListener() {} };
    owners = await import("../components/session/browser-owner");
    store = await import("../components/compare/compare-store");
  });

  it("A elige 2, entra B: B no ve nada; vuelve A: recupera los suyos", () => {
    owners.setBrowserOwner(resolveBrowserOwner({ userId: "userA" }));
    assert.deepEqual(ids(), [], "la selección vieja sin dueño se descarta");
    assert.equal(storage.getItem("soundtec:compare:v1"), null);
    store.compareStore.toggle(item("p1"));
    store.compareStore.toggle(item("p2"));
    assert.deepEqual(ids(), ["p1", "p2"]);

    owners.setBrowserOwner(resolveBrowserOwner({ userId: "userB" }));
    assert.deepEqual(ids(), []);
    store.compareStore.toggle(item("p9"));

    owners.setBrowserOwner(resolveBrowserOwner({ userId: null }));
    assert.deepEqual(ids(), [], "sin sesión no aparece nada de nadie");

    owners.setBrowserOwner(resolveBrowserOwner({ userId: "userA" }));
    assert.deepEqual(ids(), ["p1", "p2"]);
    owners.setBrowserOwner(resolveBrowserOwner({ userId: "userB" }));
    assert.deepEqual(ids(), ["p9"]);
  });

  it("«Ver como» arranca vacío, no escribe nada y al salir el admin tiene lo suyo", () => {
    owners.setBrowserOwner(resolveBrowserOwner({ userId: "admin1" }));
    store.compareStore.toggle(item("a1"));
    const before = storage.keys().sort();

    owners.setBrowserOwner(resolveBrowserOwner({ userId: "userA", viewing: { actorId: "admin1", targetId: "userA" } }));
    assert.deepEqual(ids(), [], "ni lo del admin ni lo que el cliente dejó en otro lado");
    store.compareStore.toggle(item("v1"));
    assert.deepEqual(ids(), ["v1"]);
    assert.deepEqual(storage.keys().sort(), before, "la vista no guarda nada");

    owners.setBrowserOwner(resolveBrowserOwner({ userId: "admin1" }));
    assert.deepEqual(ids(), ["a1"]);
    owners.setBrowserOwner(resolveBrowserOwner({ userId: "userA" }));
    assert.deepEqual(ids(), ["p1", "p2"], "al cliente no le quedó nada de la vista");
  });
});
