"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { BadgeCheck, Eye, ThumbsUp } from "lucide-react";
import { resolveMediaUrl } from "../../lib/api";
import { channelHref, formatDuration, formatViews, timeAgo, videoHref, type TubeItem } from "../../lib/tube";

/**
 * Tarjeta de video estilo "tube". Al pasar el mouse (o mantener el dedo) va
 * rotando las miniaturas de vista previa. El título es un <a> real con el
 * texto completo: es lo que rastrea Google.
 */
export default function VideoCard({ video, priority = false }: { video: TubeItem; priority?: boolean }) {
  const href = videoHref(video);
  const thumbs = video.previewThumbs.length ? video.previewThumbs : [];
  const [frame, setFrame] = useState<number | null>(null);
  const timer = useRef<number | null>(null);

  const start = () => {
    if (thumbs.length < 2 || timer.current) return;
    let i = 0;
    setFrame(0);
    timer.current = window.setInterval(() => {
      i = (i + 1) % thumbs.length;
      setFrame(i);
    }, 650);
  };
  const stop = () => {
    if (timer.current) window.clearInterval(timer.current);
    timer.current = null;
    setFrame(null);
  };
  useEffect(() => stop, []);

  const src = frame !== null ? thumbs[frame] : video.thumbnailUrl;
  const img = resolveMediaUrl(src) || "/brand/isotipo-new.png";

  return (
    <article className="group min-w-0">
      <Link
        href={href}
        data-pop
        className="relative -mx-3 block aspect-video overflow-hidden bg-white/[0.04] min-[480px]:mx-0 min-[480px]:rounded-xl ring-1 ring-white/[0.06] transition group-hover:ring-fuchsia-500/40"
        onMouseEnter={start}
        onMouseLeave={stop}
        onTouchStart={start}
        onTouchEnd={stop}
        aria-label={video.title}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={img}
          alt={video.title}
          width={640}
          height={360}
          loading={priority ? "eager" : "lazy"}
          decoding="async"
          className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
        />
        {video.durationSec > 0 && (
          <span className="absolute bottom-1.5 right-1.5 rounded-md bg-black/80 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-white">
            {formatDuration(video.durationSec)}
          </span>
        )}
        {video.source === "uzeed" && (
          <span className="absolute left-1.5 top-1.5 rounded-md bg-gradient-to-r from-fuchsia-600 to-violet-600 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white shadow-glow-fuchsia">
            UZEED
          </span>
        )}
        <span className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-black/50 to-transparent opacity-0 transition group-hover:opacity-100" />
      </Link>

      <div className="mt-2 flex gap-2.5 px-0.5">
        {video.uploader && (
          <Link href={channelHref(video.uploader.username)} className="shrink-0" aria-label={`Canal de ${video.uploader.displayName || video.uploader.username}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={resolveMediaUrl(video.uploader.avatarUrl) || "/brand/isotipo-new.png"}
              alt=""
              width={32}
              height={32}
              loading="lazy"
              className="h-8 w-8 rounded-full object-cover ring-1 ring-white/10"
            />
          </Link>
        )}
        <div className="min-w-0 flex-1">
          <h3 className="line-clamp-2 text-sm font-medium sm:text-[13px] leading-snug text-white/90 group-hover:text-white">
            <Link href={href} data-pop>{video.title}</Link>
          </h3>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-white/45">
            {video.uploader && (
              <Link href={channelHref(video.uploader.username)} className="inline-flex items-center gap-1 hover:text-fuchsia-300">
                {video.uploader.displayName || video.uploader.username}
                {video.uploader.isVerified && <BadgeCheck className="h-3 w-3 text-sky-400" aria-label="Verificada" />}
              </Link>
            )}
            <span className="inline-flex items-center gap-1">
              <Eye className="h-3 w-3" /> {formatViews(video.views)}
            </span>
            {video.rating != null && (
              <span className="inline-flex items-center gap-1 text-emerald-400/80">
                <ThumbsUp className="h-3 w-3" /> {video.rating}%
              </span>
            )}
            {video.publishedAt && <span>{timeAgo(video.publishedAt)}</span>}
          </div>
        </div>
      </div>
    </article>
  );
}
