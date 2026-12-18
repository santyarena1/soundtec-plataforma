"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { optimizedImage } from "@/lib/image-url";
import { cn } from "@/lib/utils";

interface PhotoLightboxProps {
  images: string[];
  title: string;
  /** Foto con la que abre. */
  start: number;
  onClose: () => void;
}

/** Deslizamiento mínimo (px) para pasar de foto con el dedo. */
const SWIPE_PX = 45;

/**
 * Foto en grande a pantalla completa: fondo oscuro, flechas, deslizar en el
 * celular, miniaturas abajo y contador «2 de 6». Cierra con la X, Esc o
 * tocando afuera de la foto. Carga la foto activa en 1080 px y precarga las
 * vecinas; las miniaturas van en 96 px.
 */
export function PhotoLightbox({ images, title, start, onClose }: PhotoLightboxProps) {
  const [index, setIndex] = React.useState(() => Math.min(Math.max(0, start), images.length - 1));
  const touch = React.useRef<{ x: number; y: number } | null>(null);
  const closeRef = React.useRef<HTMLButtonElement>(null);
  const thumbsRef = React.useRef<HTMLDivElement>(null);
  const count = images.length;
  const go = React.useCallback((step: number) => setIndex((i) => (i + step + count) % count), [count]);

  React.useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      else if (event.key === "ArrowRight" && count > 1) go(1);
      else if (event.key === "ArrowLeft" && count > 1) go(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus?.();
    };
  }, [count, go, onClose]);

  // La miniatura activa queda a la vista.
  React.useEffect(() => {
    const thumb = thumbsRef.current?.querySelector<HTMLElement>(`[data-index="${index}"]`);
    thumb?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  }, [index]);

  const big = React.useCallback((i: number) => {
    const url = images[(i + count) % count] ?? "";
    return optimizedImage(url, 1080) ?? url;
  }, [images, count]);

  // Precarga de las vecinas: pasar de foto es inmediato.
  React.useEffect(() => {
    if (count < 2) return;
    for (const step of [1, -1]) {
      const img = new Image();
      img.src = big(index + step);
    }
  }, [index, count, big]);

  if (!count) return null;

  return (
    <div
      className="fixed inset-0 z-[80] flex flex-col bg-black/95 text-white"
      role="dialog"
      aria-modal="true"
      aria-label={`Fotos de ${title}`}
      data-testid="photo-lightbox"
    >
      <div className="flex items-center justify-between gap-3 px-3 py-2.5 sm:px-5">
        <p className="min-w-0 truncate text-sm text-white/85">
          <span className="font-semibold text-white">{title}</span>
          {count > 1 ? <span className="ml-2 tabular-nums text-white/70" data-testid="photo-counter">{index + 1} de {count}</span> : null}
        </p>
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          aria-label="Cerrar"
        >
          <X className="h-6 w-6" aria-hidden />
        </button>
      </div>

      <div
        className="relative flex min-h-0 flex-1 items-center justify-center px-2 sm:px-16"
        onClick={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
        onTouchStart={(event) => {
          const t = event.touches[0];
          touch.current = t ? { x: t.clientX, y: t.clientY } : null;
        }}
        onTouchEnd={(event) => {
          const from = touch.current;
          const t = event.changedTouches[0];
          touch.current = null;
          if (!from || !t || count < 2) return;
          const dx = t.clientX - from.x;
          if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(t.clientY - from.y)) go(dx < 0 ? 1 : -1);
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          key={images[index]}
          src={big(index)}
          alt={`${title}, foto ${index + 1}`}
          className="max-h-full max-w-full select-none rounded-md bg-white object-contain p-2 sm:p-4"
          draggable={false}
        />
        {count > 1 ? (
          <>
            <button
              type="button"
              onClick={() => go(-1)}
              className="absolute left-2 top-1/2 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full bg-black/50 ring-1 ring-white/20 hover:bg-black/70 sm:left-4"
              aria-label="Foto anterior"
            >
              <ChevronLeft className="h-7 w-7" aria-hidden />
            </button>
            <button
              type="button"
              onClick={() => go(1)}
              className="absolute right-2 top-1/2 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full bg-black/50 ring-1 ring-white/20 hover:bg-black/70 sm:right-4"
              aria-label="Foto siguiente"
            >
              <ChevronRight className="h-7 w-7" aria-hidden />
            </button>
          </>
        ) : null}
      </div>

      {count > 1 ? (
        <div ref={thumbsRef} className="flex gap-2 overflow-x-auto px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 sm:justify-center">
          {images.map((url, i) => (
            <button
              key={url}
              type="button"
              data-index={i}
              onClick={() => setIndex(i)}
              className={cn(
                "h-16 w-16 shrink-0 overflow-hidden rounded-md bg-white p-1 transition-opacity",
                i === index ? "opacity-100 ring-2 ring-white ring-offset-2 ring-offset-black" : "opacity-55 hover:opacity-90"
              )}
              aria-label={`Ver foto ${i + 1} de ${count}`}
              aria-current={i === index}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={optimizedImage(url, 96) ?? url} alt="" loading="lazy" className="h-full w-full object-contain" />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

interface PhotoButtonProps {
  images: string[];
  title: string;
  className?: string;
  /** Ancho de la foto chica que se muestra en el botón. */
  width?: 256 | 384 | 640 | 828 | 1080;
  index?: number;
  eager?: boolean;
  children?: React.ReactNode;
}

/** Foto que, al tocarla, abre el visor con todas las fotos del producto. */
export function PhotoButton({ images, title, className, width = 256, index = 0, eager = false, children }: PhotoButtonProps) {
  const [open, setOpen] = React.useState(false);
  const url = images[index];
  if (!url) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn("group relative block cursor-zoom-in overflow-hidden bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent", className)}
        aria-label={`Ver fotos de ${title}${images.length > 1 ? ` (${images.length})` : ""}`}
        data-testid="photo-button"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={optimizedImage(url, width) ?? url}
          alt={title}
          loading={eager ? "eager" : "lazy"}
          decoding="async"
          className="h-full w-full object-contain transition-transform duration-200 group-hover:scale-[1.04]"
        />
        {children}
      </button>
      {open ? createPortal(<PhotoLightbox images={images} title={title} start={index} onClose={() => setOpen(false)} />, document.body) : null}
    </>
  );
}

/** Galería de la ficha: foto grande, miniaturas debajo y, al tocar la grande, el visor a pantalla completa. */
export function SheetGallery({ images, title }: { images: string[]; title: string }) {
  const [selected, setSelected] = React.useState(0);
  const [open, setOpen] = React.useState(false);
  if (!images.length) {
    return <div className="flex aspect-square items-center justify-center rounded-2xl border border-border bg-white text-sm text-muted-foreground">Producto sin fotos</div>;
  }
  const url = images[selected] ?? images[0]!;
  return (
    <div className="space-y-3">
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="group relative flex aspect-square w-full cursor-zoom-in items-center justify-center overflow-hidden rounded-2xl border border-border bg-white p-4 shadow-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        aria-label={`Ver en grande: ${title}${images.length > 1 ? `, foto ${selected + 1} de ${images.length}` : ""}`}
        data-testid="photo-button"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={optimizedImage(url, 828) ?? url} alt={title} className="h-full w-full object-contain transition-transform duration-200 group-hover:scale-[1.03]" />
        {images.length > 1 ? (
          <span className="absolute left-3 top-3 rounded-md bg-primary/85 px-2 py-0.5 text-xs font-semibold tabular-nums text-primary-foreground">{selected + 1} de {images.length}</span>
        ) : null}
        <span className="absolute bottom-3 right-3 rounded-md bg-card/90 px-2 py-1 text-xs font-medium text-foreground shadow">Tocá para ampliar</span>
      </button>
      {images.length > 1 ? (
        <div className="grid grid-cols-5 gap-2 sm:grid-cols-6">
          {images.map((img, i) => (
            <button
              key={img}
              type="button"
              onClick={() => setSelected(i)}
              className={cn("aspect-square overflow-hidden rounded-lg border-2 bg-white p-1", i === selected ? "border-primary" : "border-border opacity-75 hover:opacity-100")}
              aria-label={`Foto ${i + 1} de ${images.length}`}
              aria-current={i === selected}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={optimizedImage(img, 256) ?? img} alt="" loading="lazy" className="h-full w-full object-contain" />
            </button>
          ))}
        </div>
      ) : null}
      {open ? createPortal(<PhotoLightbox images={images} title={title} start={selected} onClose={() => setOpen(false)} />, document.body) : null}
    </div>
  );
}
