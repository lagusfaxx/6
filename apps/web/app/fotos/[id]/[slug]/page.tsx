import type { Metadata } from "next";
import Link from "next/link";
import { cache } from "react";
import { notFound, permanentRedirect } from "next/navigation";
import { BadgeCheck, Eye, Images, ThumbsUp } from "lucide-react";
import AlbumGrid from "../../../../components/tube/photos/AlbumGrid";
import TubeNav from "../../../../components/tube/TubeNav";
import PhotoGallery from "../../../../components/tube/photos/PhotoGallery";
import { jsonLdString } from "../../../../lib/jsonLd";
import { SITE_URL, albumHref, slugify, tubeServerFetch, type AlbumDetail, type AlbumItem } from "../../../../lib/tube";

type Props = { params: Promise<{ id: string; slug: string }> };

export const revalidate = 1800;

const load = cache((id: string) => tubeServerFetch<{ album: AlbumDetail; related: AlbumItem[] }>(`/tube/albums/${encodeURIComponent(id)}`, 1800));

function description(a: AlbumDetail): string {
  const tags = a.tags.slice(0, 5).join(", ");
  return `${a.title}: álbum de ${a.photos.length} fotos${a.uploader ? ` de ${a.uploader.username}` : ""}${tags ? ` · ${tags}` : ""}. Míralas gratis en UZEED Fotos.`.slice(0, 158);
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const params = await props.params;
  const data = await load(params.id);
  if (!data) return { title: "Álbum no encontrado", robots: { index: false } };
  const a = data.album;
  const path = albumHref(a);
  return {
    title: `${a.title} – ${a.photos.length} fotos`,
    description: description(a),
    alternates: { canonical: path },
    /* Fuera de Google: cada visita de un buscador a un álbum pedía la página
       a Pornhub (así se llegó al bloqueo 403). Las categorías de fotos sí se
       indexan. */
    robots: { index: false, follow: true },
    openGraph: { type: "website", url: path, title: a.title, description: description(a), images: a.photos[0] ? [{ url: a.photos[0].thumbUrl, alt: a.title }] : undefined },
    other: { rating: "adult" },
  };
}

export default async function AlbumPage(props: Props) {
  const params = await props.params;
  const data = await load(params.id);
  if (!data) notFound();
  const a = data.album;
  if (params.slug !== slugify(a.title)) permanentRedirect(albumHref(a));
  const path = albumHref(a);

  const ld = {
    "@context": "https://schema.org",
    "@type": "ImageGallery",
    name: a.title,
    description: description(a),
    url: `${SITE_URL}${path}`,
    isFamilyFriendly: false,
    keywords: a.tags.join(", ") || undefined,
    image: a.photos.slice(0, 30).map((p) => ({ "@type": "ImageObject", contentUrl: p.thumbUrl, thumbnailUrl: p.thumbUrl })),
  };

  return (
    <div className="min-h-screen bg-[#050508] px-3 pb-16 text-white sm:px-6">
      <TubeNav mode="fotos" />
      <nav aria-label="Ruta" className="mb-2 text-xs text-white/40">
        <Link href="/fotos" className="hover:text-white">Fotos</Link> › <span className="text-white/60">{a.title}</span>
      </nav>
      <h1 className="text-xl font-black leading-tight sm:text-3xl">{a.title}</h1>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-white/55 sm:text-sm">
        {a.uploader && (
          <span className="inline-flex items-center gap-1.5">
            {a.uploader.avatarUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={a.uploader.avatarUrl} alt="" width={22} height={22} className="h-[22px] w-[22px] rounded-full object-cover" />
            )}
            <span className="font-medium text-white/80">{a.uploader.username}</span>
            {a.uploader.verified && <BadgeCheck className="h-4 w-4 text-sky-400" aria-label="Verificado" />}
          </span>
        )}
        <span className="inline-flex items-center gap-1"><Images className="h-4 w-4" /> {a.photos.length} fotos</span>
        {a.views != null && <span className="inline-flex items-center gap-1"><Eye className="h-4 w-4" /> {a.views.toLocaleString("es-CL")}</span>}
        {a.rating != null && <span className="inline-flex items-center gap-1 text-emerald-300/90"><ThumbsUp className="h-4 w-4" /> {a.rating}%{a.votes ? ` (${a.votes})` : ""}</span>}
      </div>

      <div className="mt-4">
        <PhotoGallery photos={a.photos} title={a.title} />
      </div>

      {a.tags.length > 0 && (
        <div className="mt-5 flex flex-wrap gap-2">
          {a.tags.slice(0, 15).map((t) => (
            <Link key={t} href={`/fotos/buscar?q=${encodeURIComponent(t)}`} className="rounded-full bg-white/[0.06] px-2.5 py-1 text-xs text-white/70 hover:bg-fuchsia-500/20 hover:text-white">
              {t}
            </Link>
          ))}
        </div>
      )}

      {data.related.length > 0 && (
        <section className="mt-10 border-t border-white/[0.06] pt-6">
          <h2 className="mb-4 text-lg font-bold">Más álbumes</h2>
          <AlbumGrid albums={data.related} />
        </section>
      )}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(ld) }} />
    </div>
  );
}
