import Link from "next/link";
import { ChevronRight, Images } from "lucide-react";
import AlbumCard from "./AlbumCard";
import type { AlbumItem } from "../../../lib/tube";

/** Fila deslizable de álbumes para meter dentro de otras páginas (videos, etc.). */
export default function AlbumRail({ albums, title = "Álbumes de fotos", href = "/fotos" }: { albums: AlbumItem[]; title?: string; href?: string }) {
  if (!albums.length) return null;
  return (
    <section aria-label={title} className="my-6 rounded-2xl border border-white/[0.06] bg-gradient-to-br from-fuchsia-950/25 via-transparent to-violet-950/20 py-4 sm:my-8">
      <div className="mb-3 flex items-center justify-between gap-3 px-3 sm:px-4">
        <h2 className="flex min-w-0 items-center gap-2 text-base font-bold sm:text-lg">
          <Images className="h-5 w-5 shrink-0 text-fuchsia-400" /> <span className="truncate">{title}</span>
        </h2>
        <Link href={href} className="inline-flex shrink-0 items-center gap-0.5 text-sm font-semibold text-fuchsia-300 hover:text-fuchsia-200">
          Ver todos <ChevronRight className="h-4 w-4" />
        </Link>
      </div>
      <div className="flex snap-x gap-2 overflow-x-auto px-3 pb-1 [scrollbar-width:none] sm:gap-3 sm:px-4 [&::-webkit-scrollbar]:hidden">
        {albums.map((a) => (
          <div key={a.id} className="w-[38%] shrink-0 snap-start min-[480px]:w-[28%] sm:w-[22%] lg:w-[15%] xl:w-[12%]">
            <AlbumCard album={a} />
          </div>
        ))}
      </div>
    </section>
  );
}
