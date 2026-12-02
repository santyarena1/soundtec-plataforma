"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import {
  SAMSUNG_NOTICE_STORAGE_KEY,
  WHITE_PIXEL_SVG,
  bottomOffsetFrom,
  isDarkenedPixel,
  isSamsungInternet,
  shouldShowSamsungNotice,
} from "@/lib/samsung-dark/notice";

/** Barras fijas abajo que la franja no debe tapar (portal en celular, «¿Querés ver precios?» del catálogo). */
const BOTTOM_BARS_SELECTOR = 'nav[aria-label="Navegación del portal"], [data-fixed-bottom]';

/** Solo en desarrollo: ?aviso-samsung=1 simula Samsung oscurecido para ver la franja. */
function devForced(): boolean {
  if (process.env.NODE_ENV === "production") return false;
  try {
    return new URLSearchParams(window.location.search).get("aviso-samsung") === "1";
  } catch {
    return false;
  }
}

/** Dibuja un píxel blanco en un canvas: si no sale blanco, el navegador está oscureciendo la página. */
function probeDarkened(): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const img = new Image();
      img.onload = () => {
        try {
          const canvas = document.createElement("canvas");
          canvas.width = 1;
          canvas.height = 1;
          const ctx = canvas.getContext("2d");
          if (!ctx) return resolve(false);
          ctx.drawImage(img, 0, 0);
          resolve(isDarkenedPixel(ctx.getImageData(0, 0, 1, 1).data));
        } catch {
          resolve(false);
        }
      };
      img.onerror = () => resolve(false);
      img.src = WHITE_PIXEL_SVG;
    } catch {
      resolve(false);
    }
  });
}

function readDismissed(): string | null {
  try {
    return window.localStorage.getItem(SAMSUNG_NOTICE_STORAGE_KEY);
  } catch {
    return null;
  }
}

function saveDismissed(): void {
  try {
    window.localStorage.setItem(SAMSUNG_NOTICE_STORAGE_KEY, new Date().toISOString());
  } catch {
    // Sin almacenamiento (modo privado): se cierra igual, vuelve a salir en la próxima visita.
  }
}

function measureBottom(): number {
  const bars: Array<{ top: number; bottom: number }> = [];
  document.querySelectorAll<HTMLElement>(BOTTOM_BARS_SELECTOR).forEach((el) => {
    const rect = el.getBoundingClientRect();
    if (rect.height > 0 && window.getComputedStyle(el).display !== "none") bars.push({ top: rect.top, bottom: rect.bottom });
  });
  return bottomOffsetFrom(window.innerHeight, bars);
}

export function SamsungDarkNotice() {
  const pathname = usePathname();
  const [visible, setVisible] = useState(false);
  const [open, setOpen] = useState(false);
  const [bottom, setBottom] = useState(8);

  useEffect(() => {
    let cancelled = false;
    const forced = devForced();
    if (!forced && !isSamsungInternet(navigator.userAgent)) return;
    (forced ? Promise.resolve(true) : probeDarkened()).then((darkened) => {
      if (cancelled) return;
      const show = shouldShowSamsungNotice({
        userAgent: forced ? "SamsungBrowser" : navigator.userAgent,
        darkened,
        dismissedAtRaw: forced ? null : readDismissed(),
        now: Date.now(),
      });
      setVisible(show);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const reposition = useCallback(() => setBottom(measureBottom()), []);

  useEffect(() => {
    if (!visible) return;
    reposition();
    // Las barras del portal/catálogo se montan con la página: se mide de nuevo al rato.
    const t = window.setTimeout(reposition, 300);
    window.addEventListener("resize", reposition);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("resize", reposition);
    };
  }, [visible, pathname, reposition]);

  if (!visible) return null;

  const close = () => {
    saveDismissed();
    setVisible(false);
  };

  return (
    <div
      role="region"
      aria-label="Aviso sobre el modo oscuro de Samsung Internet"
      className="fixed inset-x-3 z-40 mx-auto max-w-xl rounded-xl border border-border bg-card px-4 py-3 text-sm text-foreground shadow-lg"
      style={{ bottom: `calc(${bottom}px + env(safe-area-inset-bottom, 0px))` }}
    >
      <p className="leading-snug">
        Estás viendo el portal con el modo oscuro de Samsung Internet, que cambia nuestros colores.
      </p>
      {open ? (
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-[13px] leading-snug text-muted-foreground">
          <li>Tocá el menú del navegador (☰, abajo a la derecha).</li>
          <li>Tocá «Modo claro» para apagar el modo oscuro. La página vuelve a verse con sus colores.</li>
          <li>Si no está en el menú, buscalo en Configuración del navegador, en la parte de modo oscuro o tema.</li>
        </ol>
      ) : null}
      <div className="mt-2 flex items-center justify-end gap-4">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="text-[13px] font-medium text-primary underline underline-offset-2"
        >
          {open ? "Ocultar pasos" : "¿Cómo lo saco?"}
        </button>
        <button
          type="button"
          onClick={close}
          className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-[13px] font-semibold text-primary-foreground"
        >
          Entendido
        </button>
      </div>
    </div>
  );
}
