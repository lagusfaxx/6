import { COMUNAS, distanceKm, getComuna, type Comuna } from "./comunas";

/**
 * Café con piernas: tipos y lectura desde la API en el servidor (Google recibe
 * el HTML completo). Las calificaciones de Google se muestran con su marca,
 * pero nunca van en los datos estructurados: Google no permite marcar como
 * propias reseñas de terceros. El aggregateRating sale sólo de las opiniones
 * de usuarios de UZEED.
 */

export type CafeCard = {
  id: string;
  slug: string;
  name: string;
  comuna: string;
  address: string;
  latitude: number | null;
  longitude: number | null;
  cover: string | null;
  coverSource: "google" | "uzeed" | null;
  googleRating: number | null;
  googleRatingCount: number | null;
  rating: number | null;
  ratingCount: number;
  hasHours: boolean;
  updatedAt: string;
};

export type CafePhoto = {
  url: string;
  thumb: string;
  source: "google" | "uzeed";
  attributions: Array<{ name: string; uri: string | null }>;
};

export type GoogleReview = {
  author: string;
  authorUri: string | null;
  authorPhoto: string | null;
  rating: number;
  text: string;
  relativeTime: string | null;
  publishTime: string | null;
};

export type CafeDetail = {
  id: string;
  slug: string;
  name: string;
  comuna: string;
  address: string;
  phone: string | null;
  websiteUrl: string | null;
  description: string | null;
  latitude: number | null;
  longitude: number | null;
  photos: CafePhoto[];
  googlePlaceId: string | null;
  googleRating: number | null;
  googleRatingCount: number | null;
  googleReviews: GoogleReview[];
  googleMapsUri: string | null;
  openingHours: string[] | null;
  googleSyncedAt: string | null;
  updatedAt: string;
};

export type CafeReview = { id: string; stars: number; comment: string | null; createdAt: string; author: string };

export type CafeDetailResponse = {
  cafe: CafeDetail;
  rating: number | null;
  ratingCount: number;
  reviews: CafeReview[];
};

const SITE = "https://uzeed.cl";
export const CAFES_PATH = "/cafe-con-piernas";

function apiBase() {
  return (process.env.NEXT_PUBLIC_API_URL || process.env.API_URL || "https://api.uzeed.cl").replace(/\/+$/, "");
}

export function siteUrl(path: string) {
  return `${SITE}${path}`;
}

export function cafeHref(c: { slug: string; comuna: string }) {
  return `${CAFES_PATH}/${c.comuna}/${c.slug}`;
}

export function comunaName(slug: string) {
  return getComuna(slug)?.name || slug.replace(/-/g, " ").replace(/\b\w/g, (m) => m.toUpperCase());
}

export async function fetchCafeDirectory(): Promise<CafeCard[]> {
  try {
    const res = await fetch(`${apiBase()}/cafes/directory`, { next: { revalidate: 300 }, headers: { Accept: "application/json" } });
    if (!res.ok) return [];
    const data = (await res.json()) as { cafes?: CafeCard[] };
    return data.cafes || [];
  } catch {
    return [];
  }
}

export async function fetchCafe(slug: string): Promise<CafeDetailResponse | null> {
  if (!/^[a-z0-9-]{1,90}$/.test(slug)) return null;
  try {
    const res = await fetch(`${apiBase()}/cafes/${slug}`, { next: { revalidate: 300 }, headers: { Accept: "application/json" } });
    if (!res.ok) return null;
    return (await res.json()) as CafeDetailResponse;
  } catch {
    return null;
  }
}

