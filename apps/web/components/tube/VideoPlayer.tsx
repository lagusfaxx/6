"use client";

import { useEffect, useRef } from "react";
import { getApiBase, resolveMediaUrl } from "../../lib/api";

/** Segundos de reproducción antes de contar la vista (como los tubes grandes). */
const VIEW_AFTER_SEC = 5;

export default function VideoPlayer({
  videoId,
  title,
  videoUrl,
  embedUrl,
  poster,
}: {
  videoId: string;
  title: string;
  videoUrl: string | null;
  embedUrl: string | null;
  poster: string | null;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const counted = useRef(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || !videoUrl) return;
    let watched = 0;
    let last = 0;
    const onTime = () => {
      const t = el.currentTime;
      if (t > last && t - last < 2) watched += t - last;
      last = t;
      if (!counted.current && watched >= VIEW_AFTER_SEC) {
        counted.current = true;
        fetch(`${getApiBase()}/tube/videos/${encodeURIComponent(videoId)}/view`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: "{}",
          keepalive: true,
        }).catch(() => undefined);
      }
    };
    el.addEventListener("timeupdate", onTime);
    return () => el.removeEventListener("timeupdate", onTime);
  }, [videoId, videoUrl]);

  return (
    <div className="relative -mx-3 aspect-video overflow-hidden bg-black sm:mx-0 sm:rounded-2xl sm:ring-1 sm:ring-white/[0.07]">
      {videoUrl ? (
        <video
          ref={ref}
          src={resolveMediaUrl(videoUrl) || undefined}
          poster={resolveMediaUrl(poster) || undefined}
          controls
          playsInline
          preload="metadata"
          controlsList="nodownload"
          onContextMenu={(e) => e.preventDefault()}
          className="h-full w-full"
          aria-label={title}
        />
      ) : embedUrl ? (
        <iframe
          src={embedUrl}
          title={title}
          className="absolute inset-0 h-full w-full"
          allow="autoplay; fullscreen; picture-in-picture"
          allowFullScreen
          referrerPolicy="no-referrer-when-downgrade"
          loading="eager"
        />
      ) : (
        <div className="flex h-full items-center justify-center text-sm text-white/50">Video no disponible</div>
      )}
    </div>
  );
}
