import AlbumCard from "./AlbumCard";
import type { AlbumItem } from "../../../lib/tube";

/** Grilla de álbumes: 2 columnas en teléfono, hasta 6 en escritorio. */
export default function AlbumGrid({ albums, emptyText = "No encontramos álbumes." }: { albums: AlbumItem[]; emptyText?: string }) {
  if (!albums.length) {
    return <p className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-10 text-center text-sm text-white/50">{emptyText}</p>;
  }
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
      {albums.map((a, i) => (
        <AlbumCard key={a.id} album={a} priority={i < 4} />
      ))}
    </div>
  );
}
