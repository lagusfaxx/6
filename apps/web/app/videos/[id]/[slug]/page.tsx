import type { Metadata } from "next";
import Link from "next/link";
import { cache } from "react";
import { notFound, permanentRedirect } from "next/navigation";
import { BadgeCheck, Eye, Clock, Tag } from "lucide-react";
import TubeNav from "../../../../components/tube/TubeNav";
import VideoCard from "../../../../components/tube/VideoCard";
import VideoPlayer from "../../../../components/tube/VideoPlayer";
import VideoActions from "../../../../components/tube/VideoActions";
import AlbumRail from "../../../../components/tube/photos/AlbumRail";
import { resolveMediaUrl } from "../../../../lib/api";
import { jsonLdString } from "../../../../lib/jsonLd";
import {
  SITE_URL, channelHref, formatDuration, formatViews, isoDuration, slugify, timeAgo, tubeServerFetch, videoHref,
  type AlbumItem, type TubeDetail, type TubeItem,
} from "../../../../lib/tube";

type Props = { params: { id: string; slug: string } };
type DetailResponse = { video: TubeDetail; related: TubeItem[] };

export const revalidate = 600;

const load = cache(async (id: string) =>
  tubeServerFetch<DetailResponse>(`/tube/videos/${encodeURIComponent(decodeURIComponent(id))}`, 600),
);

/** Descripción única para cada video (los externos no traen texto propio). */
function seoDescription(v: TubeDetail): string {
  if (v.description?.trim()) return v.description.trim().replace(/\s+/g, " ").slice(0, 158);
  const parts = [`${v.title}.`];
  if (v.durationSec) parts.push(`Video porno de ${formatDuration(v.durationSec)} min`);
  if (v.views) parts.push(`con ${formatViews(v.views)} vistas`);
  const tags = (v.tags.length ? v.tags : v.categories || []).slice(0, 4);
  if (tags.length) parts.push(`· ${tags.join(", ")}`);
  parts.push("· Míralo gratis en HD en UZEED Videos.");
  return parts.join(" ").replace(/\s+/g, " ").slice(0, 158);
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const data = await load(params.id);
  if (!data) return { title: "Video no encontrado", robots: { index: false } };
  const v = data.video;
  const path = videoHref(v);
  const description = seoDescription(v);
  const image = resolveMediaUrl(v.thumbnailUrl) || undefined;
  const hidden = v.source === "uzeed" && v.status && v.status !== "PUBLISHED";
  /* Videos externos (embebidos de otros sitios): no se indexan. Google trata
     las páginas que sólo envuelven el video de otro sitio como contenido
     copiado (scraped content); sólo se indexa lo subido a UZEED. */
  const external = v.source !== "uzeed";
  return {
    title: v.title.slice(0, 70),
    description,
    keywords: v.tags.slice(0, 10),
    alternates: { canonical: path },
    robots: hidden ? { index: false, follow: false } : external ? { index: false, follow: true } : { index: true, follow: true, "max-video-preview": -1, "max-image-preview": "large" } as any,
    openGraph: {
      type: "video.other",
      url: path,
      title: v.title,
      description,
      siteName: "UZEED Videos",
      locale: "es_CL",
      images: image ? [{ url: image, width: 1280, height: 720, alt: v.title }] : undefined,
      videos: v.videoUrl ? [{ url: resolveMediaUrl(v.videoUrl)!, type: "video/mp4", width: v.width || 1280, height: v.height || 720 }] : v.embedUrl ? [{ url: v.embedUrl }] : undefined,
    },
    twitter: { card: "summary_large_image", title: v.title, description, images: image ? [image] : undefined },
    other: { rating: "adult", ...(v.durationSec ? { "video:duration": String(v.durationSec) } : {}) },
  };
}

