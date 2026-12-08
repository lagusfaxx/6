"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Flame, Images } from "lucide-react";
import { apiFetch } from "../../lib/api";
import useMe from "../../hooks/useMe";
import { useDiscreet } from "../DiscreetProvider";
import { NO_ADS_PROFILE_TYPES } from "../ads/AdSlot";
import RowScroller from "../home/RowScroller";
import { albumHref, type AlbumItem } from "../../lib/tube";

/**
 * Promoción de UZEED Hot dentro del inicio y de los listados de escorts.
 *
 * Sólo fotos (las portadas de los videos son demasiado explícitas para
 * mostrarlas fuera de la sección). Se ve como una sección más de la página,
 * no como un anuncio:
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

/* Álbumes destacados con la portada en tamaño completo (la API los arma y
   los deja en caché). Inicio: chilenas → caseras → latinas. Listados:
   chilenas → latinas. */
const featuredCache = new Map<string, Promise<AlbumItem[]>>();
function loadFeatured(set: "home" | "listing"): Promise<AlbumItem[]> {
  let p = featuredCache.get(set);
  if (!p) {
    p = apiFetch<{ albums: AlbumItem[] }>(`/tube/albums/featured?set=${set}`)
      .then((r) => (r?.albums ?? []).slice(0, 12))
      .catch(() => {
        featuredCache.delete(set);
        return [] as AlbumItem[];
      });
    featuredCache.set(set, p);
  }
  return p;
}

function HotChip() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-fuchsia-400/30 bg-fuchsia-500/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-fuchsia-200">
      <Flame className="h-3 w-3 fill-fuchsia-300 text-fuchsia-300" /> Nuevo
    </span>
  );
}

function AlbumTile({ a }: { a: AlbumItem }) {
  return (
    <Link href={albumHref(a)} data-album-card className="group relative block aspect-[3/4] overflow-hidden rounded-2xl bg-white/[0.04]">
      {a.coverUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={a.coverUrl}
          alt={a.title}
          loading="lazy"
          decoding="async"
          width={300}
          height={400}
          onError={(e) => {
            const card = (e.currentTarget as HTMLElement).closest("[data-album-card]") as HTMLElement | null;
            if (card) card.style.display = "none";
          }}
          className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.04]"
        />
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
  const [albums, setAlbums] = useState<AlbumItem[] | null>(null);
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
    loadFeatured(isHome ? "home" : "listing").then((a) => {
      if (alive) setAlbums(a);
    });
    return () => {
      alive = false;
    };
  }, [near, hidden, isHome]);

  if (hidden) return null;
  /* En el listado el marcador va a fila completa: como celda suelta de la
     grilla dejaba un hueco del tamaño de una tarjeta mientras cargaba (o
     para siempre si no había fotos). */
  if (!albums || albums.length === 0)
    return <div ref={sentinel} aria-hidden className={`${isHome ? "" : "col-span-full -mt-3 h-0"} ${className ?? ""}`} />;

  /* ── Listado: corte igual a "También te puede interesar". Sólo fotos
       (tarjetas verticales como los perfiles), priorizando chilenas. Las
       portadas de los videos son demasiado explícitas para promocionar. ── */
  if (!isHome) {
    return (
      <section aria-label="Fotos de UZEED Hot" className={`col-span-full ${className}`}>
        <div className="mt-4 flex items-baseline justify-between gap-3 border-t border-white/10 pt-5">
          <h2 className="flex items-center gap-2 text-base font-bold text-white/80">
            Fotos de chilenas <HotChip />
          </h2>
          <Link href="/fotos/categoria/chilenas" className="shrink-0 text-sm text-fuchsia-400 hover:text-fuchsia-300">
            Ver todas
          </Link>
        </div>
        {/* Alineada con los perfiles del listado (sin salir del margen). */}
        <RowScroller className="mt-3 snap-x snap-mandatory gap-3 pb-1">
          {albums.map((a) => (
            <div key={a.id} className="w-[44vw] max-w-[220px] shrink-0 snap-start sm:w-[28vw] md:w-[200px]">
              <AlbumTile a={a} />
            </div>
          ))}
        </RowScroller>
        <div className="mb-2 mt-4 border-b border-white/10" />
      </section>
    );
  }

  /* ── Inicio: igual a Novedades / Destacadas. Sólo fotos, en grande. ── */
  return (
    <section aria-label="Fotos de UZEED Hot" className={className}>
      <div className="mb-3 flex items-end justify-between gap-3">
        <h2 className="flex items-center gap-2 text-2xl font-extrabold tracking-tight">
          Fotos calientes <HotChip />
        </h2>
        <Link href="/fotos" className="shrink-0 pb-1 text-sm text-fuchsia-400 hover:text-fuchsia-300">
          Ver todas
        </Link>
      </div>
      <p className="-mt-1.5 mb-3 text-sm text-white/50">Chilenas, caseras y latinas gratis en UZEED Hot.</p>

      <RowScroller className="-mx-4 snap-x snap-mandatory gap-3 px-4 pb-2 sm:mx-0 sm:px-0">
        {albums.map((a) => (
          <div key={a.id} className="w-[58vw] max-w-[280px] shrink-0 snap-start sm:w-[34vw] md:w-[240px]">
            <AlbumTile a={a} />
          </div>
        ))}
      </RowScroller>

      <div className="mt-4 flex flex-wrap justify-center gap-2">
        <Link
          href="/fotos"
          className="rounded-2xl border border-white/[0.10] bg-white/[0.03] px-5 py-2.5 text-sm font-medium text-white/75 transition hover:border-fuchsia-500/30 hover:bg-white/[0.06] hover:text-white"
        >
          Ver más fotos
        </Link>
        <Link
          href="/videos"
          className="rounded-2xl border border-white/[0.10] bg-white/[0.03] px-5 py-2.5 text-sm font-medium text-white/75 transition hover:border-fuchsia-500/30 hover:bg-white/[0.06] hover:text-white"
        >
          Ir a videos
        </Link>
      </div>
    </section>
  );
}
