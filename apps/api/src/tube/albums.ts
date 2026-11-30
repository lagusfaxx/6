/**
 * Álbumes de fotos de Pornhub (uso autorizado por el dueño de UZEED).
 *
 * No hay API pública para fotos: se leen las páginas públicas de
 * es.pornhub.com (listado, álbum y foto) y se normalizan. Para no cargar su
 * sitio: como mucho 2 peticiones a la vez con una pausa entre ellas, caché
 * en memoria y deduplicación de peticiones en curso. La foto en tamaño
 * completo se pide recién cuando alguien la abre.
 *
 * Si cambian el HTML, los parsers devuelven listas vacías (nunca lanzan al
 * listado): revisar los selectores de este archivo.
 *
 * Apagado con TUBE_ALBUMS_ENABLED=false.
 */

import type { TubeCategory } from "./categories";
import { isAllowedTitle } from "./providers";
import { assertNotPaused, noteUpstreamStatus } from "./upstreamGuard";

const BASE = "https://es.pornhub.com";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
const FETCH_TIMEOUT_MS = 10_000;

export function albumsEnabled(): boolean {
  return (process.env.TUBE_ALBUMS_ENABLED || "true").toLowerCase() !== "false";
}

export type AlbumSort = "recientes" | "populares" | "mejor-valorados";

export type AlbumItem = {
  id: string;
  title: string;
  coverUrl: string | null;
  photoCount: number;
  rating: number | null;
  verified: boolean;
};

export type AlbumPhoto = {
  id: string;
  thumbUrl: string;
  views: number | null;
  rating: number | null;
  /** Foto en tamaño completo cuando el proveedor la da sin otra petición (Eporner). */
  fullUrl?: string;
};

export type AlbumDetail = {
  id: string;
  title: string;
  uploader: { username: string; avatarUrl: string | null; verified: boolean } | null;
  views: number | null;
  rating: number | null;
  votes: number | null;
  tags: string[];
  photos: AlbumPhoto[];
};

export type PhotoDetail = {
  id: string;
  imageUrl: string;
  thumbUrl: string | null;
  prevId: string | null;
  nextId: string | null;
};

// ── HTTP con límite de concurrencia ─────────────────────────────────────────

const MAX_CONCURRENT = 2;
const MIN_GAP_MS = 250;
let active = 0;
let lastStart = 0;
const waiters: Array<() => void> = [];

async function acquire(): Promise<void> {
  if (active >= MAX_CONCURRENT) await new Promise<void>((r) => waiters.push(r));
  active++;
  const wait = lastStart + MIN_GAP_MS - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastStart = Date.now();
}

function release() {
  active--;
  waiters.shift()?.();
}

async function fetchHtml(path: string, base = BASE, key = "pornhub"): Promise<string> {
  assertNotPaused(key);
  await acquire();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(`${base}${path}`, {
      signal: controller.signal,
      headers: { "User-Agent": UA, "Accept-Language": "es-CL,es;q=0.9", Accept: "text/html" },
    });
    if (!res.ok) {
      noteUpstreamStatus(key, res.status);
      throw new Error(`UPSTREAM_${res.status}`);
    }
    return await res.text();
  } finally {
    clearTimeout(timer);
    release();
  }
}

// ── Caché ───────────────────────────────────────────────────────────────────

const cache = new Map<string, { at: number; ttl: number; value: unknown }>();
const inflight = new Map<string, Promise<unknown>>();
const CACHE_MAX = 1500;

