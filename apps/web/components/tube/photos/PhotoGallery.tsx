"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Loader2, X } from "lucide-react";
import { getApiBase } from "../../../lib/api";
import type { AlbumPhoto, PhotoDetail } from "../../../lib/tube";

/**
 * Grilla de fotos + visor a pantalla completa. La foto grande se pide a la
 * API recién al abrirla (y se precargan la anterior y la siguiente).
 * Teléfono: deslizar para cambiar, tocar fuera / X para cerrar.
 * Escritorio: flechas del teclado y Esc.
 */
const fullCache = new Map<string, Promise<string | null>>();

function loadFull(id: string): Promise<string | null> {
  let p = fullCache.get(id);
  if (!p) {
    p = fetch(`${getApiBase()}/tube/photos/${encodeURIComponent(id)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { photo: PhotoDetail } | null) => d?.photo.imageUrl || null)
      .catch(() => null);
    fullCache.set(id, p);
  }
  return p;
}

function preload(photo: AlbumPhoto | undefined) {
  if (!photo) return;
  if (photo.fullUrl) {
    const img = new Image();
    img.src = photo.fullUrl;
    return;
  }
  const id = photo.id;
  void loadFull(id).then((url) => {
    if (url) {
      const img = new Image();
      img.src = url;
    }
  });
}

export default function PhotoGallery({ photos, title }: { photos: AlbumPhoto[]; title: string }) {
  const [open, setOpen] = useState<number | null>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const touch = useRef<{ x: number; y: number } | null>(null);

  const go = useCallback(
    (delta: number) => setOpen((i) => (i == null ? i : (i + delta + photos.length) % photos.length)),
    [photos.length],
  );

  useEffect(() => {
    if (open == null) return;
    const photo = photos[open];
    let alive = true;
    setLoading(true);
    setSrc(photo.thumbUrl);
    // Eporner entrega la foto completa directo; Pornhub hay que pedirla.
    (photo.fullUrl ? Promise.resolve(photo.fullUrl) : loadFull(photo.id)).then((url) => {
      if (!alive) return;
      if (url) setSrc(url);
      setLoading(false);
    });
    preload(photos[(open + 1) % photos.length]);
    preload(photos[(open - 1 + photos.length) % photos.length]);
    return () => {
      alive = false;
    };
  }, [open, photos]);

  useEffect(() => {
    if (open == null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(null);
      if (e.key === "ArrowRight") go(1);
      if (e.key === "ArrowLeft") go(-1);
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, go]);

  return (
    <>
      <div className="grid grid-cols-3 gap-1 sm:grid-cols-4 sm:gap-2 lg:grid-cols-5 xl:grid-cols-6">
        {photos.map((p, i) => (
          <button
            key={p.id}
            type="button"
            onClick={() => setOpen(i)}
            data-pop
            className="group relative aspect-[4/5] overflow-hidden rounded-md bg-white/[0.04] sm:rounded-lg"
            aria-label={`Ver foto ${i + 1} de ${photos.length}`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={p.thumbUrl}
              alt={`${title} – foto ${i + 1}`}
              width={200}
              height={250}
              loading={i < 9 ? "eager" : "lazy"}
              decoding="async"
              className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.04]"
            />
          </button>
        ))}
      </div>

      {open != null && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${title} – foto ${open + 1} de ${photos.length}`}
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black"
          onClick={(e) => e.target === e.currentTarget && setOpen(null)}
          onTouchStart={(e) => (touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY })}
          onTouchEnd={(e) => {
            const t = touch.current;
            touch.current = null;
            if (!t) return;
            const dx = e.changedTouches[0].clientX - t.x;
            const dy = e.changedTouches[0].clientY - t.y;
            if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) go(dx < 0 ? 1 : -1);
            else if (dy > 90) setOpen(null);
          }}
        >
          {src && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={src}
              alt={`${title} – foto ${open + 1}`}
              className="max-h-[100dvh] max-w-full select-none object-contain sm:max-h-[92vh] sm:rounded-lg"
              draggable={false}
            />
          )}
          {loading && <Loader2 className="pointer-events-none absolute h-8 w-8 animate-spin text-white/60" />}

          <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between bg-gradient-to-b from-black/70 to-transparent p-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
            <span className="text-sm font-medium tabular-nums text-white/85">
              {open + 1} / {photos.length}
            </span>
            <button type="button" onClick={() => setOpen(null)} aria-label="Cerrar" className="pointer-events-auto rounded-full bg-white/10 p-2 text-white hover:bg-white/20">
              <X className="h-5 w-5" />
            </button>
          </div>
          <button type="button" onClick={() => go(-1)} aria-label="Foto anterior" className="absolute left-2 top-1/2 hidden -translate-y-1/2 rounded-full bg-white/10 p-3 text-white hover:bg-white/20 sm:block">
            <ChevronLeft className="h-6 w-6" />
          </button>
          <button type="button" onClick={() => go(1)} aria-label="Foto siguiente" className="absolute right-2 top-1/2 hidden -translate-y-1/2 rounded-full bg-white/10 p-3 text-white hover:bg-white/20 sm:block">
            <ChevronRight className="h-6 w-6" />
          </button>
        </div>
      )}
    </>
  );
}
