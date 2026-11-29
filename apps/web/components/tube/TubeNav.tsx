import Link from "next/link";
import { Search, Upload, LayoutDashboard } from "lucide-react";
import { TUBE_CATEGORIES } from "../../lib/tube";

/**
 * Cabecera de UZEED Videos: buscador (formulario GET, funciona sin JS),
 * accesos a subir/mis videos y fila de categorías con enlaces internos.
 */
export default function TubeNav({ q = "", activeCategory }: { q?: string; activeCategory?: string | null }) {
  return (
    <div className="sticky top-0 z-30 -mx-4 mb-6 border-b border-white/[0.06] bg-[#07070d]/85 px-4 pb-3 pt-3 backdrop-blur-xl sm:-mx-6 sm:px-6">
      <div className="flex items-center gap-3">
        <Link href="/videos" className="shrink-0 text-lg font-black tracking-tight text-white">
          UZEED<span className="bg-gradient-to-r from-fuchsia-400 to-violet-400 bg-clip-text text-transparent"> Videos</span>
        </Link>
        <form action="/videos/buscar" method="get" role="search" className="relative min-w-0 flex-1">
          <label htmlFor="tube-q" className="sr-only">Buscar videos</label>
          <input
            id="tube-q"
            name="q"
            defaultValue={q}
            placeholder="Buscar videos…"
            maxLength={80}
            className="h-10 w-full rounded-xl border border-white/10 bg-white/[0.04] pl-4 pr-11 text-sm text-white placeholder:text-white/35 outline-none transition focus:border-fuchsia-500/50 focus:bg-white/[0.06]"
          />
          <button type="submit" aria-label="Buscar" className="absolute right-1 top-1 inline-flex h-8 w-9 items-center justify-center rounded-lg text-white/60 hover:bg-white/10 hover:text-white">
            <Search className="h-4 w-4" />
          </button>
        </form>
        <Link href="/videos/mis-videos" rel="nofollow" className="hidden h-10 items-center gap-2 rounded-xl border border-white/10 px-3 text-sm text-white/75 hover:border-fuchsia-500/40 hover:text-white sm:inline-flex">
          <LayoutDashboard className="h-4 w-4" /> Mis videos
        </Link>
        <Link href="/videos/subir" rel="nofollow" className="inline-flex h-10 shrink-0 items-center gap-2 rounded-xl bg-gradient-to-r from-fuchsia-600 to-violet-600 px-3 text-sm font-semibold text-white shadow-glow-fuchsia hover:brightness-110">
          <Upload className="h-4 w-4" /> <span className="hidden sm:inline">Subir</span>
        </Link>
      </div>
      <nav aria-label="Categorías" className="mt-3 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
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
