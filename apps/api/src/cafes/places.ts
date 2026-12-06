/**
 * Cliente mínimo de Google Places API (New).
 *
 * Términos de Google que este módulo respeta:
 * - El place_id se guarda para siempre; rating, reseñas, horario y nombres de
 *   foto son caché y se refrescan antes de 30 días (ver syncStaleCafes).
 * - Las fotos no se copian a nuestro disco: /cafes/photo redirige a la URL que
 *   entrega Google en el momento.
 * - Reseñas y fotos se muestran con su autor y la marca "Google".
 *
 * La clave va en GOOGLE_PLACES_API_KEY (Coolify). Sin clave, todo responde
 * PLACES_NOT_CONFIGURED y el resto de la sección sigue funcionando con los
 * datos ya guardados.
 */

const BASE = (process.env.GOOGLE_PLACES_BASE_URL || "https://places.googleapis.com/v1").replace(/\/$/, "");

export class PlacesError extends Error {
  constructor(public code: string, message: string, public status = 502) {
    super(message);
  }
}

function apiKey(): string {
  const key = process.env.GOOGLE_PLACES_API_KEY || "";
  if (!key) throw new PlacesError("PLACES_NOT_CONFIGURED", "Falta GOOGLE_PLACES_API_KEY en el servidor.", 503);
  return key;
}

export function placesConfigured(): boolean {
  return Boolean(process.env.GOOGLE_PLACES_API_KEY);
}

async function call<T>(path: string, init: { method?: string; body?: unknown; fieldMask?: string } = {}): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(`${BASE}${path}`, {
      method: init.method || "GET",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": apiKey(),
        ...(init.fieldMask ? { "X-Goog-FieldMask": init.fieldMask } : {}),
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
    });
    const text = await res.text();
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      /* respuesta no JSON */
    }
    if (!res.ok) {
      const msg = json?.error?.message || `HTTP ${res.status}`;
      throw new PlacesError("PLACES_ERROR", `Google Places: ${msg}`, res.status === 404 ? 404 : 502);
    }
    return json as T;
  } catch (err: any) {
    if (err instanceof PlacesError) throw err;
    if (err?.name === "AbortError") throw new PlacesError("PLACES_TIMEOUT", "Google Places no respondió a tiempo.");
    throw new PlacesError("PLACES_ERROR", `Google Places: ${err?.message || err}`);
  } finally {
    clearTimeout(timer);
  }
}

/* ── Tipos guardados en la base ── */

export type GoogleReview = {
  author: string;
  authorUri: string | null;
  authorPhoto: string | null;
  rating: number;
  text: string;
  relativeTime: string | null;
  publishTime: string | null;
};

export type GooglePhoto = {
  name: string;
  width: number | null;
  height: number | null;
  attributions: Array<{ name: string; uri: string | null }>;
};

export type PlaceSearchResult = {
  placeId: string;
  name: string;
  address: string;
  latitude: number | null;
  longitude: number | null;
  rating: number | null;
  ratingCount: number | null;
  mapsUri: string | null;
  businessStatus: string | null;
};

export type PlaceDetails = PlaceSearchResult & {
  phone: string | null;
  websiteUri: string | null;
  locality: string | null;
  openingHours: string[] | null;
  reviews: GoogleReview[];
  photos: GooglePhoto[];
};

const SEARCH_MASK = [
  "places.id",
  "places.displayName",
  "places.formattedAddress",
  "places.location",
  "places.rating",
  "places.userRatingCount",
  "places.googleMapsUri",
  "places.businessStatus",
].join(",");

const DETAILS_MASK = [
  "id",
  "displayName",
  "formattedAddress",
  "addressComponents",
  "location",
  "rating",
  "userRatingCount",
  "googleMapsUri",
  "businessStatus",
  "nationalPhoneNumber",
  "websiteUri",
  "regularOpeningHours",
  "reviews",
  "photos",
].join(",");

function mapBasic(p: any): PlaceSearchResult {
  return {
    placeId: String(p.id),
    name: String(p.displayName?.text || ""),
    address: String(p.formattedAddress || ""),
    latitude: typeof p.location?.latitude === "number" ? p.location.latitude : null,
    longitude: typeof p.location?.longitude === "number" ? p.location.longitude : null,
    rating: typeof p.rating === "number" ? p.rating : null,
    ratingCount: typeof p.userRatingCount === "number" ? p.userRatingCount : null,
    mapsUri: p.googleMapsUri ? String(p.googleMapsUri) : null,
    businessStatus: p.businessStatus ? String(p.businessStatus) : null,
  };
}

