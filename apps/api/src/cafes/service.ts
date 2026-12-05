import { Prisma } from "@prisma/client";
import { prisma } from "../db";
import { type GooglePhoto, type GoogleReview, placeDetails, placesConfigured } from "./places";

export const COMUNA_RE = /^[a-z0-9-]{2,40}$/;

export function slugify(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " y ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

/** Slug único: nombre, y si choca, nombre-comuna, nombre-comuna-2... */
export async function uniqueSlug(name: string, comuna: string, exceptId?: string): Promise<string> {
  const base = slugify(name) || "cafe";
  const candidates = [base, `${base}-${comuna}`];
  for (let i = 2; i < 50; i++) candidates.push(`${base}-${comuna}-${i}`);
  for (const c of candidates) {
    const hit = await prisma.cafe.findUnique({ where: { slug: c }, select: { id: true } });
    if (!hit || hit.id === exceptId) return c;
  }
  return `${base}-${Date.now().toString(36)}`;
}

/** Campos que vienen de Google (se reescriben en cada refresco). */
export async function googleFields(placeId: string) {
  const d = await placeDetails(placeId);
  return {
    details: d,
    data: {
      googlePlaceId: d.placeId,
      googleRating: d.rating,
      googleRatingCount: d.ratingCount,
      googleReviews: d.reviews as unknown as Prisma.InputJsonValue,
      googlePhotos: d.photos as unknown as Prisma.InputJsonValue,
      googleMapsUri: d.mapsUri,
      openingHours: (d.openingHours ?? Prisma.JsonNull) as Prisma.InputJsonValue,
      googleSyncedAt: new Date(),
    },
  };
}

/** Refresca desde Google sin pisar lo que el admin editó a mano. */
export async function syncCafe(id: string) {
  const cafe = await prisma.cafe.findUnique({ where: { id } });
  if (!cafe?.googlePlaceId) return null;
  const { details, data } = await googleFields(cafe.googlePlaceId);
  return prisma.cafe.update({
    where: { id },
    data: {
      ...data,
      // Sólo completa lo que esté vacío.
      phone: cafe.phone || details.phone,
      websiteUrl: cafe.websiteUrl || details.websiteUri,
      latitude: cafe.latitude ?? details.latitude,
      longitude: cafe.longitude ?? details.longitude,
      // Si Google dice que cerró para siempre, se despublica (la ficha queda guardada).
      ...(details.businessStatus === "CLOSED_PERMANENTLY" ? { isPublished: false } : {}),
    },
  });
}

let syncRunning = false;
/**
 * Refresco mensual (Google permite guardar estos datos hasta 30 días). Corre a
 * diario en el worker y toma los que tienen más de 25 días.
 */
export async function syncStaleCafes(limit = 40) {
  if (!placesConfigured() || syncRunning) return;
  syncRunning = true;
  try {
    const stale = await prisma.cafe.findMany({
      where: {
        googlePlaceId: { not: null },
        OR: [{ googleSyncedAt: null }, { googleSyncedAt: { lt: new Date(Date.now() - 25 * 24 * 60 * 60 * 1000) } }],
      },
      select: { id: true, name: true },
      orderBy: { googleSyncedAt: { sort: "asc", nulls: "first" } },
      take: limit,
    });
    for (const c of stale) {
      await syncCafe(c.id).catch((err) => console.error(`[cafes] sync ${c.name} failed:`, err?.message || err));
    }
    if (stale.length) console.log(`[cafes] refrescados ${stale.length} cafés desde Google`);
  } finally {
    syncRunning = false;
  }
}

/* ── Vistas públicas ── */

const PUBLIC_API = (process.env.API_URL || process.env.PUBLIC_API_URL || "https://api.uzeed.cl").replace(/\/$/, "");

export function photoProxyUrl(cafeId: string, index: number, width = 800) {
  return `${PUBLIC_API}/cafes/photo/${cafeId}/${index}?w=${width}`;
}

type CafeRow = Prisma.CafeGetPayload<{}>;

export function photoList(c: CafeRow) {
  const own = (c.photos || []).map((url) => ({ url, thumb: url, source: "uzeed" as const, attributions: [] as GooglePhoto["attributions"] }));
  const google = ((c.googlePhotos as unknown as GooglePhoto[] | null) || []).map((p, i) => ({
    url: photoProxyUrl(c.id, i, 1200),
    thumb: photoProxyUrl(c.id, i, 480),
    source: "google" as const,
    attributions: p.attributions || [],
  }));
  return [...own, ...google];
}

export function cardView(c: CafeRow, uzeed: { avg: number | null; count: number }) {
  const photos = photoList(c);
  return {
    id: c.id,
    slug: c.slug,
    name: c.name,
    comuna: c.comuna,
    address: c.address,
    latitude: c.latitude,
    longitude: c.longitude,
    cover: photos[0]?.thumb ?? null,
    coverSource: photos[0]?.source ?? null,
    googleRating: c.googleRating,
    googleRatingCount: c.googleRatingCount,
    rating: uzeed.avg,
    ratingCount: uzeed.count,
    hasHours: Array.isArray(c.openingHours) && (c.openingHours as unknown[]).length > 0,
    updatedAt: c.updatedAt,
  };
}

export async function uzeedRatings(ids: string[]) {
  const map = new Map<string, { avg: number | null; count: number }>();
  if (!ids.length) return map;
  const rows = await prisma.cafeReview.groupBy({
    by: ["cafeId"],
    where: { cafeId: { in: ids } },
    _avg: { stars: true },
    _count: { _all: true },
  });
  for (const r of rows) map.set(r.cafeId, { avg: r._avg.stars ? Math.round(r._avg.stars * 10) / 10 : null, count: r._count._all });
  return map;
}

export function detailView(c: CafeRow) {
  return {
    id: c.id,
    slug: c.slug,
    name: c.name,
    comuna: c.comuna,
    address: c.address,
    phone: c.phone,
    websiteUrl: c.websiteUrl,
    description: c.description,
    latitude: c.latitude,
    longitude: c.longitude,
    photos: photoList(c),
    googlePlaceId: c.googlePlaceId,
    googleRating: c.googleRating,
    googleRatingCount: c.googleRatingCount,
    googleReviews: ((c.googleReviews as unknown as GoogleReview[] | null) || []).filter((r) => r.text || r.rating),
    googleMapsUri: c.googleMapsUri,
    openingHours: (c.openingHours as unknown as string[] | null) || null,
    googleSyncedAt: c.googleSyncedAt,
    updatedAt: c.updatedAt,
  };
}
