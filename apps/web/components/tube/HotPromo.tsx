"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Flame, Images, Play } from "lucide-react";
import { apiFetch } from "../../lib/api";
import useMe from "../../hooks/useMe";
import { useDiscreet } from "../DiscreetProvider";
import { NO_ADS_PROFILE_TYPES } from "../ads/AdSlot";
import RowScroller from "../home/RowScroller";
import { albumHref, formatDuration, videoHref, type AlbumItem, type TubeItem } from "../../lib/tube";

/**
 * Promoción de UZEED Hot dentro del inicio y de los listados de escorts.
 *
 * Se ve como una sección más de la página, no como un anuncio:
 * - Inicio ("home"): igual que Novedades/Destacadas: título grande, fila de
 *   tarjetas sobre el fondo y botón suave al final.
 * - Listado ("listing"): igual que el corte "También te puede interesar":
 *   línea fina, título chico y enlace "Ver todos".
 *
 * No toca el SEO de la página que lo aloja: sólo se dibuja en el navegador
 * (no está en el HTML del servidor), se carga al quedar a ~600 px de la
 * pantalla y se inserta fuera de la vista (sin salto visible, CLS igual).
 * No aparece en modo discreto ni para profesionales/locales/tiendas.
 */

let videoCache: Promise<TubeItem[]> | null = null;
function loadVideos(): Promise<TubeItem[]> {
  if (!videoCache) {
    videoCache = apiFetch<{ videos: TubeItem[] }>("/tube/videos?sort=populares")
      .then((r) => (r?.videos ?? []).filter((v) => v.thumbnailUrl).slice(0, 10))
      .catch(() => {
        videoCache = null;
        return [];
      });
  }
  return videoCache;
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

function HotChip() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-fuchsia-400/30 bg-fuchsia-500/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-fuchsia-200">
      <Flame className="h-3 w-3 fill-fuchsia-300 text-fuchsia-300" /> Nuevo
    </span>
  );
}

function VideoTile({ v }: { v: TubeItem }) {
  return (
    <Link href={videoHref(v)} className="group block">
      <span className="relative block aspect-video overflow-hidden rounded-2xl bg-white/[0.04]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={v.thumbnailUrl!} alt={v.title} loading="lazy" decoding="async" width={320} height={180} className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]" />
        <span className="absolute left-2 top-2 grid h-7 w-7 place-items-center rounded-full bg-black/55 backdrop-blur-sm">
          <Play className="ml-0.5 h-3.5 w-3.5 fill-white text-white" />
        </span>
        {v.durationSec > 0 && (
          <span className="absolute bottom-2 right-2 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-white">
            {formatDuration(v.durationSec)}
          </span>
        )}
      </span>
      <span className="mt-2 line-clamp-2 text-[13px] font-medium leading-snug text-white/80 group-hover:text-white">{v.title}</span>
    </Link>
  );
}

function AlbumTile({ a }: { a: AlbumItem }) {
  return (
    <Link href={albumHref(a)} className="group relative block aspect-[3/4] overflow-hidden rounded-2xl bg-white/[0.04]">
      {a.coverUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={a.coverUrl} alt={a.title} loading="lazy" decoding="async" width={150} height={188} className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.04]" />
      )}
      <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent px-2.5 pb-2 pt-8">
        <span className="line-clamp-1 text-[13px] font-semibold text-white">{a.title}</span>
        <span className="flex items-center gap-1 text-[11px] text-white/65">
          <Images className="h-3 w-3" /> {a.photoCount} fotos
        </span>
      </span>
    </Link>
  );
}

/* Listados de escorts: fotos de chilenas primero (hay pocas: las que tienen
   la etiqueta chilena o chile) y se completa con latinas populares. */
let chileAlbumCache: Promise<AlbumItem[]> | null = null;
function loadChileanAlbums(): Promise<AlbumItem[]> {
  if (!chileAlbumCache) {
    const get = (qs: string) =>
      apiFetch<{ albums: AlbumItem[] }>(`/tube/albums?${qs}`)
        .then((r) => r?.albums ?? [])
        .catch(() => [] as AlbumItem[]);
    chileAlbumCache = Promise.all([
      get("category=chilenas&sort=populares"),
      get("q=chile&sort=populares"),
      get("category=latinas&sort=populares"),
    ]).then((lists) => {
      const seen = new Set<string>();
      const out: AlbumItem[] = [];
      for (const a of lists.flat()) {
        if (seen.has(a.id) || !a.coverUrl) continue;
        seen.add(a.id);
        out.push(a);
      }
      if (!out.length) chileAlbumCache = null;
      return out.slice(0, 12);
    });
  }
  return chileAlbumCache;
}

