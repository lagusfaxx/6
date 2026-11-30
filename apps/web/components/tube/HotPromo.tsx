"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ChevronRight, Flame, Images, Play } from "lucide-react";
import { apiFetch } from "../../lib/api";
import useMe from "../../hooks/useMe";
import { useDiscreet } from "../DiscreetProvider";
import { NO_ADS_PROFILE_TYPES } from "../ads/AdSlot";
import { albumHref, formatDuration, videoHref, type AlbumItem, type TubeItem } from "../../lib/tube";

/**
 * Promoción de UZEED Hot para las páginas con más tráfico (inicio y
 * listados de escorts).
 *
 * Pensado para no tocar el SEO de la página que lo aloja:
 * - Sólo en el navegador: no está en el HTML del servidor, así que títulos,
 *   H1 y texto de la página quedan iguales para Google.
 * - Se carga recién cuando el bloque queda a ~600 px de la pantalla (no
 *   compite con la carga inicial) y se inserta fuera de la vista, así que el
 *   salto de contenido no cuenta para el CLS.
 * - No aparece en modo discreto ni para profesionales/locales/tiendas con
 *   sesión.
 */

let cache: Promise<TubeItem[]> | null = null;
function loadVideos(): Promise<TubeItem[]> {
  if (!cache) {
    cache = apiFetch<{ videos: TubeItem[] }>("/tube/videos?sort=populares")
      .then((r) => (r?.videos ?? []).filter((v) => v.thumbnailUrl).slice(0, 10))
      .catch(() => {
        cache = null;
        return [];
      });
  }
  return cache;
}

let albumCache: Promise<AlbumItem[]> | null = null;
function loadAlbums(): Promise<AlbumItem[]> {
  if (!albumCache) {
    albumCache = apiFetch<{ albums: AlbumItem[] }>("/tube/albums?sort=populares")
      .then((r) => (r?.albums ?? []).slice(0, 12))
      .catch(() => {
        albumCache = null;
        return [];
      });
  }
  return albumCache;
}

