/**
 * Proveedores externos de videos para UZEED Videos.
 *
 * Los videos externos NO se guardan en la base: se piden a la API del
 * proveedor, se normalizan a `TubeItem` y se cachean unos minutos en memoria.
 * Se reproducen con el embed oficial del proveedor (iframe).
 *
 * Orden de preferencia: TUBE_PROVIDERS="pornhub,eporner" (por defecto). Si el
 * primero falla o no responde, se usa el siguiente; "none" apaga los externos
 * y el listado muestra sólo lo subido en UZEED.
 *
 * Para sumar otro proveedor basta con implementar `TubeProvider` y agregarlo
 * a PROVIDERS.
 */

import { TUBE_CATEGORIES, type TubeCategory } from "./categories";

export type TubeSort = "recientes" | "populares" | "mejor-valorados";

export type TubeUploader = {
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
  isVerified: boolean;
};

export type TubeItem = {
  /** uuid (subido en UZEED) o "<prefijo>-<id del proveedor>" (externo). */
  id: string;
  source: "uzeed" | "external";
  provider: string;
  title: string;
  thumbnailUrl: string | null;
  /** Miniaturas extra para la vista previa al pasar el mouse. */
  previewThumbs: string[];
  durationSec: number;
  views: number;
  /** 0–100 */
  rating: number | null;
  publishedAt: string | null;
  tags: string[];
  uploader: TubeUploader | null;
};

export type TubeExternalDetail = TubeItem & {
  embedUrl: string;
  categories: string[];
};

export type SearchParams = {
  q?: string;
  category?: TubeCategory | null;
  sort: TubeSort;
  page: number;
  perPage: number;
};

export interface TubeProvider {
  /** Prefijo de los ids públicos, ej. "ph". */
  prefix: string;
  name: string;
  search(params: SearchParams): Promise<TubeItem[]>;
  getById(providerId: string): Promise<TubeExternalDetail | null>;
}

const FETCH_TIMEOUT_MS = 8000;

async function fetchJson(url: string): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; UzeedVideos/1.0)" },
    });
    if (!res.ok) throw new Error(`UPSTREAM_${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function toInt(v: unknown): number {
  const n = Number(String(v ?? "").replace(/[^\d.]/g, ""));
  return Number.isFinite(n) ? Math.round(n) : 0;
}

/** "1:02:03" | "11:34" → segundos */
function parseDuration(v: unknown): number {
  const parts = String(v ?? "").split(":").map((p) => Number(p));
  if (!parts.length || parts.some((p) => !Number.isFinite(p))) return 0;
  return parts.reduce((acc, p) => acc * 60 + p, 0);
}

function toIsoDate(v: unknown): string | null {
  if (!v) return null;
  // Las APIs entregan "YYYY-MM-DD HH:mm:ss" sin zona.
  const d = new Date(String(v).replace(" ", "T") + "Z");
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

// ── Pornhub (API pública de webmasters) ─────────────────────────────────────

const PH_BASE = "https://www.pornhub.com/webmasters";

const PH_ORDER: Record<TubeSort, { ordering: string; period?: string }> = {
  recientes: { ordering: "newest" },
  populares: { ordering: "mostviewed", period: "weekly" },
  "mejor-valorados": { ordering: "rating", period: "monthly" },
};

function mapPornhub(v: any): TubeExternalDetail | null {
  const id = String(v?.video_id || "").trim();
  if (!id || !/^[a-zA-Z0-9]+$/.test(id)) return null;
  const thumbs: string[] = Array.isArray(v.thumbs) ? v.thumbs.map((t: any) => String(t?.src || "")).filter(Boolean) : [];
  return {
    id: `ph-${id}`,
    source: "external",
    provider: "pornhub",
    title: decodeEntities(String(v.title || "").trim()) || "Video",
    thumbnailUrl: String(v.default_thumb || v.thumb || thumbs[0] || "") || null,
    previewThumbs: thumbs.slice(0, 8),
    durationSec: parseDuration(v.duration),
    views: toInt(v.views),
    rating: v.rating != null ? Math.max(0, Math.min(100, Math.round(Number(v.rating)))) : null,
    publishedAt: toIsoDate(v.publish_date),
    tags: Array.isArray(v.tags) ? v.tags.map((t: any) => String(t?.tag_name || "")).filter(Boolean).slice(0, 20) : [],
    uploader: null,
    embedUrl: `https://www.pornhub.com/embed/${id}`,
    categories: Array.isArray(v.categories) ? v.categories.map((c: any) => String(c?.category || "")).filter(Boolean) : [],
  };
}

