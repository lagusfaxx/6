/**
 * Presencia en vivo, sólo en memoria.
 *
 * La web manda una página vista al cambiar de página y, mientras la pestaña
 * está abierta y visible, una señal liviana cada minuto (/analytics/heartbeat).
 * Sin la señal, quien se quedaba más de 5 min en una misma página (un video
 * de Hot, una ficha, el chat) dejaba de contarse aunque siguiera ahí.
 *
 * No se guarda en la base: no ensucia las estadísticas de visitas ni crece.
 * Vive en el proceso de la API (hay uno solo); al reiniciar se vacía y se
 * llena de nuevo en un minuto.
 *
 * Mapa en vivo del panel: cada señal trae, si existe, una ubicación
 * aproximada: el GPS que la persona ya aceptó compartir para ordenar perfiles
 * por cercanía (redondeado a ~100 m), o la ciudad de su conexión según
 * Cloudflare. Tampoco se guarda: se olvida a los 10 minutos sin señal.
 */
import { prisma } from "../db";
import { BOT_UA_PATTERN } from "./statsFilters";

export type GeoSource = "gps" | "perfil" | "ip";
export type PresenceKind = "profesional" | "cliente" | "visitante";

export type Presence = {
  path: string;
  device: string | null;
  logged: boolean;
  at: number;
  userId: string | null;
  lat: number | null;
  lng: number | null;
  geoSource: GeoSource | null;
  city: string | null;
};

const presence = new Map<string, Presence>();
const MAX_ENTRIES = 50_000;
/** Vale como "en vivo" quien dio señal en este lapso (señal cada 60 s + margen). */
export const LIVE_WINDOW_MS = 150_000;
/** El mapa del panel muestra las conexiones de los últimos 10 minutos. */
export const MAP_WINDOW_MS = 10 * 60_000;

const BOT_RE = new RegExp(BOT_UA_PATTERN, "i");

let staffIds = new Set<string>();
let staffLoadedAt = 0;
async function isStaff(userId: string | null | undefined): Promise<boolean> {
  if (!userId) return false;
  if (Date.now() - staffLoadedAt > 10 * 60_000) {
    staffLoadedAt = Date.now();
    const rows = await prisma.user
      .findMany({ where: { role: { in: ["ADMIN", "MODERATOR"] } }, select: { id: true } })
      .catch(() => null);
    if (rows) staffIds = new Set(rows.map((r) => r.id));
  }
  return staffIds.has(userId);
}

function prune(now: number) {
  for (const [k, v] of presence) if (now - v.at > MAP_WINDOW_MS) presence.delete(k);
}

/** Redondeo a 3 decimales (~110 m): suficiente para el mapa, no da la dirección exacta. */
const round3 = (n: number) => Math.round(n * 1000) / 1000;

/** Coordenadas válidas (en Chile o cualquier parte del mundo, no 0,0). */
export function cleanLatLng(lat: unknown, lng: unknown): [number, number] | null {
  const a = Number(lat);
  const b = Number(lng);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  if (Math.abs(a) > 90 || Math.abs(b) > 180 || (a === 0 && b === 0)) return null;
  return [round3(a), round3(b)];
}

/** Ciudad que manda Cloudflare: viene en UTF-8 leída como latin1 ("ViÃ±a del Mar"). */
export function decodeCfCity(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw) return null;
  try {
    return Buffer.from(raw, "latin1").toString("utf8").slice(0, 60);
  } catch {
    return raw.slice(0, 60);
  }
}

/** Ubicación de la conexión según Cloudflare ("Add visitor location headers"). */
export function ipGeoFromHeaders(headers: Record<string, unknown>): { lat: number; lng: number; city: string | null } | null {
  const ll = cleanLatLng(headers["cf-iplatitude"], headers["cf-iplongitude"]);
  if (!ll) return null;
  return { lat: ll[0], lng: ll[1], city: decodeCfCity(headers["cf-ipcity"]) };
}

/** Anota que este visitante está en el sitio ahora (sin bots, equipo ni /admin). */
export async function notePresence(input: {
  key: string | null;
  path: string;
  device: string | null;
  userId: string | null;
  userAgent: string | null;
  /** GPS que la web ya tenía (permiso dado por la persona). */
  gps?: [number, number] | null;
  /** Ubicación de la conexión (Cloudflare). */
  ipGeo?: { lat: number; lng: number; city: string | null } | null;
}): Promise<void> {
  if (!input.key || !input.path || input.path.startsWith("/admin")) return;
  if (input.userAgent && BOT_RE.test(input.userAgent)) return;
  if (await isStaff(input.userId)) return;
  const now = Date.now();
  if (presence.size >= MAX_ENTRIES) prune(now);
  const prev = presence.get(input.key);
  let lat: number | null = null;
  let lng: number | null = null;
  let geoSource: GeoSource | null = null;
  if (input.gps) {
    [lat, lng] = input.gps;
    geoSource = "gps";
  } else if (prev?.geoSource === "gps" && now - prev.at < MAP_WINDOW_MS) {
    // Una página sin GPS (aún no cargaba) no borra el GPS de hace un rato.
    ({ lat, lng, geoSource } = prev);
  } else if (input.ipGeo) {
    lat = input.ipGeo.lat;
    lng = input.ipGeo.lng;
    geoSource = "ip";
  }
  presence.set(input.key, {
    path: input.path.slice(0, 300),
    device: input.device,
    logged: Boolean(input.userId),
    at: now,
    userId: input.userId,
    lat,
    lng,
    geoSource,
    city: input.ipGeo?.city ?? prev?.city ?? null,
  });
}

/** Visitantes con señal en los últimos 2,5 min (contador "en vivo"). */
export function livePresence(): Map<string, Presence> {
  const now = Date.now();
  prune(now);
  const out = new Map<string, Presence>();
  for (const [k, v] of presence) if (now - v.at <= LIVE_WINDOW_MS) out.set(k, v);
  return out;
}

/** Conexiones de los últimos 10 minutos (mapa del panel). */
export function recentPresence(): Map<string, Presence> {
  prune(Date.now());
  return presence;
}
