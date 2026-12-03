"use client";

import { cachedApiFetch, getApiBase } from "./api";
import { isCitySlug } from "./cities";

/**
 * Publicidad directa: banners que compran comercios en /publicidad y que el
 * equipo aprueba. Tienen prioridad sobre ExoClick en su espacio; sin banner
 * vigente, el espacio sigue con ExoClick como siempre.
 */

export type DirectAd = {
  id: string;
  imageUrl: string;
  altText: string;
  slots: string[];
  zones: string[];
};

/** Espacios que aceptan banner directo (todos 300x250, proporción 6:5). */
export const DIRECT_AD_SLOTS = new Set(["listing", "profile", "homeFeed", "homeCamsMobile"]);

const DIRECT_TTL = 2 * 60 * 1000;

export function loadDirectAds(): Promise<DirectAd[]> {
  return cachedApiFetch<{ ads: DirectAd[] }>("/ads/direct", DIRECT_TTL)
    .then((r) => r?.ads || [])
    .catch(() => []);
}

/** Comuna del listado que se está viendo (/escorts/maipu → "maipu"). */
export function currentZone(pathname: string): string | null {
  const m = pathname.match(/^\/(?:escorts|masajistas|hombres|trans)\/([a-z0-9-]+)\/?$/);
  return m && isCitySlug(m[1]) ? m[1] : null;
}

/* Si hay varios banners para el mismo espacio, se turnan entre los espacios
   de la página (el 1.º anuncio del listado muestra uno, el 2.º otro…). */
const turn: Record<string, number> = {};

/**
 * Banner para un espacio. El exclusivo de la comuna va primero; si no hay,
 * los de todo Chile (sin comuna) se turnan.
 */
export function pickDirectAd(ads: DirectAd[], slot: string, zone: string | null): DirectAd | null {
  const forSlot = ads.filter((a) => a.slots.includes(slot));
  const local = zone ? forSlot.filter((a) => a.zones.includes(zone)) : [];
  const national = forSlot.filter((a) => a.zones.length === 0);
  const pool = local.length ? local : national;
  if (!pool.length) return null;
  const key = `${slot}:${zone || ""}`;
  const i = turn[key] ?? Math.floor(Math.random() * pool.length);
  turn[key] = i + 1;
  return pool[i % pool.length];
}

function visitorId(): string {
  try {
    const v = window.localStorage.getItem("uzeed_vid") || "";
    return /^[A-Za-z0-9_-]{8,80}$/.test(v) ? v : "";
  } catch {
    return "";
  }
}

/** Enlace del banner: pasa por la API, que cuenta el click y redirige. */
export function directAdHref(id: string): string {
  const v = visitorId();
  return `${getApiBase()}/ads/c/${id}${v ? `?v=${encodeURIComponent(v)}` : ""}`;
}

/** Cuenta una vista (el banner estuvo al menos medio en pantalla). */
export function trackDirectAdView(id: string) {
  try {
    void fetch(`${getApiBase()}/ads/track`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, vid: visitorId() || undefined }),
      keepalive: true,
      credentials: "omit",
    }).catch(() => {});
  } catch {
    // sin red: no se cuenta
  }
}