export default function HotPromo({ className = "", withAlbums = false }: { className?: string; withAlbums?: boolean }) {
  const { me, loading } = useMe();
  const { discreet } = useDiscreet();
  const sentinel = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [videos, setVideos] = useState<TubeItem[] | null>(null);
  const [albums, setAlbums] = useState<AlbumItem[]>([]);

  const hidden = discreet || NO_ADS_PROFILE_TYPES.has(String(me?.user?.profileType || "").toUpperCase());

  useEffect(() => {
    const el = sentinel.current;
    if (!el || near || hidden || loading) return;
    if (typeof IntersectionObserver === "undefined") {
      setNear(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setNear(true);
          io.disconnect();
        }
      },
      { rootMargin: "600px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [near, hidden, loading]);

  useEffect(() => {
    if (!near || hidden) return;
    let alive = true;
    loadVideos().then((v) => alive && setVideos(v));
    if (withAlbums) loadAlbums().then((a) => alive && setAlbums(a));
    return () => {
      alive = false;
    };
  }, [near, hidden, withAlbums]);

  if (hidden) return null;
  if (!videos || videos.length === 0) return <div ref={sentinel} aria-hidden className={className} />;

  return (
    <section
      aria-label="UZEED Hot: videos y fotos"
      className={`relative overflow-hidden rounded-2xl border border-white/[0.08] bg-[#07060b] ${className}`}
    >
      {/* Borde y brillo de la marca Hot (naranja → fucsia). */}
      <span aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-orange-500/0 via-fuchsia-500/80 to-violet-500/0" />
      <span aria-hidden className="pointer-events-none absolute -left-16 -top-24 h-56 w-56 rounded-full bg-orange-500/15 blur-3xl" />
      <span aria-hidden className="pointer-events-none absolute -right-16 -top-24 h-56 w-56 rounded-full bg-fuchsia-600/20 blur-3xl" />

      <div className="relative flex items-center gap-3 px-4 pt-4">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-orange-500 via-fuchsia-600 to-violet-600 shadow-[0_0_20px_rgba(249,115,22,0.35)]">
          <Flame className="h-5 w-5 fill-white/90 text-white" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2">
            <span className="bg-gradient-to-r from-orange-400 via-fuchsia-400 to-violet-400 bg-clip-text text-lg font-black italic tracking-tight text-transparent">
              UZEED HOT
            </span>
            <span className="rounded-full bg-orange-500 px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-white">Nuevo</span>
          </p>
          <p className="truncate text-xs text-white/55">Videos y fotos porno gratis · porno chileno y casero</p>
        </div>
        <Link href="/videos" className="hidden shrink-0 items-center gap-0.5 text-sm font-semibold text-fuchsia-300 hover:text-fuchsia-200 sm:inline-flex">
          Ver todo <ChevronRight className="h-4 w-4" />
        </Link>
      </div>

      <div className="relative mt-3 flex snap-x gap-2.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {videos.map((v) => (
          <Link key={v.id} href={videoHref(v)} className="group w-[62%] shrink-0 snap-start min-[480px]:w-[40%] sm:w-[30%] lg:w-[22%]">
            <span className="relative block aspect-video overflow-hidden rounded-xl bg-white/[0.04] ring-1 ring-white/[0.06] transition group-hover:ring-fuchsia-500/40">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={v.thumbnailUrl!} alt={v.title} loading="lazy" decoding="async" width={320} height={180} className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.04]" />
              <span className="absolute inset-0 grid place-items-center bg-black/0 transition group-hover:bg-black/25">
                <span className="grid h-10 w-10 place-items-center rounded-full bg-black/55 opacity-90 backdrop-blur-sm transition group-hover:scale-110">
                  <Play className="ml-0.5 h-4 w-4 fill-white text-white" />
                </span>
              </span>
              {v.durationSec > 0 && (
                <span className="absolute bottom-1 right-1 rounded bg-black/80 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-white">
                  {formatDuration(v.durationSec)}
                </span>
              )}
            </span>
            <span className="mt-1.5 line-clamp-2 text-xs leading-snug text-white/75 group-hover:text-white">{v.title}</span>
          </Link>
        ))}
      </div>

      {albums.length > 0 && (
        <>
          <p className="relative mt-3 flex items-center gap-1.5 px-4 text-xs font-semibold text-white/60">
            <Images className="h-3.5 w-3.5 text-fuchsia-400" /> Álbumes de fotos populares
          </p>
          <div className="relative mt-2 flex snap-x gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {albums.map((a) => (
              <Link key={a.id} href={albumHref(a)} className="group relative w-[28%] shrink-0 snap-start overflow-hidden rounded-xl bg-white/[0.04] ring-1 ring-white/[0.06] min-[480px]:w-[20%] sm:w-[15%] lg:w-[11%]">
                <span className="block aspect-[4/5]">
                  {a.coverUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={a.coverUrl} alt={a.title} loading="lazy" decoding="async" width={150} height={188} className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.05]" />
                  )}
                </span>
                <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent px-1.5 pb-1 pt-5 text-[10px] font-semibold text-white">
                  <span className="line-clamp-1">{a.title}</span>
                  <span className="text-white/60">{a.photoCount} fotos</span>
                </span>
              </Link>
            ))}
          </div>
        </>
      )}

      <div className="relative grid grid-cols-2 gap-2 px-4 pb-4 pt-3">
        <Link href="/videos" className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-orange-500 via-fuchsia-600 to-violet-600 py-2.5 text-sm font-bold text-white shadow-[0_8px_24px_rgba(217,70,239,0.25)] transition hover:brightness-110">
          <Play className="h-4 w-4 fill-white" /> Ver videos
        </Link>
        <Link href="/fotos" className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.04] py-2.5 text-sm font-bold text-white transition hover:border-fuchsia-500/40">
          <Images className="h-4 w-4" /> Ver fotos
        </Link>
      </div>
    </section>
  );
}