/** Búsqueda por texto, sesgada a Chile y en español. */
export async function searchPlaces(query: string): Promise<PlaceSearchResult[]> {
  const out = await call<{ places?: any[] }>("/places:searchText", {
    method: "POST",
    fieldMask: SEARCH_MASK,
    body: { textQuery: query, languageCode: "es", regionCode: "CL", pageSize: 20 },
  });
  return (out.places || []).map(mapBasic);
}

export async function placeDetails(placeId: string): Promise<PlaceDetails> {
  if (!/^[A-Za-z0-9_-]{10,300}$/.test(placeId)) throw new PlacesError("INVALID_PLACE_ID", "place_id inválido.", 400);
  const p = await call<any>(`/places/${encodeURIComponent(placeId)}?languageCode=es&regionCode=CL`, { fieldMask: DETAILS_MASK });
  const comps: any[] = Array.isArray(p.addressComponents) ? p.addressComponents : [];
  const pick = (type: string) => comps.find((c) => Array.isArray(c.types) && c.types.includes(type))?.longText || null;
  return {
    ...mapBasic(p),
    phone: p.nationalPhoneNumber ? String(p.nationalPhoneNumber) : null,
    websiteUri: p.websiteUri ? String(p.websiteUri) : null,
    // En Chile la comuna viene como locality o administrative_area_level_3.
    locality: pick("administrative_area_level_3") || pick("locality"),
    openingHours: Array.isArray(p.regularOpeningHours?.weekdayDescriptions)
      ? p.regularOpeningHours.weekdayDescriptions.map(String)
      : null,
    reviews: (Array.isArray(p.reviews) ? p.reviews : []).slice(0, 5).map((r: any) => ({
      author: String(r.authorAttribution?.displayName || "Usuario de Google"),
      authorUri: r.authorAttribution?.uri ? String(r.authorAttribution.uri) : null,
      authorPhoto: r.authorAttribution?.photoUri ? String(r.authorAttribution.photoUri) : null,
      rating: Number(r.rating) || 0,
      text: String(r.text?.text || r.originalText?.text || ""),
      relativeTime: r.relativePublishTimeDescription ? String(r.relativePublishTimeDescription) : null,
      publishTime: r.publishTime ? String(r.publishTime) : null,
    })),
    photos: (Array.isArray(p.photos) ? p.photos : []).slice(0, 10).map((ph: any) => ({
      name: String(ph.name),
      width: Number(ph.widthPx) || null,
      height: Number(ph.heightPx) || null,
      attributions: (Array.isArray(ph.authorAttributions) ? ph.authorAttributions : []).map((a: any) => ({
        name: String(a.displayName || ""),
        uri: a.uri ? String(a.uri) : null,
      })),
    })),
  };
}

/* URL temporal de una foto. Se memoriza unas horas para no pagar una llamada
   por cada visita (Cloudflare además cachea la redirección). */
const photoCache = new Map<string, { uri: string; until: number }>();
const PHOTO_TTL_MS = 6 * 60 * 60 * 1000;

export async function photoUri(photoName: string, maxWidth: number): Promise<string> {
  if (!/^places\/[A-Za-z0-9_-]+\/photos\/[A-Za-z0-9_-]+$/.test(photoName)) {
    throw new PlacesError("INVALID_PHOTO", "Foto inválida.", 400);
  }
  const key = `${photoName}|${maxWidth}`;
  const hit = photoCache.get(key);
  if (hit && hit.until > Date.now()) return hit.uri;
  const out = await call<{ photoUri?: string }>(`/${photoName}/media?maxWidthPx=${maxWidth}&skipHttpRedirect=true`);
  if (!out.photoUri) throw new PlacesError("PLACES_ERROR", "Google no devolvió la foto.");
  if (photoCache.size > 2000) photoCache.clear();
  photoCache.set(key, { uri: out.photoUri, until: Date.now() + PHOTO_TTL_MS });
  return out.photoUri;
}
