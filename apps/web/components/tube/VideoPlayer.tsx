"use client";

import { useEffect, useRef, useState } from "react";
import { Play } from "lucide-react";
import { getApiBase, resolveMediaUrl } from "../../lib/api";
import VastPreroll from "../ads/VastPreroll";
import useAdZone from "../ads/useAdZone";

/** Segundos de reproducción antes de contar la vista (como los tubes grandes). */
const VIEW_AFTER_SEC = 5;

type Phase = "poster" | "ad" | "content";

/* Videos de proveedores externos (Pornhub) traen su propio anuncio: el
   nuestro va sólo en los primeros 3 que la persona abre en la sesión; desde
   el 4.º queda sólo el del proveedor, para no hacer saltar dos anuncios en
   cada video. En los videos subidos a UZEED el nuestro es el único y va
   siempre. */
const EXTERNAL_AD_FIRST = 3;
const EXTERNAL_COUNT_KEY = "uz:extPlays";

function nextExternalPlayShowsAd(): boolean {
  try {
    const n = Number(sessionStorage.getItem(EXTERNAL_COUNT_KEY) || "0") + 1;
    sessionStorage.setItem(EXTERNAL_COUNT_KEY, String(n));
    return n <= EXTERNAL_AD_FIRST;
  } catch {
    return true;
  }
}

/**
 * Reproductor de UZEED Hot. Flujo: portada con ▶ → anuncio previo de
 * ExoClick (si corresponde; se salta a los 3 s) → video. El toque en ▶ es el
 * gesto que permite reproducir el anuncio y el video con sonido.
 */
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
  const [phase, setPhase] = useState<Phase>("poster");
  const { zoneId } = useAdZone("videoPreroll");

  /* Conteo de la vista tras 5 s reales de reproducción (sólo videos propios). */
  useEffect(() => {
    const el = ref.current;
    if (!el || !videoUrl || phase !== "content") return;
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
    el.play().catch(() => undefined);
    return () => el.removeEventListener("timeupdate", onTime);
  }, [videoId, videoUrl, phase]);

  const start = () => {
    const showAd = Boolean(zoneId) && (videoUrl ? true : nextExternalPlayShowsAd());
    setPhase(showAd ? "ad" : "content");
  };
  const posterSrc = resolveMediaUrl(poster);
  const embedSrc = embedUrl ? `${embedUrl}${embedUrl.includes("?") ? "&" : "?"}autoplay=1` : null;

  return (
    <div className="relative -mx-3 aspect-video overflow-hidden bg-black sm:mx-0 sm:rounded-2xl sm:ring-1 sm:ring-white/[0.07]">
      {phase === "poster" && (videoUrl || embedUrl) && (
        <button type="button" onClick={start} className="group absolute inset-0 h-full w-full" aria-label={`Reproducir ${title}`}>
          {posterSrc && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={posterSrc} alt="" className="h-full w-full object-cover" />
          )}
          <span className="absolute inset-0 bg-black/25 transition group-hover:bg-black/10" />
          <span className="absolute left-1/2 top-1/2 grid h-16 w-16 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-gradient-to-br from-fuchsia-500 to-violet-600 shadow-glow-fuchsia transition group-hover:scale-110 sm:h-20 sm:w-20">
            <Play className="ml-1 h-7 w-7 fill-white text-white sm:h-9 sm:w-9" />
          </span>
        </button>
      )}

      {phase === "ad" && zoneId && <VastPreroll zoneId={zoneId} skipAfter={3} onDone={() => setPhase("content")} />}

      {phase === "content" &&
        (videoUrl ? (
          <video
            ref={ref}
            src={resolveMediaUrl(videoUrl) || undefined}
            poster={posterSrc || undefined}
            controls
            playsInline
            autoPlay
            preload="auto"
            controlsList="nodownload"
            onContextMenu={(e) => e.preventDefault()}
            className="h-full w-full"
            aria-label={title}
          />
        ) : embedSrc ? (
          /* sandbox: el reproductor del proveedor corre y reproduce normal,
             pero no puede abrir pestañas ni sacar a la persona de UZEED.
             Sin esto, tocar los bordes negros, el título o el logo abría
             pornhub.com (y una pestaña en blanco de su publicidad).
             allow-scripts + allow-same-origin es seguro aquí porque el
             iframe es de otro dominio: no puede tocar la página de UZEED. */
          <iframe
            src={embedSrc}
            title={title}
            className="absolute inset-0 h-full w-full"
            allow="autoplay; fullscreen; picture-in-picture"
            allowFullScreen
            sandbox="allow-scripts allow-same-origin allow-presentation allow-orientation-lock"
            referrerPolicy="no-referrer-when-downgrade"
          />
        ) : null)}

      {!videoUrl && !embedUrl && <div className="flex h-full items-center justify-center text-sm text-white/50">Video no disponible</div>}
    </div>
  );
}
