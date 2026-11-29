import Link from "next/link";
import { Search, Upload, LayoutDashboard, PlayCircle, Images, Flame, ChevronLeft, User } from "lucide-react";
import { TUBE_CATEGORIES } from "../../lib/tube";
import HotPopunder from "../ads/HotPopunder";

export type HotMode = "videos" | "fotos";

/**
 * Cabecera de UZEED Hot (videos + fotos). Es el encabezado de toda la
 * sección: en Hot no se dibuja la barra superior de UZEED (AppShell). pestañas Videos | Fotos, buscador
 * (formulario GET, funciona sin JS), accesos a subir/mis videos y fila de
 * categorías con enlaces internos de la pestaña activa.
 */
export default function TubeNav({
  q = "",
  activeCategory,
  mode = "videos",
}: {
  q?: string;
  activeCategory?: string | null;
  mode?: HotMode;
}) {
  const isFotos = mode === "fotos";
  const base = isFotos ? "/fotos" : "/videos";
  const catHref = (slug: string) => `${base}/categoria/${slug}`;
  const tab = (active: boolean) =>
    `inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-sm font-semibold transition sm:flex-none sm:px-4 ${
      active ? "bg-gradient-to-r from-fuchsia-600 to-violet-600 text-white shadow-glow-fuchsia" : "text-white/60 hover:text-white"
    }`;

  return (
    <div className="sticky top-0 z-40 -mx-3 mb-4 border-b border-white/[0.06] bg-[#050508]/92 px-3 pb-2.5 pt-[max(0.6rem,env(safe-area-inset-top))] backdrop-blur-xl sm:-mx-6 sm:mb-6 sm:px-6">
      {/* Línea de color: marca el cambio de sección. */}
      <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-orange-500/0 via-fuchsia-500/70 to-violet-500/0" />
      {/* Teléfono: fila 1 volver + marca + accesos, fila 2 pestañas, fila 3 buscador.
          Escritorio: todo en una fila. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 lg:flex-nowrap">
        <Link href="/" className="inline-flex shrink-0 items-center gap-0.5 rounded-lg py-1 pr-1 text-xs font-semibold text-white/45 hover:text-white" aria-label="Volver a UZEED">
          <ChevronLeft className="h-4 w-4" /> UZEED
        </Link>
        <Link href="/videos" className="inline-flex shrink-0 items-center gap-1.5" aria-label="UZEED Hot">
          <span className="grid h-8 w-8 place-items-center rounded-xl bg-gradient-to-br from-orange-500 via-fuchsia-600 to-violet-600 shadow-[0_0_18px_rgba(249,115,22,0.35)]">
            <Flame className="h-[18px] w-[18px] fill-white/90 text-white" />
          </span>
          <span className="bg-gradient-to-r from-orange-400 via-fuchsia-400 to-violet-400 bg-clip-text text-xl font-black italic tracking-tight text-transparent">HOT</span>
        </Link>
        <div className="ml-auto flex items-center gap-2 lg:order-last lg:ml-0">
          <Link href="/videos/mis-videos" rel="nofollow" aria-label="Mis videos" className="inline-flex h-9 items-center gap-2 rounded-xl border border-white/10 px-2.5 text-sm text-white/75 hover:border-fuchsia-500/40 hover:text-white sm:h-10 sm:px-3">
            <LayoutDashboard className="h-4 w-4" /> <span className="hidden sm:inline">Mis videos</span>
          </Link>
          <Link href="/videos/subir" rel="nofollow" className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-gradient-to-r from-fuchsia-600 to-violet-600 px-3 text-sm font-semibold text-white shadow-glow-fuchsia hover:brightness-110 sm:h-10">
            <Upload className="h-4 w-4" /> Subir
          </Link>
          <Link href="/cuenta" rel="nofollow" aria-label="Mi cuenta" className="hidden h-10 w-10 place-items-center rounded-xl border border-white/10 text-white/70 hover:text-white md:grid">
            <User className="h-4 w-4" />
          </Link>
        </div>
        <nav aria-label="Videos o fotos" className="flex w-full gap-1 rounded-xl border border-white/[0.07] bg-white/[0.03] p-1 sm:w-auto">
          <Link href="/videos" aria-current={!isFotos ? "page" : undefined} className={tab(!isFotos)}>
            <PlayCircle className="h-4 w-4" /> Videos
          </Link>
          <Link href="/fotos" aria-current={isFotos ? "page" : undefined} className={tab(isFotos)}>
            <Images className="h-4 w-4" /> Fotos
          </Link>
        </nav>
        <form action={isFotos ? "/fotos/buscar" : "/videos/buscar"} method="get" role="search" className="relative w-full min-w-0 sm:w-auto sm:flex-1">
          <label htmlFor="tube-q" className="sr-only">{isFotos ? "Buscar fotos" : "Buscar videos"}</label>
          <input
            id="tube-q"
            name="q"
            type="search"
            enterKeyHint="search"
            defaultValue={q}
            placeholder={isFotos ? "Buscar fotos…" : "Buscar videos…"}
            maxLength={80}
            className="h-10 w-full rounded-xl border border-white/10 bg-white/[0.05] pl-4 pr-11 text-base text-white placeholder:text-white/35 outline-none transition focus:border-fuchsia-500/50 focus:bg-white/[0.07] sm:text-sm"
          />
          <button type="submit" aria-label="Buscar" className="absolute right-1 top-1 inline-flex h-8 w-9 items-center justify-center rounded-lg text-white/60 hover:bg-white/10 hover:text-white">
            <Search className="h-4 w-4" />
          </button>
        </form>
      </div>
      <HotPopunder />
      <nav aria-label="Categorías" className="-mx-3 mt-2.5 flex gap-2 overflow-x-auto px-3 pb-0.5 [scrollbar-width:none] sm:mx-0 sm:mt-3 sm:px-0 [&::-webkit-scrollbar]:hidden">
        <Link
          href={base}
          className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium transition ${!activeCategory ? "bg-white text-black" : "bg-white/[0.06] text-white/70 hover:bg-white/10 hover:text-white"}`}
        >
          Todos
        </Link>
        {TUBE_CATEGORIES.map((c) => (
          <Link
            key={c.slug}
            href={catHref(c.slug)}
            className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium transition ${activeCategory === c.slug ? "bg-white text-black" : "bg-white/[0.06] text-white/70 hover:bg-white/10 hover:text-white"}`}
          >
            {c.name}
          </Link>
        ))}
      </nav>
    </div>
  );
}
