"use client";

import { useSyncExternalStore } from "react";
import { ownerStorageKey, sameOwner, type BrowserOwner } from "@/lib/browser-owner";
import {
  COMPARE_LEGACY_STORAGE_KEY,
  COMPARE_STORAGE_BASE,
  mergeSelections,
  parseStoredSelection,
  removeFromSelection,
  serializeSelection,
  toggleInSelection,
  type CompareItem,
  type ToggleResult,
} from "@/lib/compare/selection";
import { getBrowserOwner, subscribeBrowserOwner } from "@/components/session/browser-owner";

/**
 * Selección para comparar, compartida por todas las tarjetas, la barra
 * flotante y la página de comparación. Vive en localStorage con la clave del
 * usuario de la sesión (o la de visitante): sobrevive a búsquedas, cambios de
 * marca o rubro, recargas y se ve igual en otra pestaña, pero otro usuario en
 * el mismo navegador no la ve. Con «Ver como» arranca vacía y queda solo en
 * memoria. Si el navegador no deja guardar funciona igual mientras la página
 * siga abierta.
 */

type Listener = () => void;
type Op = (items: CompareItem[]) => CompareItem[];

let owner: BrowserOwner | null = null;
let items: CompareItem[] = [];
/** Lo que se tocó antes de saber de quién es la sesión: se aplica sobre lo guardado de ese usuario. */
let pending: Op[] = [];
let listening = false;
const listeners = new Set<Listener>();
const EMPTY: CompareItem[] = [];

function storageKey(): string | null {
  return ownerStorageKey(COMPARE_STORAGE_BASE, owner);
}

function readStorage(): CompareItem[] {
  const key = storageKey();
  if (!key) return [];
  try {
    return parseStoredSelection(window.localStorage.getItem(key));
  } catch {
    return [];
  }
}

function writeStorage(next: CompareItem[]) {
  const key = storageKey();
  if (!key) return;
  try {
    if (next.length) window.localStorage.setItem(key, serializeSelection(next));
    else window.localStorage.removeItem(key);
  } catch {
    // Sin almacenamiento: la selección queda solo en esta página.
  }
}

function emit() {
  for (const l of listeners) l();
}

function onStorage(event: StorageEvent) {
  const key = storageKey();
  if (!key || event.key !== key) return;
  items = parseStoredSelection(event.newValue);
  emit();
}

/** Cambió el dueño (entró, salió o cambió de usuario): se carga lo suyo y nada del anterior. */
function adoptOwner(next: BrowserOwner | null) {
  if (!next || sameOwner(owner, next)) return;
  const first = owner === null;
  owner = next;
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(COMPARE_LEGACY_STORAGE_KEY);
  } catch {
    // sin almacenamiento
  }
  if (!listening) {
    listening = true;
    window.addEventListener("storage", onStorage);
  }
  let loaded = readStorage();
  if (first && pending.length) {
    for (const op of pending) loaded = op(loaded);
    writeStorage(loaded);
  }
  pending = [];
  items = loaded;
  emit();
}

function ensureOwner() {
  adoptOwner(getBrowserOwner());
}

let ownerSubscribed = false;
function watchOwner() {
  if (ownerSubscribed || typeof window === "undefined") return;
  ownerSubscribed = true;
  subscribeBrowserOwner(ensureOwner);
}

function apply(op: Op) {
  ensureOwner();
  items = op(items);
  if (owner) writeStorage(items);
  else pending.push(op);
  emit();
}

function subscribe(listener: Listener) {
  watchOwner();
  ensureOwner();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const compareStore = {
  toggle(item: CompareItem): ToggleResult {
    ensureOwner();
    const result = toggleInSelection(items, item);
    // Se guarda la intención (sumar o sacar), no el «cambiar»: si se tocó antes de
    // cargar lo guardado, no da vuelta algo que el usuario ya tenía elegido.
    if (result.status === "added") apply((list) => mergeSelections(list, [item]));
    else if (result.status === "removed") apply((list) => removeFromSelection(list, item.id));
    return result;
  },
  remove(id: string) {
    apply((list) => removeFromSelection(list, id));
  },
  clear() {
    apply(() => []);
  },
  /** La página de comparación fija la selección a lo que se está comparando. */
  replace(next: CompareItem[]) {
    const fixed = mergeSelections(next, []);
    apply(() => fixed);
  },
  get(): CompareItem[] {
    ensureOwner();
    return items;
  },
};

/** Si la sesión ya es de otro usuario y todavía no se cargó lo suyo, no se muestra nada del anterior. */
function snapshot(): CompareItem[] {
  return sameOwner(owner, getBrowserOwner()) || owner === null ? items : EMPTY;
}

/** Lista actual (vacía en el servidor, en el primer render y hasta saber de quién es la sesión). */
export function useCompareSelection(): CompareItem[] {
  return useSyncExternalStore(subscribe, snapshot, () => EMPTY);
}
