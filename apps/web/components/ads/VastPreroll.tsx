"use client";

import { useEffect, useRef, useState } from "react";
import { ExternalLink, Loader2, SkipForward, Volume2, VolumeX } from "lucide-react";
import { loadVast, ping, vastTagUrl, type VastAd, type VastEvent } from "../../lib/vast";

/**
 * Anuncio de video antes del contenido (ExoClick In-Stream / VAST).
 *
 * - Se puede saltar a los `skipAfter` segundos (3 por defecto).
 * - Tocar el video abre al anunciante en otra pestaña y pausa el anuncio.
 * - Sin anuncio, con error o si no arranca en 6 s: sigue directo al video.
 * - Registra impresión, cuartiles, completo, salto y clic (lo que ExoClick
 *   usa para contar y pagar).
 */
export default function VastPreroll({ zoneId, skipAfter = 3, onDone }: { zoneId: string; skipAfter?: number; onDone: () => void }) {
  const [ad, setAd] = useState<VastAd | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [muted, setMuted] = useState(false);
  const [started, setStarted] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const done = useRef(false);
  const fired = useRef(new Set<VastEvent | "impression">());
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  const finish = () => {
    if (done.current) return;
    done.current = true;
    onDoneRef.current();
  };

  const fire = (ev: VastEvent) => {
    if (!ad || fired.current.has(ev)) return;
    fired.current.add(ev);
    ping(ad.events[ev]);
  };

  useEffect(() => {
    let alive = true;
    loadVast(vastTagUrl(zoneId)).then((v) => {
      if (!alive) return;
      if (!v) finish();
      else setAd(v);
    });
    // Si en 6 s no partió, no se hace esperar a nadie.
    const t = setTimeout(() => {
      if (!fired.current.has("impression")) finish();
    }, 6000);
    return () => {
      alive = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoneId]);

  /* Reproducir con sonido (venimos de un toque); si el navegador no deja, en silencio. */
  useEffect(() => {
    const el = videoRef.current;
    if (!ad || !el) return;
    el.muted = false;
    el.play().catch(() => {
      el.muted = true;
      setMuted(true);
      el.play().catch(() => finish());
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ad]);

  const onTime = () => {
    const el = videoRef.current;
    if (!el || !ad) return;
    setElapsed(el.currentTime);
    const d = el.duration || ad.durationSec || 0;
    if (!d) return;
    const p = el.currentTime / d;
    if (p >= 0.25) fire("firstQuartile");
    if (p >= 0.5) fire("midpoint");
    if (p >= 0.75) fire("thirdQuartile");
  };

  const onPlaying = () => {
    if (!ad || fired.current.has("impression")) return;
    fired.current.add("impression");
    ping(ad.impressions);
    fire("start");
    setStarted(true);
  };

  const openAdvertiser = () => {
    if (!ad?.clickThrough) return;
    ping(ad.clickTracking);
    window.open(ad.clickThrough, "_blank", "noopener");
    videoRef.current?.pause();
  };

  const left = Math.max(0, Math.ceil(skipAfter - elapsed));

  return (
    <div className="relative h-full w-full bg-black">
      {ad && (
        <video
          ref={videoRef}
          src={ad.mediaUrl}
          playsInline
          preload="auto"
          className="h-full w-full cursor-pointer object-contain"
          onPlaying={onPlaying}
          onTimeUpdate={onTime}
          onEnded={() => {
            fire("complete");
            finish();
          }}
          onError={() => {
            ping(ad.errors.map((u) => u.replace(/\[ERRORCODE\]/g, "405")));
            finish();
          }}
          onClick={openAdvertiser}
        />
      )}
      {!started && (
        <div className="absolute inset-0 flex items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-white/60" />
        </div>
      )}

      <span className="pointer-events-none absolute left-2 top-2 rounded bg-black/70 px-2 py-0.5 text-[11px] font-semibold text-white/85">
        Anuncio
      </span>
      {started && (
        <>
          <button
            type="button"
            onClick={() => {
              const el = videoRef.current;
              if (!el) return;
              el.muted = !el.muted;
              setMuted(el.muted);
              fire(el.muted ? "mute" : "unmute");
            }}
            aria-label={muted ? "Activar sonido" : "Silenciar"}
            className="absolute left-2 bottom-3 rounded-full bg-black/70 p-2 text-white"
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
          {ad?.clickThrough && (
            <button type="button" onClick={openAdvertiser} className="absolute right-2 top-2 inline-flex items-center gap-1 rounded bg-black/70 px-2 py-1 text-[11px] font-semibold text-white">
              Visitar <ExternalLink className="h-3 w-3" />
            </button>
          )}
          <button
            type="button"
            disabled={left > 0}
            onClick={() => {
              fire("skip");
              finish();
            }}
            className="absolute bottom-3 right-0 inline-flex items-center gap-2 rounded-l-lg border border-r-0 border-white/25 bg-black/80 px-4 py-2.5 text-sm font-semibold text-white disabled:text-white/70"
          >
            {left > 0 ? `Saltar en ${left}` : (<>Saltar anuncio <SkipForward className="h-4 w-4" /></>)}
          </button>
        </>
      )}
    </div>
  );
}