export default async function WatchPage({ params }: Props) {
  const data = await load(params.id);
  if (!data) notFound();
  const v = data.video;
  // Slug viejo o mal escrito → 301 a la URL canónica (una sola URL por video).
  if (params.slug !== slugify(v.title)) permanentRedirect(videoHref(v));

  const path = videoHref(v);
  const thumb = resolveMediaUrl(v.thumbnailUrl);
  /* Álbumes relacionados: por categoría si la tiene, si no por la primera etiqueta. */
  const albumQs = v.category ? `category=${v.category.slug}` : v.tags[0] ? `q=${encodeURIComponent(v.tags[0])}` : "";
  const albums = await tubeServerFetch<{ albums: AlbumItem[] }>(`/tube/albums?sort=populares${albumQs ? `&${albumQs}` : ""}`, 900);
  const tags = v.tags.length ? v.tags : v.categories || [];
  const uploadDate = v.publishedAt || new Date().toISOString();

  const ld = [
    // VideoObject sólo para lo subido a UZEED (los externos van con noindex).
    ...(v.source === "uzeed" ? [{
      "@context": "https://schema.org",
      "@type": "VideoObject",
      name: v.title,
      description: seoDescription(v),
      thumbnailUrl: thumb ? [thumb] : undefined,
      uploadDate,
      ...(v.durationSec ? { duration: isoDuration(v.durationSec) } : {}),
      ...(v.videoUrl ? { contentUrl: resolveMediaUrl(v.videoUrl) } : {}),
      ...(v.embedUrl ? { embedUrl: v.embedUrl } : {}),
      url: `${SITE_URL}${path}`,
      isFamilyFriendly: false,
      contentRating: "adult",
      keywords: tags.slice(0, 10).join(", ") || undefined,
      interactionStatistic: [
        { "@type": "InteractionCounter", interactionType: { "@type": "WatchAction" }, userInteractionCount: v.views },
        ...(v.likeCount != null ? [{ "@type": "InteractionCounter", interactionType: { "@type": "LikeAction" }, userInteractionCount: v.likeCount }] : []),
      ],
      ...(v.uploader
        ? { author: { "@type": "Person", name: v.uploader.displayName || v.uploader.username, url: `${SITE_URL}${channelHref(v.uploader.username)}` } }
        : {}),
      publisher: { "@type": "Organization", name: "UZEED", logo: { "@type": "ImageObject", url: `${SITE_URL}/brand/isotipo-new.png` } },
    }] : []),
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Inicio", item: SITE_URL },
        { "@type": "ListItem", position: 2, name: "Videos", item: `${SITE_URL}/videos` },
        ...(v.category ? [{ "@type": "ListItem", position: 3, name: v.category.name, item: `${SITE_URL}/videos/categoria/${v.category.slug}` }] : []),
        { "@type": "ListItem", position: v.category ? 4 : 3, name: v.title, item: `${SITE_URL}${path}` },
      ],
    },
  ];

  return (
    <div className="min-h-screen bg-[#050508] px-3 pb-16 text-white sm:px-6">
      <TubeNav activeCategory={v.category?.slug} />
      <nav aria-label="Ruta" className="mb-3 hidden text-xs text-white/40 sm:block">
        <Link href="/videos" className="hover:text-white">Videos</Link>
        {v.category && (
          <>
            {" › "}
            <Link href={`/videos/categoria/${v.category.slug}`} className="hover:text-white">{v.category.name}</Link>
          </>
        )}
      </nav>

      <div className="grid gap-6 sm:gap-8 xl:grid-cols-[minmax(0,1fr)_380px]">
        <main className="min-w-0">
          {v.status && v.status !== "PUBLISHED" && (
            <p className="mb-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2 text-sm text-amber-200">
              {v.status === "PROCESSING" ? "Tu video se está procesando. Aparecerá en el listado en unos minutos." : "Este video no es público."}
            </p>
          )}
          <VideoPlayer videoId={v.id} title={v.title} videoUrl={v.videoUrl} embedUrl={v.embedUrl} poster={v.thumbnailUrl} />

          <h1 className="mt-3 text-lg font-bold leading-snug sm:mt-4 sm:text-2xl">{v.title}</h1>
          <div className="mt-2 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-white/55 sm:text-sm">
              <span className="inline-flex items-center gap-1.5"><Eye className="h-4 w-4" /> {v.views.toLocaleString("es-CL")} vistas</span>
              {v.durationSec > 0 && <span className="inline-flex items-center gap-1.5"><Clock className="h-4 w-4" /> {formatDuration(v.durationSec)}</span>}
              {v.publishedAt && <time dateTime={v.publishedAt}>{timeAgo(v.publishedAt)}</time>}
            </div>
            <VideoActions
              videoId={v.id}
              canReact={v.source === "uzeed"}
              initialLikes={v.likeCount || 0}
              initialDislikes={v.dislikeCount || 0}
              initialReaction={v.myReaction}
            />
          </div>

          {v.uploader && (
            <div className="mt-5 flex items-center gap-3 rounded-2xl border border-white/[0.07] bg-white/[0.02] p-3">
              <Link href={channelHref(v.uploader.username)} className="flex min-w-0 items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={resolveMediaUrl(v.uploader.avatarUrl) || "/brand/isotipo-new.png"} alt="" width={44} height={44} className="h-11 w-11 rounded-full object-cover" />
                <span className="min-w-0">
                  <span className="flex items-center gap-1 font-semibold">
                    {v.uploader.displayName || v.uploader.username}
                    {v.uploader.isVerified && <BadgeCheck className="h-4 w-4 text-sky-400" aria-label="Verificada" />}
                  </span>
                  <span className="block text-xs text-white/45">{v.uploaderVideoCount ? `${v.uploaderVideoCount} videos` : `@${v.uploader.username}`}</span>
                </span>
              </Link>
              <Link href={channelHref(v.uploader.username)} className="ml-auto rounded-xl bg-white/[0.06] px-3 py-2 text-xs font-semibold hover:bg-white/10">
                Ver canal
              </Link>
            </div>
          )}

          {v.description && <p className="mt-4 whitespace-pre-line text-sm leading-relaxed text-white/70">{v.description}</p>}

          {tags.length > 0 && (
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Tag className="h-4 w-4 text-white/35" aria-hidden />
              {tags.slice(0, 15).map((t) => (
                <Link key={t} href={`/videos/buscar?q=${encodeURIComponent(t)}`} className="rounded-full bg-white/[0.06] px-2.5 py-1 text-xs text-white/70 hover:bg-fuchsia-500/20 hover:text-white">
                  {t}
                </Link>
              ))}
            </div>
          )}
        </main>

        <aside aria-label="Videos relacionados" className="min-w-0 border-t border-white/[0.06] pt-5 xl:border-0 xl:pt-0">
          <h2 className="mb-4 text-base font-bold">Videos relacionados</h2>
          <div className="grid grid-cols-1 gap-5 min-[420px]:grid-cols-2 xl:grid-cols-1">
            {data.related.map((r) => (
              <VideoCard key={r.id} video={r} />
            ))}
          </div>
        </aside>
      </div>
      <AlbumRail
        albums={(albums?.albums || []).slice(0, 14)}
        title="Álbumes de fotos relacionados"
        href={v.category ? `/fotos/categoria/${v.category.slug}` : "/fotos"}
      />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(ld) }} />
    </div>
  );
}