export default function HotPromo({
  variant = "home",
  className = "",
}: {
  variant?: "home" | "listing";
  className?: string;
}) {
  const { me, loading } = useMe();
  const { discreet } = useDiscreet();
  const sentinel = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [videos, setVideos] = useState<TubeItem[] | null>(null);
  const [albums, setAlbums] = useState<AlbumItem[]>([]);
  const isHome = variant === "home";

  const hidden = discreet || NO_ADS_PROFILE_TYPES.has(String(me?.user?.profileType || "").toUpperCase());

  /* Se activa cuando la persona ya empezó a bajar y el bloque queda a
     ~600 px. Esperar el primer scroll evita cargarlo mientras la parte de
     arriba todavía se está dibujando (eso lo arrastraba y sumaba al CLS). */
  useEffect(() => {
    const el = sentinel.current;
    if (!el || near || hidden || loading) return;
    let io: IntersectionObserver | null = null;
    const watch = () => {
      window.removeEventListener("scroll", watch);
      if (typeof IntersectionObserver === "undefined") {
        setNear(true);
        return;
      }
      io = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            setNear(true);
            io?.disconnect();
          }
        },
        { rootMargin: "600px 0px" },
      );
      io.observe(el);
    };
    if (window.scrollY > 0) watch();
    else window.addEventListener("scroll", watch, { passive: true });
    return () => {
      window.removeEventListener("scroll", watch);
      io?.disconnect();
    };
  }, [near, hidden, loading]);

  useEffect(() => {
    if (!near || hidden) return;
    let alive = true;
    // Todo de una vez: si la fila de álbumes llegara después, empujaría el
    // contenido de abajo con el bloque ya a la vista (salto visible / CLS).
    Promise.all([loadVideos(), isHome ? loadAlbums() : loadChileanAlbums()]).then(([v, a]) => {
      if (!alive) return;
      setAlbums(a);
      setVideos(v);
    });
    return () => {
      alive = false;
    };
  }, [near, hidden, isHome]);

  if (hidden) return null;
  if (!videos || videos.length === 0) return <div ref={sentinel} aria-hidden className={className} />;

  /* ── Listado: corte igual a "También te puede interesar". Fotos primero
       (tarjetas verticales como los perfiles: llaman más la atención aquí),
       priorizando chilenas; los videos van debajo. ── */
  if (!isHome) {
    return (
      <section aria-label="Fotos y videos de UZEED Hot" className={`col-span-full ${className}`}>
        <div className="mt-4 flex items-baseline justify-between gap-3 border-t border-white/10 pt-5">
          <h2 className="flex items-center gap-2 text-base font-bold text-white/80">
            Fotos y videos <HotChip />
          </h2>
          <Link href="/fotos/categoria/chilenas" className="shrink-0 text-sm text-fuchsia-400 hover:text-fuchsia-300">
            Ver todas
          </Link>
        </div>
        {albums.length > 0 && (
          /* Alineada con los perfiles del listado (sin salir del margen). */
          <RowScroller className="mt-3 snap-x snap-mandatory gap-3 pb-1">
            {albums.map((a) => (
              <div key={a.id} className="w-[44vw] max-w-[220px] shrink-0 snap-start sm:w-[28vw] md:w-[200px]">
                <AlbumTile a={a} />
              </div>
            ))}
          </RowScroller>
        )}
        <RowScroller className="mt-3 snap-x snap-mandatory gap-3 pb-1">
          {videos.map((v) => (
            <div key={v.id} className="w-[62vw] max-w-[280px] shrink-0 snap-start sm:w-[40vw] md:w-[260px]">
              <VideoTile v={v} />
            </div>
          ))}
        </RowScroller>
        <div className="mb-2 mt-4 border-b border-white/10" />
      </section>
    );
  }

  /* ── Inicio: igual a Novedades / Destacadas ── */
  return (
    <section aria-label="Videos y fotos de UZEED Hot" className={className}>
      <div className="mb-3 flex items-end justify-between gap-3">
        <h2 className="flex items-center gap-2 text-2xl font-extrabold tracking-tight">
          Videos y fotos <HotChip />
        </h2>
        <Link href="/videos" className="shrink-0 pb-1 text-sm text-fuchsia-400 hover:text-fuchsia-300">
          Ver todos
        </Link>
      </div>
      <p className="-mt-1.5 mb-3 text-sm text-white/50">Porno chileno, casero y latino gratis en UZEED Hot.</p>

      <RowScroller className="-mx-4 snap-x snap-mandatory gap-3 px-4 pb-2 sm:mx-0 sm:px-0">
        {videos.map((v) => (
          <div key={v.id} className="w-[72vw] max-w-[340px] shrink-0 snap-start sm:w-[44vw] md:w-[320px]">
            <VideoTile v={v} />
          </div>
        ))}
      </RowScroller>

      {albums.length > 0 && (
        <RowScroller className="-mx-4 mt-3 snap-x snap-mandatory gap-3 px-4 pb-2 sm:mx-0 sm:px-0">
          {albums.map((a) => (
            <div key={a.id} className="w-[36vw] max-w-[180px] shrink-0 snap-start sm:w-[22vw] md:w-[170px]">
              <AlbumTile a={a} />
            </div>
          ))}
        </RowScroller>
      )}

      <div className="mt-4 flex flex-wrap justify-center gap-2">
        <Link
          href="/videos"
          className="rounded-2xl border border-white/[0.10] bg-white/[0.03] px-5 py-2.5 text-sm font-medium text-white/75 transition hover:border-fuchsia-500/30 hover:bg-white/[0.06] hover:text-white"
        >
          Ver todos los videos
        </Link>
        <Link
          href="/fotos"
          className="rounded-2xl border border-white/[0.10] bg-white/[0.03] px-5 py-2.5 text-sm font-medium text-white/75 transition hover:border-fuchsia-500/30 hover:bg-white/[0.06] hover:text-white"
        >
          Ver fotos
        </Link>
      </div>
    </section>
  );
}
