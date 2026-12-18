import { test } from "node:test";
import assert from "node:assert/strict";
import { PRESET_SALES_MANAGER, PRESET_SELLER, SYSTEM_ROLES, parsePermissions, resolveEffectivePermissions } from "@/lib/permissions";
import { seesOwner, supervisedRoleIds, supervisedUserIdsFrom, visibleOwnerIds } from "@/lib/supervision";
import { canAccessQuote, canApproveDiscounts, canDecideDiscountRequest, canManageQuote } from "@/lib/cotizador/core";

const ROLE_VENDEDOR = "rol-vendedor";
const ROLE_JEFE = "rol-jefe";

const users = [
  { id: "victor", role: "STAFF", customRoleId: ROLE_JEFE },
  { id: "otro-jefe", role: "STAFF", customRoleId: ROLE_JEFE },
  { id: "vendedor-1", role: "STAFF", customRoleId: ROLE_VENDEDOR },
  { id: "vendedor-2", role: "STAFF", customRoleId: ROLE_VENDEDOR },
  // Un admin con el rol «Vendedor» asignado igual queda fuera: nunca se ve para arriba.
  { id: "admin", role: "ADMIN", customRoleId: ROLE_VENDEDOR },
  { id: "super", role: "SUPER_ADMIN", customRoleId: null },
];

const jefePerms = parsePermissions({ ...PRESET_SALES_MANAGER, supervises: [ROLE_VENDEDOR] });
const vendedorPerms = parsePermissions(PRESET_SELLER);
const victor = { id: "victor", role: "STAFF" };
const vendedor = { id: "vendedor-1", role: "STAFF" };
const victorSees = supervisedUserIdsFrom(victor, supervisedRoleIds(victor, jefePerms), users);
const vendedorSees = supervisedUserIdsFrom(vendedor, supervisedRoleIds(vendedor, vendedorPerms), users);

test("«Supervisa a» se guarda en el rol y se lee sin repetidos", () => {
  assert.deepEqual(parsePermissions({ scopes: [], supervises: ["a", "a", 3, "", "b"] }).supervises, ["a", "b"]);
  assert.equal(parsePermissions({ scopes: [] }).supervises, undefined);
  const staff = resolveEffectivePermissions({ baseRole: "STAFF", customPermissions: jefePerms });
  assert.deepEqual(staff.supervises, [ROLE_VENDEDOR]);
});

test("jefe ve a los vendedores", () => {
  assert.deepEqual(victorSees.sort(), ["vendedor-1", "vendedor-2"]);
  assert.equal(seesOwner("victor", victorSees, "vendedor-1"), true);
  assert.equal(canAccessQuote({ id: "victor", isAdmin: false, supervisedIds: victorSees }, { ownerId: "vendedor-2" }), true);
  // La que armó un vendedor y le pasó a otro también.
  assert.equal(canAccessQuote({ id: "victor", isAdmin: false, supervisedIds: victorSees }, { ownerId: "admin", createdById: "vendedor-1" }), true);
  assert.equal(canManageQuote({ id: "victor", isAdmin: false, supervisedIds: victorSees }, { ownerId: "vendedor-1" }), true);
  assert.deepEqual(visibleOwnerIds("victor", victorSees).sort(), ["vendedor-1", "vendedor-2", "victor"]);
});

test("jefe no ve lo de admins ni lo de otro jefe", () => {
  assert.equal(victorSees.includes("admin"), false);
  assert.equal(victorSees.includes("super"), false);
  assert.equal(victorSees.includes("otro-jefe"), false);
  const viewer = { id: "victor", isAdmin: false, supervisedIds: victorSees };
  assert.equal(canAccessQuote(viewer, { ownerId: "admin" }), false);
  assert.equal(canAccessQuote(viewer, { ownerId: "otro-jefe" }), false);
  assert.equal(canManageQuote(viewer, { ownerId: "otro-jefe" }), false);
  assert.equal(seesOwner("victor", victorSees, "super"), false);
  // Gestiona la que el vendedor le pasó a un admin solo para verla, no para cambiarla.
  assert.equal(canManageQuote(viewer, { ownerId: "admin" }), false);
});

test("vendedor no ve al jefe", () => {
  assert.deepEqual(vendedorSees, []);
  assert.equal(canAccessQuote({ id: "vendedor-1", isAdmin: false, supervisedIds: vendedorSees }, { ownerId: "victor" }), false);
  assert.equal(seesOwner("vendedor-1", vendedorSees, "victor"), false);
});

test("un admin no necesita lista: ya ve todo", () => {
  const admin = { id: "admin", role: "ADMIN" };
  assert.deepEqual(supervisedRoleIds(admin, jefePerms), []);
  assert.deepEqual(supervisedUserIdsFrom(admin, [ROLE_VENDEDOR], users), []);
});

test("jefe aprueba el descuento de un vendedor", () => {
  assert.equal(canApproveDiscounts({ role: "STAFF" }, jefePerms), true);
  const viewer = { id: "victor", isAdmin: false, supervisedIds: victorSees, approver: true };
  assert.equal(canDecideDiscountRequest(viewer, { assigneeId: null, requestedById: "vendedor-1" }), true);
  assert.equal(canDecideDiscountRequest(viewer, { assigneeId: "victor", requestedById: "vendedor-2" }), true);
  // Pedido a otra persona puntual, o de alguien que no supervisa: no.
  assert.equal(canDecideDiscountRequest(viewer, { assigneeId: "admin", requestedById: "vendedor-1" }), false);
  assert.equal(canDecideDiscountRequest(viewer, { assigneeId: null, requestedById: "otro-jefe" }), false);
  // Sin el permiso de aprobar, supervisar no alcanza.
  assert.equal(canDecideDiscountRequest({ ...viewer, approver: false }, { assigneeId: null, requestedById: "vendedor-1" }), false);
  // El vendedor no resuelve los del jefe.
  assert.equal(canDecideDiscountRequest({ id: "vendedor-1", isAdmin: false, supervisedIds: [], approver: canApproveDiscounts({ role: "STAFF" }, vendedorPerms) }, { assigneeId: null, requestedById: "victor" }), false);
});

test("el rol «Jefe de ventas» del sistema: lo del vendedor + aprobar descuentos, y supervisa a «Vendedor»", () => {
  const jefe = SYSTEM_ROLES.find((r) => r.key === "jefe_ventas");
  assert.ok(jefe);
  assert.equal(jefe.name, "Jefe de ventas");
  assert.deepEqual(jefe.supervisesKeys, ["vendedor"]);
  for (const scope of PRESET_SELLER.scopes) assert.ok(jefe.permissions.scopes.includes(scope), scope);
  assert.ok(jefe.permissions.scopes.includes("quick_quotes.approve_discounts"));
  assert.equal(jefe.permissions.priceAccess, PRESET_SELLER.priceAccess);
  assert.equal(jefe.permissions.scopes.includes("quotes.view_all"), false);
  assert.equal(jefe.permissions.scopes.includes("clients.view_all"), false);
});
