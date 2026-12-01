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
 */
import { prisma } from "../db";
import { BOT_UA_PATTERN } from "./statsFilters";

export type Presence = { path: string; device: string | null; logged: boolean; at: number };

const presence = new Map<string, Presence>();
const MAX_ENTRIES = 50_000;
/** Vale como "en vivo" quien dio señal en este lapso (señal cada 60 s + margen). */
export const LIVE_WINDOW_MS = 150_000;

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
  for (const [k, v] of presence) if (now - v.at > LIVE_WINDOW_MS) presence.delete(k);
}

/** Anota que este visitante está en el sitio ahora (sin bots, equipo ni /admin). */
export async function notePresence(input: {
  key: string | null;
  path: string;
  device: string | null;
  userId: string | null;
  userAgent: string | null;
}): Promise<void> {
  if (!input.key || !input.path || input.path.startsWith("/admin")) return;
  if (input.userAgent && BOT_RE.test(input.userAgent)) return;
  if (await isStaff(input.userId)) return;
  const now = Date.now();
  if (presence.size >= MAX_ENTRIES) prune(now);
  presence.set(input.key, { path: input.path.slice(0, 300), device: input.device, logged: Boolean(input.userId), at: now });
}

/** Visitantes con señal reciente: clave → dónde están. */
export function livePresence(): Map<string, Presence> {
  const now = Date.now();
  prune(now);
  return presence;
}
