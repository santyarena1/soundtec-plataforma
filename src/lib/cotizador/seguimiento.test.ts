import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canAccessQuote,
  canApproveDiscounts,
  contactDue,
  dateInputToDate,
  effectiveStatus,
  endOfTodayBuenosAires,
  isEditable,
  MANUAL_STATUSES,
  moveInOrder,
  STATUS_LABEL,
} from "./core";
import { discountRequestSchema, followUpSchema, reviewAnswerSchema, statusSchema } from "./schemas";
import { PRESET_SELLER } from "@/lib/permissions";

// ─── «En espera» ────────────────────────────────────────────────────────────

test("«En espera»: estado manual, editable y que no vence", () => {
  assert.equal(STATUS_LABEL.ON_HOLD, "En espera");
  assert.ok(MANUAL_STATUSES.includes("ON_HOLD"));
  assert.equal(isEditable("ON_HOLD"), true);
  assert.equal(effectiveStatus("ON_HOLD", new Date(2020, 0, 1)), "ON_HOLD");
  assert.equal(statusSchema.safeParse({ quoteId: "q", status: "ON_HOLD" }).success, true);
});

// ─── Recontactos ────────────────────────────────────────────────────────────

test("recontactar: vencido, hoy o más adelante (hora de Buenos Aires)", () => {
  const now = new Date("2026-12-18T15:00:00-03:00");
  assert.equal(contactDue(null, now), null);
  assert.equal(contactDue(new Date("2026-12-17T09:00:00-03:00"), now), "overdue");
  assert.equal(contactDue(new Date("2026-12-18T09:00:00-03:00"), now), "today");
  // 23:30 de Buenos Aires ya es el 19 en UTC: igual cuenta como hoy.
  assert.equal(contactDue(new Date("2026-12-18T23:30:00-03:00"), now), "today");
  assert.equal(contactDue(new Date("2026-12-19T09:00:00-03:00"), now), null);
  assert.equal(endOfTodayBuenosAires(now).toISOString(), "2026-12-19T02:59:59.999Z");
});

test("fecha del formulario → fecha en Buenos Aires", () => {
  assert.equal(dateInputToDate("2026-12-20", "start")?.toISOString(), "2026-12-20T12:00:00.000Z");
  assert.equal(dateInputToDate("", "start"), null);
  assert.equal(dateInputToDate("20/12/2026"), null);
});

test("seguimiento: valida medio y comentario; fechas vacías quedan en null", () => {
  const ok = followUpSchema.parse({ quoteId: "q", contactedAt: "", channel: "whatsapp", comment: "Le interesa", nextContactAt: "2026-12-22" });
  assert.equal(ok.contactedAt, null);
  assert.equal(ok.nextContactAt, "2026-12-22");
  assert.equal(followUpSchema.safeParse({ quoteId: "q", channel: "fax", comment: "x y" }).success, false);
  assert.equal(followUpSchema.safeParse({ quoteId: "q", channel: "call", comment: "" }).success, false);
});

// ─── Equipo ─────────────────────────────────────────────────────────────────

test("acceso: la ve quien la tiene, quien la armó, revisores, a quien se le pidió descuento y admins", () => {
  const quote = { ownerId: "nuevo", createdById: "creador" };
  assert.equal(canAccessQuote({ id: "nuevo", isAdmin: false }, quote), true);
  assert.equal(canAccessQuote({ id: "creador", isAdmin: false }, quote), true);
  assert.equal(canAccessQuote({ id: "revisor", isAdmin: false }, quote, ["revisor"]), true);
  assert.equal(canAccessQuote({ id: "otro", isAdmin: false }, quote, ["revisor", null]), false);
  assert.equal(canAccessQuote({ id: "otro", isAdmin: true }, quote), true);
});

test("revisión: devolverla pide comentario; marcarla revisada no", () => {
  assert.equal(reviewAnswerSchema.safeParse({ reviewId: "r", decision: "REVIEWED" }).success, true);
  assert.equal(reviewAnswerSchema.safeParse({ reviewId: "r", decision: "RETURNED", response: "" }).success, false);
  assert.equal(reviewAnswerSchema.safeParse({ reviewId: "r", decision: "RETURNED", response: "Falta la instalación" }).success, true);
});

test("pedido de descuento: a una persona o a cualquier administrador", () => {
  assert.equal(discountRequestSchema.parse({ quoteId: "q", itemId: null, comment: "compra 10" }).assigneeId, null);
  assert.equal(discountRequestSchema.parse({ quoteId: "q", itemId: null, comment: "compra 10", assigneeId: "u1" }).assigneeId, "u1");
});

test("aprobar descuentos: admins siempre; vendedor solo con el permiso nuevo", () => {
  assert.equal(canApproveDiscounts({ role: "ADMIN" }, { scopes: [] }), true);
  assert.equal(canApproveDiscounts({ role: "STAFF" }, PRESET_SELLER), false);
  assert.equal(canApproveDiscounts({ role: "STAFF" }, { ...PRESET_SELLER, scopes: [...PRESET_SELLER.scopes, "quick_quotes.approve_discounts"] }), true);
  assert.equal(canApproveDiscounts({ role: "CLIENT" }, { scopes: ["quick_quotes.approve_discounts"], priceAccess: "sale" }), false);
});

// ─── Orden de las líneas ────────────────────────────────────────────────────

test("reordenar: subir, bajar, arrastrar y límites (sin tocar la lista original)", () => {
  const ids = ["a", "b", "c", "d"];
  assert.deepEqual(moveInOrder(ids, "c", 1), ["a", "c", "b", "d"]);
  assert.deepEqual(moveInOrder(ids, "a", 1), ["b", "a", "c", "d"]);
  assert.deepEqual(moveInOrder(ids, "b", 3), ["a", "c", "d", "b"]);
  assert.deepEqual(moveInOrder(ids, "d", 0), ["d", "a", "b", "c"]);
  assert.deepEqual(moveInOrder(ids, "a", -5), ["a", "b", "c", "d"]);
  assert.deepEqual(moveInOrder(ids, "a", 99), ["b", "c", "d", "a"]);
  assert.deepEqual(moveInOrder(ids, "zz", 0), ids);
  assert.deepEqual(ids, ["a", "b", "c", "d"]);
});
