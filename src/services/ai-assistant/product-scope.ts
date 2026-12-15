/**
 * Productos que el asistente puede usar en esta consulta. Para un usuario del
 * portal con marcas o rubros restringidos («Qué puede ver y usar», ver
 * lib/portal-access) la ruta del chat fija el alcance y toda búsqueda de
 * candidatos lo respeta: lo que la cuenta no ve, el asistente no lo conoce.
 *
 * Vive en un AsyncLocalStorage para no pasar el filtro por cada función de la
 * búsqueda. Sin alcance fijado (Expo, visitantes, equipo) no cambia nada.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import type { Prisma } from "@prisma/client";

const storage = new AsyncLocalStorage<Prisma.ProductWhereInput>();

/** Corre `fn` con el alcance dado (vacío = sin restricción). */
export function withProductScope<T>(scope: Prisma.ProductWhereInput, fn: () => Promise<T>): Promise<T> {
  if (Object.keys(scope).length === 0) return fn();
  return storage.run(scope, fn);
}

/** Suma el alcance vigente a una condición de productos. */
export function scoped(where: Prisma.ProductWhereInput): Prisma.ProductWhereInput {
  const scope = storage.getStore();
  if (!scope) return where;
  return { AND: [where, scope] };
}
