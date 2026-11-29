import Link from "next/link";
import { Search, Upload, LayoutDashboard } from "lucide-react";
import { TUBE_CATEGORIES } from "../../lib/tube";

/**
 * Cabecera de UZEED Videos: buscador (formulario GET, funciona sin JS),
 * accesos a subir/mis videos y fila de categorías con enlaces internos.
 */
export default function TubeNav({ q = "", activeCategory }: { q?: string; activeCategory?: string | null }) {
  return (
    <div className="sticky top-[60px] z-30 -mx-3 mb-4 border-b border-white/[0.06] bg-[#07070d]/90 px-3 pb-2.5 pt-2.5 backdrop-blur-xl sm:-mx-6 sm:mb-6 sm:px-6 sm:pt-3 md:top-[72px]">
      {/* Teléfono: fila 1 logo + accesos, fila 2 buscador a todo el ancho.
          Escritorio: todo en una fila. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 sm:flex-nowrap">
        <Link href="/videos" className="shrink-0 text-lg font-black tracking-tight text-white">
          UZEED<span className="bg-gradient-to-r from-fuchsia-400 to-violet-400 bg-clip-text text-transparent"> Videos</span>
        </Link>
        <div className="ml-auto flex items-center gap-2 sm:order-last sm:ml-0">
          <Link href="/videos/mis-videos" rel="nofollow" aria-label="Mis videos" className="inline-flex h-9 items-center gap-2 rounded-xl border border-white/10 px-2.5 text-sm text-white/75 hover:border-fuchsia-500/40 hover:text-white sm:h-10 sm:px-3">
            <LayoutDashboard className="h-4 w-4" /> <span className="hidden sm:inline">Mis videos</span>
          </Link>
          <Link href="/videos/subir" rel="nofollow" className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-gradient-to-r from-fuchsia-600 to-violet-600 px-3 text-sm font-semibold text-white shadow-glow-fuchsia hover:brightness-110 sm:h-10">
            <Upload className="h-4 w-4" /> Subir
          </Link>
        </div>
        <form action="/videos/buscar" method="get" role="search" className="relative w-full min-w-0 sm:w-auto sm:flex-1">
          <label htmlFor="tube-q" className="sr-only">Buscar videos</label>
          <input
            id="tube-q"
            name="q"
            type="search"
            enterKeyHint="search"
            defaultValue={q}
            placeholder="Buscar videos…"
            maxLength={80}
            className="h-10 w-full rounded-xl border border-white/10 bg-white/[0.05] pl-4 pr-11 text-base text-white placeholder:text-white/35 outline-none transition focus:border-fuchsia-500/50 focus:bg-white/[0.07] sm:text-sm"
          />
          <button type="submit" aria-label="Buscar" className="absolute right-1 top-1 inline-flex h-8 w-9 items-center justify-center rounded-lg text-white/60 hover:bg-white/10 hover:text-white">
            <Search className="h-4 w-4" />
          </button>
        </form>
      </div>
      <nav aria-label="Categorías" className="-mx-3 mt-2.5 flex gap-2 overflow-x-auto px-3 pb-0.5 [scrollbar-width:none] sm:mx-0 sm:mt-3 sm:px-0 [&::-webkit-scrollbar]:hidden">
        <Link
          href="/videos"
          className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium transition ${!activeCategory ? "bg-white text-black" : "bg-white/[0.06] text-white/70 hover:bg-white/10 hover:text-white"}`}
        >
          Todos
        </Link>
        {TUBE_CATEGORIES.map((c) => (
          <Link
            key={c.slug}
            href={`/videos/categoria/${c.slug}`}
            className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium transition ${activeCategory === c.slug ? "bg-white text-black" : "bg-white/[0.06] text-white/70 hover:bg-white/10 hover:text-white"}`}
          >
            {c.name}
          </Link>
        ))}
      </nav>
    </div>
  );
}
