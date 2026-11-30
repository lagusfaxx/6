/**
 * Lector mínimo de VAST (2.0–4.x) para el anuncio previo de ExoClick.
 *
 * Sigue los Wrapper hasta 4 niveles juntando las URL de seguimiento de cada
 * uno (impresiones, eventos y clics): ExoClick y los anunciantes las necesitan
 * todas para contar y pagar la vista. Elige un MediaFile MP4 apto para el
 * navegador. Nunca lanza: si algo falla devuelve null y el video sigue.
 */

export type VastEvent = "start" | "firstQuartile" | "midpoint" | "thirdQuartile" | "complete" | "skip" | "pause" | "mute" | "unmute";

export type VastAd = {
  mediaUrl: string;
  durationSec: number | null;
  clickThrough: string | null;
  impressions: string[];
  clickTracking: string[];
  events: Partial<Record<VastEvent, string[]>>;
  errors: string[];
};

const MAX_WRAPPERS = 4;
const TIMEOUT_MS = 6000;

function text(el: Element | null | undefined): string {
  return (el?.textContent || "").trim();
}

function parseDuration(s: string): number | null {
  const m = /^(\d+):(\d+):(\d+(?:\.\d+)?)$/.exec(s.trim());
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
}

async function fetchXml(url: string): Promise<Document | null> {
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal, credentials: "include" });
    if (!res.ok) return null;
    const doc = new DOMParser().parseFromString(await res.text(), "text/xml");
    return doc.querySelector("parsererror") ? null : doc;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

function pickMedia(linear: Element): string | null {
  const files = Array.from(linear.querySelectorAll("MediaFiles > MediaFile"))
    .map((m) => ({ url: text(m), type: (m.getAttribute("type") || "").toLowerCase(), width: Number(m.getAttribute("width")) || 0 }))
    .filter((m) => /^https:\/\//.test(m.url));
  const mp4 = files.filter((m) => m.type === "video/mp4" || /\.mp4(\?|$)/i.test(m.url));
  const pool = mp4.length ? mp4 : files.filter((m) => m.type.startsWith("video/"));
  if (!pool.length) return null;
  // El más cercano a 720 px de ancho: se ve bien y carga rápido en el teléfono.
  pool.sort((a, b) => Math.abs(a.width - 720) - Math.abs(b.width - 720));
  return pool[0].url;
}

export async function loadVast(tagUrl: string): Promise<VastAd | null> {
  const acc: Omit<VastAd, "mediaUrl" | "durationSec" | "clickThrough"> = { impressions: [], clickTracking: [], events: {}, errors: [] };
  let url = tagUrl;
  for (let depth = 0; depth <= MAX_WRAPPERS; depth++) {
    const doc = await fetchXml(url);
    const ad = doc?.querySelector("VAST > Ad");
    if (!doc || !ad) return null;

    const node = ad.querySelector(":scope > InLine") || ad.querySelector(":scope > Wrapper");
    if (!node) return null;
    node.querySelectorAll(":scope > Impression").forEach((i) => text(i) && acc.impressions.push(text(i)));
    node.querySelectorAll(":scope > Error").forEach((e) => text(e) && acc.errors.push(text(e)));
    const linear = node.querySelector("Creatives Creative Linear");
    linear?.querySelectorAll("TrackingEvents > Tracking").forEach((tr) => {
      const ev = tr.getAttribute("event") as VastEvent | null;
      if (ev && text(tr)) (acc.events[ev] ||= []).push(text(tr));
    });
    linear?.querySelectorAll("VideoClicks > ClickTracking").forEach((c) => text(c) && acc.clickTracking.push(text(c)));

    if (node.tagName === "Wrapper") {
      const next = text(node.querySelector("VASTAdTagURI"));
      if (!next) return null;
      url = next;
      continue;
    }

    if (!linear) return null;
    const mediaUrl = pickMedia(linear);
    if (!mediaUrl) return null;
    return {
      ...acc,
      mediaUrl,
      durationSec: parseDuration(text(linear.querySelector("Duration"))),
      clickThrough: text(linear.querySelector("VideoClicks > ClickThrough")) || null,
    };
  }
  return null;
}

/** Dispara píxeles de seguimiento (sin esperar respuesta). */
export function ping(urls: string[] | undefined) {
  for (const u of urls || []) {
    try {
      const img = new Image();
      img.referrerPolicy = "no-referrer-when-downgrade";
      img.src = u.replace(/\[CACHEBUSTING\]/g, String(Date.now()));
    } catch {
      /* nada */
    }
  }
}

/* VAST tag de la zona In-Stream tal como lo entrega el panel de ExoClick:
   https://s.magsrv.com/v1/vast.php?idz=ZONA (ojo: el parámetro es "idz"). */
const VAST_HOST = process.env.NEXT_PUBLIC_EXO_VAST_HOST || "s.magsrv.com";

export function vastTagUrl(zoneId: string): string {
  return `https://${VAST_HOST}/v1/vast.php?idz=${encodeURIComponent(zoneId)}`;
}
