"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Coffee, X } from "lucide-react";
import type { CafePhoto } from "../../lib/cafes";

function Credit({ p }: { p: CafePhoto }) {
  if (p.source !== "google") return null;
  const a = p.attributions[0];
  return (
    <span className="pointer-events-auto absolute bottom-2 left-2 max-w-[80%] truncate rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-white/75">
      {a ? (
        a.uri ? (
          <a href={a.uri} target="_blank" rel="noopener nofollow ugc" className="hover:underline" onClick={(e) => e.stopPropagation()}>
            {a.name}
          </a>
        ) : (
          a.name
        )
      ) : null}
      {a ? " · " : ""}Google
    </span>
  );
}

/** Fotos de la ficha con visor. Las de Google llevan su crédito, como piden sus términos. */
export default function CafeGallery({ photos, name }: { photos: CafePhoto[]; name: string }) {
  const [open, setOpen] = useState<number | null>(null);
  const close = useCallback(() => setOpen(null), []);
  const move = useCallback((d: number) => setOpen((i) => (i == null ? i : (i + d + photos.length) % photos.length)), [photos.length]);

  useEffect(() => {
    if (open == null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      if (e.key === "ArrowRight") move(1);
      if (e.key === "ArrowLeft") move(-1);
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open, close, move]);

  if (!photos.length) {
    return (
      <div className="flex aspect-[16/7] items-center justify-center rounded-3xl border border-white/[0.08] bg-gradient-to-br from-amber-900/30 via-[#2a1a12] to-transparent">
        <Coffee className="h-14 w-14 text-amber-200/15" />
      </div>
    );
  }

  const tile = (p: CafePhoto, i: number, className: string) => (
    <div key={p.url + i} className={`group relative overflow-hidden bg-[#120d0a] ${className}`}>
      <button type="button" onClick={() => setOpen(i)} className="block h-full w-full" aria-label={`Ver foto ${i + 1}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={p.thumb} alt={`${name}, foto ${i + 1}`} loading={i === 0 ? "eager" : "lazy"} className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.03]" />
      </button>
      <Credit p={p} />
    </div>
  );

  return (
    <>
      <div className="relative -mx-4 sm:hidden">
        <div className="flex snap-x snap-mandatory overflow-x-auto scrollbar-none">
          {photos.map((p, i) => tile(p, i, "aspect-[4/3] w-full shrink-0 snap-center"))}
        </div>
        <span className="pointer-events-none absolute right-3 top-3 rounded-full bg-black/60 px-2.5 py-1 text-xs text-white/85 backdrop-blur">{photos.length} fotos</span>
      </div>
      <div className="hidden h-[380px] grid-cols-4 grid-rows-2 gap-2 overflow-hidden rounded-3xl sm:grid">
        {photos.slice(0, 5).map((p, i) => {
          const n = Math.min(photos.length, 5);
          // Sin huecos: la grande a la izquierda y el resto reparte las 4 celdas de la derecha.
          const cls =
            i === 0 ? (n === 1 ? "col-span-4 row-span-2" : "col-span-2 row-span-2")
            : n === 2 ? "col-span-2 row-span-2"
            : n === 3 ? "col-span-2"
            : n === 4 && i === 3 ? "col-span-2"
            : "";
          return tile(p, i, cls);
        })}
      </div>

      {open != null && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/95" role="dialog" aria-modal="true" aria-label="Fotos">
          <button type="button" onClick={close} className="absolute right-4 top-4 flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20" aria-label="Cerrar">
            <X className="h-5 w-5" />
          </button>
          {photos.length > 1 && (
            <>
              <button type="button" onClick={() => move(-1)} className="absolute left-3 flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20" aria-label="Anterior">
                <ChevronLeft className="h-6 w-6" />
              </button>
              <button type="button" onClick={() => move(1)} className="absolute right-3 flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20" aria-label="Siguiente">
                <ChevronRight className="h-6 w-6" />
              </button>
            </>
          )}
          <div className="relative">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photos[open].url} alt={`${name}, foto ${open + 1}`} className="max-h-[85vh] max-w-[92vw] object-contain" />
            <Credit p={photos[open]} />
          </div>
          <span className="absolute bottom-5 text-sm text-white/60">{open + 1} / {photos.length}</span>
        </div>
      )}
    </>
  );
}