async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < hit.ttl) return hit.value as T;
  const running = inflight.get(key);
  if (running) return running as Promise<T>;
  const p = load()
    .then((value) => {
      if (cache.size >= CACHE_MAX) {
        const oldest = cache.keys().next().value;
        if (oldest) cache.delete(oldest);
      }
      cache.set(key, { at: Date.now(), ttl: ttlMs, value });
      return value;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

/* Las portadas del listado traen un token que vence en 24 h: el listado se
   cachea mucho menos que eso. Las fotos (ei.phncdn.com) no vencen. */
/* Cachés largas: los buscadores recorren muchos álbumes y cada visita
   pedía la página a Pornhub (así se llegó al bloqueo 403). Los listados se
   quedan bajo 24 h porque sus portadas traen un token que vence en 24 h. */
const LIST_TTL = 6 * 60 * 60 * 1000;
const ALBUM_TTL = 24 * 60 * 60 * 1000;
const PHOTO_TTL = 24 * 60 * 60 * 1000;
/** Un álbum/foto que falló no se vuelve a pedir en 1 h (evita repetir errores). */
const MISS_TTL = 60 * 60 * 1000;

// ── Parsers ─────────────────────────────────────────────────────────────────

function decode(s: string): string {
  return s
    .replace(/&#0?39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&aacute;/gi, "á")
    .replace(/&eacute;/gi, "é")
    .replace(/&iacute;/gi, "í")
    .replace(/&oacute;/gi, "ó")
    .replace(/&uacute;/gi, "ú")
    .replace(/&ntilde;/gi, "ñ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/\s+/g, " ")
    .trim();
}

function toInt(s: string | undefined | null): number | null {
  if (!s) return null;
  const n = Number(s.replace(/[^\d]/g, ""));
  return Number.isFinite(n) && s.match(/\d/) ? n : null;
}

const SAFE_IMG = /^https:\/\/[a-z0-9.-]+\.phncdn\.com\//i;

function safeImg(url: string | undefined): string | null {
  if (!url) return null;
  const u = decode(url);
  return SAFE_IMG.test(u) ? u : null;
}

/** Cortes por bloque <li class="photoAlbumListContainer" ...> ... </li>. */
function blocks(html: string, idPrefix: string): Array<{ id: string; body: string }> {
  const re = new RegExp(`<li class="photoAlbumListContainer" id="${idPrefix}([0-9_]+)"[^>]*>([\\s\\S]*?)</li>`, "g");
  const out: Array<{ id: string; body: string }> = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) out.push({ id: m[1], body: m[2] });
  return out;
}

export function parseAlbumList(html: string): AlbumItem[] {
  return blocks(html, "albumphoto")
    .map(({ id, body }) => {
      const title = decode(/class="title-album">([^<]*)</.exec(body)?.[1] || /title="([^"]*)"/.exec(body)?.[1] || "");
      return {
        id,
        title: title || "Álbum",
        coverUrl: safeImg(/data-bkg="([^"]+)"/.exec(body)?.[1]),
        photoCount: toInt(/album-photo-counter">([^<]*)</.exec(body)?.[1]) || 0,
        rating: toInt(/album-photo-percentage">([^<]*)</.exec(body)?.[1]),
        verified: /own-album-thumbnail|verificad/i.test(body),
      };
    })
    .filter((a) => /^\d+$/.test(a.id) && a.coverUrl && isAllowedTitle(a.title));
}

export function parseAlbum(html: string, id: string): AlbumDetail | null {
  const title = decode(/<h1 class="photoAlbumTitleV2">([\s\S]*?)<span/.exec(html)?.[1] || "");
  const photos: AlbumPhoto[] = blocks(html, "photo_")
    .map(({ id: compound, body }) => ({
      id: compound.split("_").pop() || "",
      thumbUrl: safeImg(/data-bkg="([^"]+)"/.exec(body)?.[1]) || "",
      views: toInt(/album-views">[\s\S]*?<\/strong>\s*([\d.,]+)/.exec(body)?.[1]),
      rating: toInt(/album-rating">([^<]*)</.exec(body)?.[1]),
    }))
    .filter((p) => /^\d+$/.test(p.id) && p.thumbUrl);
  if (!photos.length) return null;

  const userBlock = /<div id="userNameText">([\s\S]*?)<div id="usernameLinkText">/.exec(html)?.[1] || "";
  const username = decode(/class="[^"]*usernameLink"[^>]*>([^<]+)</.exec(userBlock)?.[1] || "");
  const avatar = safeImg(/<img class="avatar avatarTrigger"\s+src="([^"]+)"/.exec(html)?.[1]);
  const tags = Array.from(html.matchAll(/<div class="tagContainer">\s*<a href="[^"]*">\s*([^<]+?)\s*<\/a>/g))
    .map((m) => decode(m[1]))
    .filter(Boolean)
    .slice(0, 25);

  return {
    id,
    title: title || "Álbum de fotos",
    uploader: username ? { username, avatarUrl: avatar, verified: /verified-icon|verified-user/.test(html) } : null,
    views: toInt(/id="viewsPhotAlbumCounter">([^<]*)</.exec(html)?.[1]),
    rating: toInt(/id="ratingAlbumInfo">\s*<div><span>([^<]*)</.exec(html)?.[1]),
    votes: toInt(/<\/span>\s*\(([\d.,]+) votos?\)/.exec(html)?.[1]),
    tags,
    photos,
  };
}

export function parsePhoto(html: string, id: string): PhotoDetail | null {
  const section = /<div id="photoImageSection">([\s\S]*?)<div class="photoShareSection">/.exec(html)?.[1] || "";
  const imageUrl = safeImg(/<img src="([^"]+)"/.exec(section)?.[1]);
  if (!imageUrl) return null;
  return {
    id,
    imageUrl,
    thumbUrl: safeImg(/property="og:image" content="([^"]+)"/.exec(html)?.[1]),
    prevId: /arrowLeft" href="\/photo\/(\d+)"/.exec(section)?.[1] || null,
    nextId: /arrowRight" href="\/photo\/(\d+)"/.exec(section)?.[1] || null,
  };
}

// ── API del módulo ──────────────────────────────────────────────────────────

const ORDER: Record<AlbumSort, string> = { recientes: "mr", populares: "mv", "mejor-valorados": "tr" };

type ListParams = { q?: string; category?: TubeCategory | null; sort: AlbumSort; page: number };

async function phListAlbums(params: ListParams): Promise<AlbumItem[]> {
  const sp = new URLSearchParams();
  let path = "/albums/female-straight";
  const search = params.q || params.category?.ep || "";
  if (params.category?.slug === "trans") {
    path = "/albums/female-straight-transgender";
  } else if (search) {
    // La búsqueda sólo funciona en esta sección (busca por etiqueta).
    path = "/albums/female-straight-uncategorized";
    sp.set("search", search);
  }
  sp.set("o", ORDER[params.sort]);
  if (params.page > 1) sp.set("page", String(params.page));
  const url = `${path}?${sp.toString()}`;
  try {
    return await cached(`l:${url}`, LIST_TTL, async () => parseAlbumList(await fetchHtml(url)));
  } catch (err) {
    if ((err as Error).message !== "UPSTREAM_PAUSED") console.warn("[tube/albums] list failed:", (err as Error).message);
    return [];
  }
}

async function phGetAlbum(id: string): Promise<AlbumDetail | null> {
  if (!/^\d{1,12}$/.test(id)) return null;
  try {
    return await cached(`a:${id}`, ALBUM_TTL, async () => parseAlbum(await fetchHtml(`/album/${id}`), id));
  } catch (err) {
    if ((err as Error).message !== "UPSTREAM_PAUSED") cache.set(`a:${id}`, { at: Date.now(), ttl: MISS_TTL, value: null });
    if ((err as Error).message !== "UPSTREAM_PAUSED") console.warn("[tube/albums] album failed:", id, (err as Error).message);
    return null;
  }
}

// ── Eporner (galerías de fotos) ─────────────────────────────────────────────
/*
 * Sin API de fotos: se leen sus páginas públicas respetando su robots.txt
 * (permite /pics/, /pics-cat/{cat}/ y su paginación, /search-photos/{q}/ y
 * /gallery/; NO permite most-viewed ni top-rated, así que se ordena por más
 * recientes). Una galería trae todas sus fotos en una sola página y la
 * versión completa sale de la miniatura sin otra petición. Sus imágenes se
 * pueden mostrar desde otros sitios.
 */

const EP_BASE = "https://www.eporner.com";
const EP_IMG = /^https:\/\/static-[a-z0-9-]+\.eporner\.com\//i;
export const EP_PREFIX = "ep-";

/* Nuestras categorías → categorías de fotos de Eporner (o búsqueda). */
const EP_CATEGORY: Record<string, { cat?: string; q?: string }> = {
  latinas: { cat: "latina" },
  chilenas: { q: "chilena" },
  amateur: { cat: "amateur" },
  caseros: { cat: "homemade" },
  "parejas-reales": { cat: "homemade" },
  jovenes: { cat: "teens" },
  maduras: { cat: "mature" },
  milf: { cat: "milf" },
  tetonas: { cat: "big-tits" },
  culonas: { cat: "big-ass" },
  rubias: { cat: "blonde" },
  morenas: { cat: "brunette" },
  pelirrojas: { cat: "redhead" },
  lesbianas: { cat: "lesbians" },
  trios: { cat: "threesome" },
  anal: { cat: "anal" },
  oral: { cat: "blowjob" },
  masajes: { cat: "massage" },
  masturbacion: { cat: "masturbation" },
  squirt: { cat: "squirt" },
  pov: { cat: "pov-porn" },
  webcam: { cat: "webcam" },
  trans: { cat: "shemale" },
  hardcore: { cat: "hardcore" },
  romantico: { cat: "for-women" },
  lenceria: { cat: "lingerie" },
  japonesas: { cat: "japanese" },
  brasilenas: { cat: "latina" },
};

/* Fuera de las secciones que no son trans/gay (las galerías no traen
   categorías, se mira el título). */
const EP_NOT_STRAIGHT = /\b(shemale|she-male|tranny|trans|transgender|ts|ladyboy|gay|femboy|sissy|crossdress\w*)\b/i;

function epImg(url: string | undefined): string | null {
  if (!url) return null;
  const u = decode(url);
  return EP_IMG.test(u) ? u : null;
}

/** Miniatura "…_296x1000.jpg" → foto completa "….jpg". */
function epFull(thumb: string): string {
  return thumb.replace(/_\d+x\d+(\.[a-z]+)$/i, "$1");
}

export function parseEpornerList(html: string, allowTrans: boolean): AlbumItem[] {
  const re = /<div class="mbphoto2"[^>]*>\s*<div class="mbphoto2_galleryico">(\d+)<\/div>\s*<a href="\/gallery\/([A-Za-z0-9]+)\/[^"]*"[^>]*>\s*<img[^>]*src="([^"]+)"[^>]*>\s*<div class="mbtitphoto2">([^<]*)</g;
  const out: AlbumItem[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const title = decode(m[4]) || "Galería";
    const cover = epImg(m[3]);
    if (!cover || !isAllowedTitle(title)) continue;
    if (!allowTrans && EP_NOT_STRAIGHT.test(title)) continue;
    out.push({ id: `${EP_PREFIX}${m[2]}`, title, coverUrl: cover, photoCount: Number(m[1]) || 0, rating: null, verified: false });
  }
  return out;
}

export function parseEpornerGallery(html: string, galleryId: string): AlbumDetail | null {
  const title = decode(/<h1[^>]*>([^<]*)/.exec(html)?.[1] || "") || "Galería de fotos";
  const own = new RegExp(`href="\\/photo\\/([A-Za-z0-9]+)\\/[^"]*"[^>]*>\\s*<img[^>]*src="(https:\\/\\/static-[^"]*\\/${galleryId}\\/[^"]+)"`, "g");
  const photos: AlbumPhoto[] = [];
  const seen = new Set<string>();
  let m: RegExpExecArray | null;
  while ((m = own.exec(html))) {
    const thumb = epImg(m[2]);
    if (!thumb || seen.has(m[1])) continue;
    seen.add(m[1]);
    photos.push({ id: m[1], thumbUrl: thumb, fullUrl: epFull(thumb), views: null, rating: null });
  }
  if (!photos.length) return null;
  const uploader = decode(/class="gallery-uploader"[^>]*>([^<]+)</.exec(html)?.[1] || "");
  const views = toInt(/class="mbvie" title="([\d.,]+) Views"/.exec(html)?.[1]);
  return {
    id: `${EP_PREFIX}${galleryId}`,
    title,
    uploader: uploader ? { username: uploader, avatarUrl: null, verified: false } : null,
    views,
    rating: null,
    votes: null,
    tags: [],
    photos,
  };
}

async function epListAlbums(params: ListParams): Promise<AlbumItem[]> {
  const map = params.category ? EP_CATEGORY[params.category.slug] : undefined;
  const q = (params.q || map?.q || "").trim();
  const cat = !params.q ? map?.cat : undefined;
  let path: string;
  if (q) {
    // La búsqueda sólo admite la primera página (robots.txt).
    if (params.page > 1) return [];
    path = `/search-photos/${encodeURIComponent(q.toLowerCase().replace(/\s+/g, "-"))}/`;
  } else if (cat) {
    path = `/pics-cat/${cat}/${params.page > 1 ? `${params.page}/` : ""}`;
  } else {
    // "Todas": la portada general de Eporner mezcla mucho contenido asiático;
    // para el público de UZEED se parte por latinas.
    path = `/pics-cat/latina/${params.page > 1 ? `${params.page}/` : ""}`;
  }
  const allowTrans = params.category?.slug === "trans";
  return cached(`el:${path}`, LIST_TTL, async () => parseEpornerList(await fetchHtml(path, EP_BASE, "eporner"), allowTrans));
}

async function epGetAlbum(galleryId: string): Promise<AlbumDetail | null> {
  if (!/^[A-Za-z0-9]{6,24}$/.test(galleryId)) return null;
  const key = `ea:${galleryId}`;
  try {
    return await cached(key, ALBUM_TTL, async () => parseEpornerGallery(await fetchHtml(`/gallery/${galleryId}/`, EP_BASE, "eporner"), galleryId));
  } catch (err) {
    if ((err as Error).message !== "UPSTREAM_PAUSED") {
      cache.set(key, { at: Date.now(), ttl: MISS_TTL, value: null });
      console.warn("[tube/albums] eporner gallery failed:", galleryId, (err as Error).message);
    }
    return null;
  }
}

// ── Despacho ────────────────────────────────────────────────────────────────

/** "eporner,pornhub" (por defecto): el primero que entregue resultados. */
function albumProviders(): string[] {
  return (process.env.TUBE_ALBUMS_PROVIDERS || "eporner,pornhub")
    .toLowerCase()
    .split(",")
    .map((x) => x.trim())
    .filter((x) => x === "eporner" || x === "pornhub");
}

export async function listAlbums(params: ListParams): Promise<AlbumItem[]> {
  if (!albumsEnabled()) return [];
  for (const provider of albumProviders()) {
    try {
      const items = provider === "eporner" ? await epListAlbums(params) : await phListAlbums(params);
      if (items.length) return items;
    } catch (err) {
      if ((err as Error).message !== "UPSTREAM_PAUSED") console.warn(`[tube/albums] ${provider} list failed:`, (err as Error).message);
    }
  }
  return [];
}

export async function getAlbum(id: string): Promise<AlbumDetail | null> {
  if (!albumsEnabled()) return null;
  if (id.startsWith(EP_PREFIX)) return epGetAlbum(id.slice(EP_PREFIX.length));
  return phGetAlbum(id);
}

export async function getPhoto(id: string): Promise<PhotoDetail | null> {
  if (!albumsEnabled() || !/^\d{1,12}$/.test(id)) return null;
  try {
    return await cached(`p:${id}`, PHOTO_TTL, async () => parsePhoto(await fetchHtml(`/photo/${id}`), id));
  } catch (err) {
    if ((err as Error).message !== "UPSTREAM_PAUSED") cache.set(`p:${id}`, { at: Date.now(), ttl: MISS_TTL, value: null });
    if ((err as Error).message !== "UPSTREAM_PAUSED") console.warn("[tube/albums] photo failed:", id, (err as Error).message);
    return null;
  }
}


// ── Destacados (promoción de Hot en inicio y listados) ──────────────────────

/* Las portadas del listado de Pornhub vienen en 150x188: en una tarjeta
   grande se ven borrosas. Para los destacados se usa como portada la primera
   foto del álbum en tamaño completo (~575x724). Son pocos álbumes y el
   resultado queda en caché, así que a Pornhub se le piden unas pocas páginas
   cada cierto rato, no por visita. */
export type FeaturedSet = "home" | "listing";

const FEATURED_TTL = 6 * 60 * 60 * 1000;
const FEATURED_COUNT = 12;

export async function featuredAlbums(set: FeaturedSet, find: (slug: string) => TubeCategory | null): Promise<AlbumItem[]> {
  if (!albumsEnabled()) return [];
  return cached(`f:${set}`, FEATURED_TTL, async () => {
    const sources: Array<{ q?: string; category?: TubeCategory | null }> =
      set === "home"
        ? [{ category: find("chilenas") }, { category: find("caseros") }, { category: find("latinas") }]
        : [{ category: find("chilenas") }, { category: find("latinas") }];
    const lists = await Promise.all(sources.map((src) => listAlbums({ ...src, sort: "populares", page: 1 })));
    const seen = new Set<string>();
    const picked: AlbumItem[] = [];
    for (const a of lists.flat()) {
      if (seen.has(a.id)) continue;
      seen.add(a.id);
      picked.push(a);
      if (picked.length >= FEATURED_COUNT) break;
    }
    const withHd = await Promise.all(
      picked.map(async (a) => {
        // Eporner: la foto completa sale de la miniatura, sin otra petición.
        if (a.id.startsWith(EP_PREFIX) && a.coverUrl) return { ...a, coverUrl: epFull(a.coverUrl) };
        const album = await getAlbum(a.id);
        const first = album?.photos[0];
        if (!first) return a;
        const photo = await getPhoto(first.id);
        return { ...a, coverUrl: photo?.imageUrl || first.thumbUrl || a.coverUrl };
      }),
    );
    return withHd.filter((a) => a.coverUrl);
  }).catch(() => []);
}
