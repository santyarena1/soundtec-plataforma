/**
 * Dueño de lo que se guarda en el navegador (selección para comparar, último
 * catálogo visto, videos vistos, novedades vistas). En una misma PC entran
 * varios usuarios: cada uno guarda con su propia clave y nadie ve lo del otro.
 *
 * - Con sesión: `u:<id del usuario>`.
 * - Sin sesión: `visitante` (aparte de cualquier usuario).
 * - Con «Ver como»: la vista es de solo lectura y no tenemos lo que el cliente
 *   guardó en SU navegador, así que arranca vacía y no se guarda nada
 *   (`persist: false`): ni se mezcla con lo del admin ni le deja nada al cliente.
 *
 * Lo guardado antes con claves sin dueño se descarta: no se sabe de quién era.
 * Sin React ni almacenamiento: funciones puras para poder probarlas.
 */

export const VISITOR_OWNER_ID = "visitante";

export interface BrowserOwner {
  id: string;
  /** false: solo en memoria mientras la página esté abierta («Ver como»). */
  persist: boolean;
}

const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

export function resolveBrowserOwner(input: {
  userId: string | null | undefined;
  /** Vista «Ver como» activa: admin real y usuario visto. */
  viewing?: { actorId: string; targetId: string } | null;
}): BrowserOwner {
  if (input.viewing) {
    const { actorId, targetId } = input.viewing;
    if (SAFE_ID.test(actorId) && SAFE_ID.test(targetId)) return { id: `vercomo:${actorId}:${targetId}`, persist: false };
    return { id: "vercomo", persist: false };
  }
  const userId = input.userId ?? "";
  if (SAFE_ID.test(userId)) return { id: `u:${userId}`, persist: true };
  return { id: VISITOR_OWNER_ID, persist: true };
}

/** Clave de almacenamiento de ese dueño, o null si no se guarda (sin dueño todavía o «Ver como»). */
export function ownerStorageKey(base: string, owner: BrowserOwner | null | undefined): string | null {
  if (!owner || !owner.persist) return null;
  return `${base}:${owner.id}`;
}

export function sameOwner(a: BrowserOwner | null | undefined, b: BrowserOwner | null | undefined): boolean {
  return (a?.id ?? null) === (b?.id ?? null) && (a?.persist ?? null) === (b?.persist ?? null);
}
