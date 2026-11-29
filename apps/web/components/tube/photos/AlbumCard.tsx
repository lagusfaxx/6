import Link from "next/link";
import { BadgeCheck, Images, ThumbsUp } from "lucide-react";
import { albumHref, type AlbumItem } from "../../../lib/tube";

/** Tarjeta de álbum (vertical 4:5, como las fotos). Sirve en cualquier sección. */
export default function AlbumCard({ album, priority = false }: { album: AlbumItem; priority?: boolean }) {
  const href = albumHref(album);
  return (
    <article className="group min-w-0">
      <Link href={href} data-pop className="relative block aspect-[4/5] overflow-hidden rounded-xl bg-white/[0.04] ring-1 ring-white/[0.06] transition group-hover:ring-fuchsia-500/40">
        {album.coverUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={album.coverUrl}
            alt={album.title}
            width={300}
            height={375}
            loading={priority ? "eager" : "lazy"}
            decoding="async"
            className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.04]"
          />
        )}
        <span className="pointer-events-none absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-black/85 via-black/40 to-transparent" />
        <span className="absolute right-1.5 top-1.5 inline-flex items-center gap-1 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-semibold text-white">
          <Images className="h-3 w-3" /> {album.photoCount}
        </span>
        <div className="absolute inset-x-0 bottom-0 p-2">
          <h3 className="line-clamp-2 text-[13px] font-semibold leading-snug text-white">{album.title}</h3>
          <div className="mt-0.5 flex items-center gap-2 text-[11px] text-white/60">
            {album.rating != null && album.rating > 0 && (
              <span className="inline-flex items-center gap-1 text-emerald-300/90">
                <ThumbsUp className="h-3 w-3" /> {album.rating}%
              </span>
            )}
            {album.verified && (
              <span className="inline-flex items-center gap-1">
                <BadgeCheck className="h-3 w-3 text-sky-400" /> Verificado
              </span>
            )}
          </div>
        </div>
      </Link>
    </article>
  );
}