/** Cafés de una comuna (o de toda la RM para "santiago") y los cercanos. */
export function cafesForComuna(all: CafeCard[], comuna: Comuna) {
  if (comuna.isMetro) {
    const rm = new Set(COMUNAS.filter((c) => c.region === comuna.region && !c.isMetro).map((c) => c.slug));
    return { inside: all.filter((c) => rm.has(c.comuna)), nearby: [] as Array<CafeCard & { distanceKm: number }> };
  }
  const inside = all.filter((c) => c.comuna === comuna.slug);
  const nearby = all
    .filter((c) => c.comuna !== comuna.slug && c.latitude != null && c.longitude != null)
    .map((c) => ({ ...c, distanceKm: distanceKm(comuna.lat, comuna.lng, c.latitude as number, c.longitude as number) }))
    .filter((c) => c.distanceKm <= 10)
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, 12);
  return { inside, nearby };
}

export function countCafesByComuna(all: CafeCard[]) {
  const counts = new Map<string, number>();
  for (const c of all) counts.set(c.comuna, (counts.get(c.comuna) || 0) + 1);
  return counts;
}

/** Comunas con al menos un café (las únicas que se enlazan y van al sitemap). */
export function comunasWithCafes(all: CafeCard[]) {
  const counts = countCafesByComuna(all);
  return COMUNAS.filter((c) => !c.isMetro && (counts.get(c.slug) || 0) > 0).sort(
    (a, b) => (counts.get(b.slug) || 0) - (counts.get(a.slug) || 0),
  );
}

export function hasRmCafes(all: CafeCard[]) {
  return comunasWithCafes(all).some((c) => c.region === "Región Metropolitana");
}

export function formatRating(n: number) {
  return n.toLocaleString("es-CL", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

/* "lunes: 8:00–20:00" → ["Mo", "08:00", "20:00"] para openingHours de schema.org. */
const DAY_CODES: Record<string, string> = {
  lunes: "Mo", martes: "Tu", miercoles: "We", miércoles: "We", jueves: "Th", viernes: "Fr", sabado: "Sa", sábado: "Sa", domingo: "Su",
};
export function hoursToSchema(lines: string[] | null): string[] {
  if (!lines) return [];
  const out: string[] = [];
  for (const line of lines) {
    const m = line.match(/^([^:]+):\s*(.+)$/);
    if (!m) continue;
    const day = DAY_CODES[m[1].trim().toLowerCase()];
    if (!day) continue;
    for (const range of m[2].split(",")) {
      const t = range.match(/(\d{1,2}):(\d{2})\s*[–-]\s*(\d{1,2}):(\d{2})/);
      if (t) out.push(`${day} ${t[1].padStart(2, "0")}:${t[2]}-${t[3].padStart(2, "0")}:${t[4]}`);
    }
    if (/24 horas/i.test(m[2])) out.push(`${day} 00:00-23:59`);
  }
  return out;
}

export function cafeFaq(place: string, count: number) {
  return [
    {
      q: `¿Qué es un café con piernas?`,
      a: `Es una cafetería chilena atendida por garzonas, nacida en el centro de Santiago en los años 70. Se sirve café, espresso y bebidas en barra; algunos son de vitrinas abiertas y otros de vidrios oscuros. Es un local de consumo de café: no es un servicio sexual.`,
    },
    {
      q: `¿Dónde hay cafés con piernas en ${place}?`,
      a: count
        ? `En UZEED hay ${count} ${count === 1 ? "café con piernas" : "cafés con piernas"} en ${place}, cada uno con dirección, mapa, horario, fotos y calificación. Abre la ficha para ver cómo llegar.`
        : `Aún no hay cafés con piernas publicados en ${place}. Revisa los más cercanos o el listado completo de UZEED.`,
    },
    {
      q: `¿Qué horario tienen los cafés con piernas?`,
      a: `La mayoría abre de lunes a viernes desde la mañana hasta la tarde, y algunos atienden el sábado. Cada ficha muestra el horario actualizado del local.`,
    },
    {
      q: `¿De dónde salen las calificaciones?`,
      a: `Cada ficha muestra la calificación pública del local en Google, con sus reseñas y autores, y por separado las opiniones de usuarios de UZEED. Puedes dejar la tuya con tu cuenta.`,
    },
  ];
}
