"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import type { QuoterSnapshot } from "@/server/cotizador/quotes";
import type { ChooseClientInput } from "@/lib/cotizador/schemas";
import {
  addToQuote,
  quoterSnapshot,
  changeQuantity,
  chooseClient,
  continueSentQuote,
  removeLine,
  setPanelCollapsed,
  startNewQuote,
  startNewQuoteSameClient,
  turnQuoterOff,
  turnQuoterOn,
} from "@/server/actions/cotizador";
import { showToast } from "@/components/portal/portal-toaster";

type ActionResult = { ok: true; snapshot: QuoterSnapshot } | { ok: false; error: string };

interface QuoterValue {
  snapshot: QuoterSnapshot;
  busy: boolean;
  pickerOpen: boolean;
  openPicker: () => void;
  closePicker: () => void;
  turnOn: () => Promise<void>;
  turnOff: () => Promise<void>;
  setCollapsed: (collapsed: boolean) => void;
  add: (productId: string) => Promise<boolean>;
  setQuantity: (itemId: string, quantity: number) => Promise<void>;
  remove: (itemId: string) => Promise<void>;
  choose: (choice: ChooseClientInput) => Promise<boolean>;
  newQuote: () => Promise<void>;
  /** Después de mandar una: nueva para el mismo cliente. */
  newQuoteSameClient: () => Promise<void>;
  /** Después de mandar una: seguir con esa misma. */
  continueSent: (quoteId: string) => Promise<void>;
  /** Para cuando otra acción (alta rápida, «Cotizar» de la ficha) ya trae el estado nuevo. */
  replace: (snapshot: QuoterSnapshot, options?: { refresh?: boolean }) => void;
  quantityOf: (productId: string) => number;
}

const QuoterCtx = React.createContext<QuoterValue | null>(null);

/** null fuera del portal o si el usuario no usa el Cotizador. */
export function useQuoter(): QuoterValue | null {
  return React.useContext(QuoterCtx);
}

/** ¿Está prendido? (la barra de Comparar se muda a la izquierda). */
export function useQuoterOn(): boolean {
  return React.useContext(QuoterCtx)?.snapshot.on ?? false;
}

function clientKey(s: QuoterSnapshot): string {
  return `${s.on}:${s.quote?.id ?? s.sent?.id ?? ""}:${(s.quote?.client ?? s.sent?.client)?.portalClientId ?? ""}`;
}

export function QuoterProvider({ initial, children }: { initial: QuoterSnapshot; children: React.ReactNode }) {
  const router = useRouter();
  const [snapshot, setSnapshot] = React.useState(initial);
  const [busy, setBusy] = React.useState(false);
  const [pickerOpen, setPickerOpen] = React.useState(false);
  const lastKey = React.useRef(clientKey(initial));

  // router.refresh() trae un estado nuevo del servidor; si mientras tanto llegó uno más nuevo (otra acción), gana ese.
  React.useEffect(() => {
    setSnapshot((current) => (initial.version >= current.version ? initial : current));
    lastKey.current = clientKey(initial);
  }, [initial]);

  // El encabezado no se vuelve a armar al navegar: al cambiar de pantalla se pide el estado
  // (la cotización pudo cambiar en «Cotización completa» o en «Mis cotizaciones»).
  const pathname = usePathname();
  const firstPath = React.useRef(true);
  React.useEffect(() => {
    if (firstPath.current) {
      firstPath.current = false;
      return;
    }
    let cancelled = false;
    void quoterSnapshot()
      .then((res) => {
        if (cancelled || !res.ok) return;
        setSnapshot((current) => (res.snapshot.version >= current.version ? res.snapshot : current));
        lastKey.current = clientKey(res.snapshot);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [pathname]);

  /** Aplica el estado nuevo; si cambió el cliente (o se prendió/apagó), los precios del catálogo se recalculan. */
  const replace = React.useCallback(
    (next: QuoterSnapshot, options?: { refresh?: boolean }) => {
      setSnapshot((current) => (next.version >= current.version ? next : current));
      const key = clientKey(next);
      if (options?.refresh || key !== lastKey.current) {
        lastKey.current = key;
        router.refresh();
      }
    },
    [router]
  );

  const apply = React.useCallback(
    async (fn: () => Promise<ActionResult>): Promise<boolean> => {
      setBusy(true);
      try {
        const res = await fn();
        if (!res.ok) {
          showToast({ type: "error", title: res.error });
          return false;
        }
        replace(res.snapshot);
        return true;
      } catch {
        showToast({ type: "error", title: "No se pudo guardar. Revisá la conexión y probá de nuevo." });
        return false;
      } finally {
        setBusy(false);
      }
    },
    [replace]
  );

  const value = React.useMemo<QuoterValue>(
    () => ({
      snapshot,
      busy,
      pickerOpen,
      openPicker: () => setPickerOpen(true),
      closePicker: () => setPickerOpen(false),
      turnOn: async () => {
        const ok = await apply(() => turnQuoterOn());
        if (ok) setPickerOpen(true);
      },
      turnOff: async () => {
        await apply(() => turnQuoterOff());
      },
      setCollapsed: (collapsed) => {
        setSnapshot((s) => ({ ...s, collapsed }));
        void setPanelCollapsed(collapsed).catch(() => undefined);
      },
      add: async (productId) => {
        setBusy(true);
        try {
          const res = await addToQuote(productId);
          if (!res.ok) {
            showToast({ type: "error", title: res.error });
            return false;
          }
          replace(res.snapshot);
          showToast({ type: "success", title: "Agregado a la cotización", description: res.quantity > 1 ? `${res.name} · ahora hay ${res.quantity}.` : res.name });
          return true;
        } catch {
          showToast({ type: "error", title: "No se pudo agregar. Revisá la conexión y probá de nuevo." });
          return false;
        } finally {
          setBusy(false);
        }
      },
      setQuantity: async (itemId, quantity) => {
        // Se ve al instante; el servidor confirma el precio y el total.
        setSnapshot((s) => (s.quote ? { ...s, quote: { ...s.quote, lines: s.quote.lines.map((l) => (l.id === itemId ? { ...l, quantity, subtotalUsd: Math.round(l.unitFinalUsd * quantity * 100) / 100 } : l)) } } : s));
        await apply(() => changeQuantity(itemId, quantity));
      },
      remove: async (itemId) => {
        await apply(() => removeLine(itemId));
      },
      choose: async (choice) => {
        const ok = await apply(() => chooseClient(choice));
        if (ok) setPickerOpen(false);
        return ok;
      },
      newQuote: async () => {
        const ok = await apply(() => startNewQuote());
        if (ok) setPickerOpen(true);
      },
      newQuoteSameClient: async () => {
        await apply(() => startNewQuoteSameClient());
      },
      continueSent: async (quoteId) => {
        const ok = await apply(() => continueSentQuote(quoteId));
        if (ok) showToast({ type: "success", title: "Seguís con la cotización", description: "Ya se mandó: si la cambiás, acordate de volver a enviarla." });
      },
      replace,
      quantityOf: (productId) => snapshot.quote?.lines.filter((l) => l.productId === productId).reduce((acc, l) => acc + l.quantity, 0) ?? 0,
    }),
    [snapshot, busy, pickerOpen, apply, replace]
  );

  return <QuoterCtx.Provider value={value}>{children}</QuoterCtx.Provider>;
}