const pornhubProvider: TubeProvider = {
  prefix: "ph",
  name: "pornhub",
  async search({ q, category, sort, page }) {
    const params = new URLSearchParams();
    const order = PH_ORDER[sort];
    params.set("ordering", order.ordering);
    if (order.period) params.set("period", order.period);
    params.set("page", String(page));
    params.set("thumbsize", "large_hd");
    if (q) params.set("search", q);
    if (category?.ph) params.set("category", category.ph);
    // Sin búsqueda ni categoría, la API exige algún criterio: se usa el
    // público por defecto del sitio.
    if (!q && !category) params.set("search", "latina");
    const data = await fetchJson(`${PH_BASE}/search?${params.toString()}`);
    const list: any[] = Array.isArray(data?.videos) ? data.videos : [];
    // Las categorías de Pornhub mezclan contenido gay y trans (y el campo
    // `segment` no siempre lo refleja): se mira la lista de categorías de
    // cada video y sólo la sección "trans" muestra contenido trans.
    const wantsTrans = category?.slug === "trans";
    return list
      .filter((v) => {
        const cats: string[] = Array.isArray(v?.categories) ? v.categories.map((c: any) => String(c?.category || "")) : [];
        if (String(v?.segment || "") === "gay" || cats.some((c) => c === "gay" || c.endsWith("-gay"))) return false;
        const isTrans = cats.some((c) => c === "transgender" || c.startsWith("trans-"));
        return wantsTrans ? isTrans : !isTrans;
      })
      .map(mapPornhub)
      .filter(Boolean) as TubeItem[];
  },
  async getById(providerId) {
    if (!/^[a-zA-Z0-9]{5,32}$/.test(providerId)) return null;
    const data = await fetchJson(`${PH_BASE}/video_by_id?id=${encodeURIComponent(providerId)}&thumbsize=large_hd`);
    return mapPornhub(data?.video);
  },
};

// ── Eporner (respaldo) ──────────────────────────────────────────────────────

const EP_BASE = "https://www.eporner.com/api/v2/video";

const EP_ORDER: Record<TubeSort, string> = {
  recientes: "latest",
  populares: "top-weekly",
  "mejor-valorados": "top-rated",
};

function mapEporner(v: any): TubeExternalDetail | null {
  const id = String(v?.id || "").trim();
  if (!id || !/^[a-zA-Z0-9]+$/.test(id)) return null;
  const thumbs: string[] = Array.isArray(v.thumbs) ? v.thumbs.map((t: any) => String(t?.src || "")).filter(Boolean) : [];
  const rate = Number(v.rate);
  return {
    id: `ep-${id}`,
    source: "external",
    provider: "eporner",
    title: decodeEntities(String(v.title || "").trim()) || "Video",
    thumbnailUrl: String(v.default_thumb?.src || thumbs[0] || "") || null,
    previewThumbs: thumbs.slice(0, 8),
    durationSec: toInt(v.length_sec),
    views: toInt(v.views),
    rating: Number.isFinite(rate) ? Math.round((rate / 5) * 100) : null,
    publishedAt: toIsoDate(v.added),
    tags: String(v.keywords || "").split(",").map((t) => t.trim()).filter(Boolean).slice(0, 20),
    uploader: null,
    embedUrl: `https://www.eporner.com/embed/${id}/`,
    categories: [],
  };
}

const epornerProvider: TubeProvider = {
  prefix: "ep",
  name: "eporner",
  async search({ q, category, sort, page, perPage }) {
    const params = new URLSearchParams({
      query: [q, category?.ep].filter(Boolean).join(" ") || "all",
      per_page: String(perPage),
      page: String(page),
      thumbsize: "big",
      order: EP_ORDER[sort],
      gay: "0",
      lq: "1",
      format: "json",
    });
    const data = await fetchJson(`${EP_BASE}/search/?${params.toString()}`);
    const list: any[] = Array.isArray(data?.videos) ? data.videos : [];
    return list.map(mapEporner).filter(Boolean) as TubeItem[];
  },
  async getById(providerId) {
    if (!/^[a-zA-Z0-9]{5,32}$/.test(providerId)) return null;
    const data = await fetchJson(`${EP_BASE}/id/?id=${encodeURIComponent(providerId)}&thumbsize=big&format=json`);
    return mapEporner(data);
  },
};

// ── Registro + caché ────────────────────────────────────────────────────────

const PROVIDERS: Record<string, TubeProvider> = {
  pornhub: pornhubProvider,
  eporner: epornerProvider,
};

function activeProviders(): TubeProvider[] {
  const raw = (process.env.TUBE_PROVIDERS || "pornhub,eporner").toLowerCase();
  if (raw.trim() === "none") return [];
  return raw
    .split(",")
    .map((s) => PROVIDERS[s.trim()])
    .filter(Boolean);
}

const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX = 600;
const cache = new Map<string, { at: number; value: unknown }>();

async function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value as T;
  const value = await load();
  if (cache.size >= CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  cache.set(key, { at: Date.now(), value });
  return value;
}

/** Busca en el primer proveedor que responda. Nunca lanza: sin externos, []. */
export async function searchExternal(params: SearchParams): Promise<TubeItem[]> {
  for (const provider of activeProviders()) {
    const key = `s:${provider.name}:${params.q || ""}:${params.category?.slug || ""}:${params.sort}:${params.page}`;
    try {
      const items = await cached(key, () => provider.search(params));
      if (items.length) return items.slice(0, params.perPage);
    } catch (err) {
      console.warn(`[tube] ${provider.name} search failed:`, (err as Error).message);
    }
  }
  return [];
}

/** Detalle de un video externo a partir de su id público ("ph-xxxx"). */
export async function getExternalById(publicId: string): Promise<TubeExternalDetail | null> {
  const match = /^([a-z]{2})-([a-zA-Z0-9]+)$/.exec(publicId);
  if (!match) return null;
  const provider = Object.values(PROVIDERS).find((p) => p.prefix === match[1]);
  if (!provider) return null;
  try {
    return await cached(`v:${publicId}`, () => provider.getById(match[2]));
  } catch (err) {
    console.warn(`[tube] ${provider.name} getById failed:`, (err as Error).message);
    return null;
  }
}

export function isExternalId(id: string): boolean {
  return /^[a-z]{2}-[a-zA-Z0-9]+$/.test(id);
}

export { TUBE_CATEGORIES };
