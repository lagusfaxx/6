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
import { assertNotPaused, noteUpstreamStatus, providerKey } from "./upstreamGuard";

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
  /** Palabra que se suma a la búsqueda para sesgar el idioma (ej. "español"). */
  bias?: string;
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
  const key = providerKey(url);
  assertNotPaused(key);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; UzeedVideos/1.0)" },
    });
    if (!res.ok) {
      noteUpstreamStatus(key, res.status);
      throw new Error(`UPSTREAM_${res.status}`);
    }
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
  async search({ q, bias, category, sort, page }) {
    const params = new URLSearchParams();
    const order = PH_ORDER[sort];
    params.set("ordering", order.ordering);
    // Con una búsqueda de texto el periodo semanal/mensual deja muy pocos
    // resultados: se ordena sobre todo el historial.
    const searchText = q || bias;
    if (order.period) params.set("period", searchText && sort !== "recientes" ? "alltime" : order.period);
    params.set("page", String(page));
    params.set("thumbsize", "large_hd");
    if (category?.ph) params.set("category", category.ph);
    // El buscador de Pornhub es por coincidencia de palabras: sumar
    // "español" a una búsqueda vacía o de categoría trae mayoría de títulos
    // en castellano. Si la persona escribió algo, se respeta tal cual.
    const search = q || bias || (!category ? "latina" : "");
    if (search) params.set("search", search);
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
  async search({ q, bias, category, sort, page, perPage }) {
    const params = new URLSearchParams({
      query: [q || bias, category?.ep].filter(Boolean).join(" ") || "all",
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

/* Búsquedas 30 min; el detalle de un video casi no cambia: 24 h (los
   buscadores recorren muchas fichas y cada una pedía el video otra vez). */
const CACHE_TTL_MS = 30 * 60 * 1000;
const DETAIL_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_MAX = 3000;
const cache = new Map<string, { at: number; ttl: number; value: unknown }>();

async function cached<T>(key: string, load: () => Promise<T>, ttl = CACHE_TTL_MS): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < hit.ttl) return hit.value as T;
  const value = await load();
  if (cache.size >= CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  cache.set(key, { at: Date.now(), ttl, value });
  return value;
}

// ── Idioma ──────────────────────────────────────────────────────────────────

/* Detección simple por palabras frecuentes: alcanza para separar títulos en
   castellano de los en inglés sin depender de ningún servicio externo. */
const ES_WORDS = new Set(
  ("de la el los las que y en un una con mi me se por para su sus del al le lo como pero muy mas cuando esta este mientras " +
    "porque sin hasta tu te ya rico rica follando cogiendo culo tetas polla verga pija coño concha esposa novia novio amiga " +
    "hermanastra hermanastro madrastra padrastro vecina vecino caliente cachonda puta follada cogida corrida leche mamada " +
    "chupando chupa follar coger sexo casero casera chilena latina mexicana colombiana argentina peruana venezolana cubana " +
    "jefe jefa primera vez quiere deja dejo hace hizo fue era soy eres estoy nos ella el él gorda flaca rubia morena " +
    "anal duro dura grande grandes pequeña joven madura")
    .split(" "),
);
const EN_WORDS = new Set(
  ("the and with my her his gets got fucked fucks fucking big in on of to is for while she he you your hot cock pussy " +
    "ass tits stepmom stepsister stepbrother wife girlfriend cum huge horny teen babe slut takes gives first time").split(" "),
);

/* Fuera del listado lo que se presenta como filtrado, robado o grabado a
   escondidas: aunque el proveedor lo publique, en UZEED no se muestra nada
   que sugiera contenido sin consentimiento. */
const BLOCKED_TITLE = /\b(filtrad[oa]s?|se filtr[aó]|filtraci[oó]n|leak(ed|s)?|hidden ?cam|c[aá]mara oculta|esp[ií]a(ndo|da)?|spy ?cam|voyeur|upskirt|dormid[oa]|drunk|borrach[oa])\b/i;

/* Nada que sugiera menores de edad, aunque el proveedor diga que son
   actrices adultas: no se muestra en ninguna parte de UZEED. Tampoco
   incesto/familia ni violencia sin consentimiento. Se revisa título y
   etiquetas (en castellano e inglés). Ante la duda, fuera. */
const BLOCKED_MINOR_OR_ABUSE = new RegExp(
  "\\b(" +
    [
      // menores / apariencia infantil
      "ni[ñn]as?", "ni[ñn]itas?", "nenas?", "nenitas?", "menor(es)?", "menor de edad", "colegialas?", "escolar(es)?",
      "uniforme escolar", "secundaria", "liceo", "inocencia", "inocentes?", "infantil", "chiquitas?", "peque[ñn]itas?",
      "school ?girls?", "school ?uniform", "high ?school", "underage", "under ?18", "jail ?bait", "lolit?as?", "loli",
      "little girls?", "young girls?", "tiny girls?", "kids?", "child(ren)?", "minors?", "preteens?", "barely legal",
      "first period", "virgin girl",
      // incesto / familia
      "nietas?", "nietitas?", "abuelos?", "hijas?", "hijitas?", "hijastras?", "sobrinas?", "papito y su", "incesto",
      "incest", "daughters?", "step ?daughters?", "granddaughters?", "grandpa", "niece",
      // sin consentimiento / violencia
      "violad[ao]s?", "violaci[oó]n", "forzad[ao]s?", "a la fuerza", "abusad[ao]s?", "se aprovecha", "drogad[ao]s?",
      "rape[ds]?", "forced", "non ?consensual", "abused?", "drugged", "unconscious", "passed out",
    ].join("|") +
    ")\\b",
  "i",
);

export function isAllowedTitle(title: string, tags: string[] = []): boolean {
  const text = `${title} ${tags.join(" ")}`;
  return !BLOCKED_TITLE.test(text) && !BLOCKED_MINOR_OR_ABUSE.test(text);
}

export function isSpanishTitle(title: string): boolean {
  const lower = title.toLowerCase();
  const words = lower.match(/[a-záéíóúñü]+/g) || [];
  let es = 0;
  let en = 0;
  for (const w of words) {
    if (ES_WORDS.has(w)) es++;
    if (EN_WORDS.has(w)) en++;
  }
  if (/[ñ¿¡]/.test(lower) && es >= 1 && es >= en) return true;
  return es >= 2 && es > en;
}

/** "es" (por defecto): prioriza títulos en castellano. "any": sin filtro. */
function preferredLanguage(): "es" | "any" {
  return (process.env.TUBE_LANGUAGE || "es").toLowerCase() === "any" ? "any" : "es";
}

/** Por cada página del listado se piden varias al proveedor para tener de dónde filtrar. */
const UPSTREAM_PAGES_PER_PAGE = 3;
/** Con al menos esta cantidad en castellano no se rellena con otros idiomas. */
const MIN_SPANISH = 12;

async function searchProvider(provider: TubeProvider, params: SearchParams): Promise<TubeItem[]> {
  const key = (p: number) =>
    `s:${provider.name}:${params.q || ""}:${params.bias || ""}:${params.category?.slug || ""}:${params.sort}:${p}`;
  if (preferredLanguage() === "any") {
    return (await cached(key(params.page), () => provider.search(params))).filter((v) => isAllowedTitle(v.title, v.tags));
  }
  const first = (params.page - 1) * UPSTREAM_PAGES_PER_PAGE + 1;
  const pages = Array.from({ length: UPSTREAM_PAGES_PER_PAGE }, (_, i) => first + i);
  const results = await Promise.allSettled(
    pages.map((p) => cached(key(p), () => provider.search({ ...params, page: p }))),
  );
  const seen = new Set<string>();
  const all: TubeItem[] = [];
  for (const r of results) {
    if (r.status !== "fulfilled") continue;
    for (const item of r.value) {
      if (seen.has(item.id) || !isAllowedTitle(item.title, item.tags)) continue;
      seen.add(item.id);
      all.push(item);
    }
  }
  if (!all.length && results.every((r) => r.status === "rejected")) {
    throw (results[0] as PromiseRejectedResult).reason;
  }
  const spanish = all.filter((v) => isSpanishTitle(v.title));
  if (spanish.length >= MIN_SPANISH) return spanish;
  // Pocos en castellano (categorías de nicho o búsquedas en otro idioma):
  // van primero y se completa con el resto.
  return spanish.concat(all.filter((v) => !isSpanishTitle(v.title)));
}

/** Busca en el primer proveedor que responda. Nunca lanza: sin externos, []. */
export async function searchExternal(params: SearchParams): Promise<TubeItem[]> {
  const withBias: SearchParams = {
    ...params,
    bias: params.q ? undefined : params.bias ?? params.category?.bias ?? (preferredLanguage() === "es" ? "español" : undefined),
  };
  for (const provider of activeProviders()) {
    try {
      const items = await searchProvider(provider, withBias);
      if (items.length) return items.slice(0, params.perPage);
    } catch (err) {
      if ((err as Error).message !== "UPSTREAM_PAUSED") console.warn(`[tube] ${provider.name} search failed:`, (err as Error).message);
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
    return await cached(`v:${publicId}`, () => provider.getById(match[2]), DETAIL_TTL_MS);
  } catch (err) {
    if ((err as Error).message !== "UPSTREAM_PAUSED") console.warn(`[tube] ${provider.name} getById failed:`, (err as Error).message);
    return null;
  }
}

export function isExternalId(id: string): boolean {
  return /^[a-z]{2}-[a-zA-Z0-9]+$/.test(id);
}

export { TUBE_CATEGORIES };
