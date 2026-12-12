import { HOT_ORIGIN } from "./hotHost";
/**
 * UZEED Videos: tipos, fetch del lado servidor (SSR para SEO) y utilidades
 * de formato/URLs compartidas entre páginas y componentes.
 */

export type TubeUploader = {
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
  isVerified: boolean;
};

export type TubeItem = {
  id: string;
  source: "uzeed" | "external";
  provider: string;
  title: string;
  thumbnailUrl: string | null;
  previewThumbs: string[];
  durationSec: number;
  views: number;
  rating: number | null;
  publishedAt: string | null;
  tags: string[];
  uploader: TubeUploader | null;
};

export type TubeDetail = TubeItem & {
  description: string | null;
  videoUrl: string | null;
  embedUrl: string | null;
  likeCount: number | null;
  dislikeCount: number | null;
  category: { slug: string; name: string } | null;
  categories?: string[];
  width?: number | null;
  height?: number | null;
  updatedAt?: string;
  myReaction: number;
  isOwner: boolean;
  status?: string;
  uploaderVideoCount?: number;
};

export type TubeListResponse = {
  videos: TubeItem[];
  page: number;
  hasMore: boolean;
  uzeedTotal: number;
  category: { slug: string; name: string } | null;
};

export type TubeSort = "recientes" | "populares" | "mejor-valorados";

export const TUBE_SORTS: Array<{ value: TubeSort; label: string }> = [
  { value: "recientes", label: "Recientes" },
  { value: "populares", label: "Más vistos" },
  { value: "mejor-valorados", label: "Mejor valorados" },
];

/** Debe coincidir con apps/api/src/tube/categories.ts (slug + nombre). */
export const TUBE_CATEGORIES: Array<{ slug: string; name: string; intro: string }> = [
  { slug: "latinas", name: "Latinas", intro: "Videos porno de latinas: las chicas más calientes de Latinoamérica, caseros y profesionales." },
  { slug: "chilenas", name: "Chilenas", intro: "Videos porno chilenos y de chilenas reales. Contenido amateur y casero subido por creadoras de Chile." },
  { slug: "amateur", name: "Amateur", intro: "Porno amateur real: parejas y chicas comunes grabando sus mejores momentos." },
  { slug: "caseros", name: "Caseros", intro: "Videos porno caseros grabados en casa por parejas y creadoras verificadas." },
  { slug: "parejas-reales", name: "Parejas reales", intro: "Sexo de parejas reales, sin guion: química auténtica en cada video." },
  { slug: "jovenes", name: "Jóvenes 18+", intro: "Videos de chicas jóvenes mayores de 18 años. Todo el contenido es de personas adultas." },
  { slug: "maduras", name: "Maduras", intro: "Porno de maduras con experiencia: mujeres que saben lo que quieren." },
  { slug: "milf", name: "MILF", intro: "Videos MILF: mamás calientes y mujeres maduras irresistibles." },
  { slug: "tetonas", name: "Tetonas", intro: "Videos porno de tetonas: chicas con pechos grandes naturales y operados." },
  { slug: "culonas", name: "Culonas", intro: "Videos de culonas: los mejores traseros del porno latino y mundial." },
  { slug: "rubias", name: "Rubias", intro: "Porno de rubias: las chicas rubias más sexys en videos gratis." },
  { slug: "morenas", name: "Morenas", intro: "Videos porno de morenas: chicas de pelo oscuro y piel canela." },
  { slug: "pelirrojas", name: "Pelirrojas", intro: "Videos de pelirrojas ardientes en todas sus versiones." },
  { slug: "lesbianas", name: "Lesbianas", intro: "Porno lésbico: chicas disfrutando entre ellas." },
  { slug: "trios", name: "Tríos", intro: "Videos de tríos: dos chicas, dos chicos y todas las combinaciones." },
  { slug: "anal", name: "Anal", intro: "Videos de sexo anal gratis, amateur y profesional." },
  { slug: "oral", name: "Oral", intro: "Videos de sexo oral: las mejores mamadas y garganta profunda." },
  { slug: "masajes", name: "Masajes", intro: "Videos de masajes eróticos y masajes con final feliz." },
  { slug: "masturbacion", name: "Masturbación", intro: "Videos de masturbación femenina y en solitario." },
  { slug: "squirt", name: "Squirt", intro: "Videos de squirt: orgasmos intensos y chicas que acaban a chorros." },
  { slug: "pov", name: "POV", intro: "Porno POV en primera persona: vívelo como si estuvieras ahí." },
  { slug: "webcam", name: "Webcam", intro: "Videos de webcam: shows grabados de modelos en vivo." },
  { slug: "trans", name: "Trans", intro: "Videos porno trans: chicas trans en contenido amateur y profesional." },
  { slug: "hardcore", name: "Hardcore", intro: "Porno hardcore: sexo duro e intenso." },
  { slug: "romantico", name: "Romántico", intro: "Porno romántico y sensual, ideal para ver en pareja." },
  { slug: "lenceria", name: "Lencería", intro: "Videos de lencería y striptease: chicas sexys quitándose la ropa." },
  { slug: "japonesas", name: "Japonesas", intro: "Videos porno de japonesas y asiáticas." },
  { slug: "brasilenas", name: "Brasileñas", intro: "Videos porno de brasileñas: las garotas más calientes." },
];

export function findTubeCategory(slug: string | null | undefined) {
  return TUBE_CATEGORIES.find((c) => c.slug === slug) || null;
}

/** Origen de las URLs absolutas de Hot (JSON-LD, sitemaps): el subdominio si está activo. */
export const SITE_URL = HOT_ORIGIN || (process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || "https://uzeed.cl").replace(/\/+$/, "");

function serverApiBase(): string {
  return (process.env.API_URL_INTERNAL || process.env.NEXT_PUBLIC_API_URL || process.env.API_URL || "https://api.uzeed.cl").replace(/\/+$/, "");
}

/** Fetch del servidor con caché ISR. Devuelve null en error (la página degrada). */
export async function tubeServerFetch<T>(path: string, revalidate = 300): Promise<T | null> {
  try {
    const res = await fetch(`${serverApiBase()}${path}`, {
      next: { revalidate },
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as T;
    /* Un listado vacío casi siempre es un proveedor caído un rato: no se
       muestra durante todo el revalidate, se vuelve a pedir sin caché. */
    const videos = (data as { videos?: unknown[] } | null)?.videos;
    if (Array.isArray(videos) && videos.length === 0) {
      const fresh = await fetch(`${serverApiBase()}${path}`, {
        cache: "no-store",
        headers: { Accept: "application/json" },
      }).catch(() => null);
      if (fresh?.ok) return (await fresh.json()) as T;
    }
    return data;
  } catch {
    return null;
  }
}

export function slugify(text: string): string {
  const full = text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/['’`´]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (full.length <= 70) return full || "video";
  // Se corta en el último guion para no dejar palabras a medias.
  const cut = full.slice(0, 71);
  const idx = cut.lastIndexOf("-");
  return (idx > 30 ? cut.slice(0, idx) : cut.slice(0, 70)).replace(/-+$/g, "") || "video";
}

export function videoHref(video: Pick<TubeItem, "id" | "title">): string {
  return `/videos/${encodeURIComponent(video.id)}/${slugify(video.title)}`;
}

export function channelHref(username: string): string {
  return `/videos/canal/${encodeURIComponent(username)}`;
}

export function formatDuration(sec: number): string {
  if (!sec || sec < 0) return "";
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const mm = h ? String(m).padStart(2, "0") : String(m);
  return `${h ? `${h}:` : ""}${mm}:${String(s).padStart(2, "0")}`;
}

/** ISO 8601 para schema.org (PT1H2M3S). */
export function isoDuration(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  return `PT${h ? `${h}H` : ""}${m ? `${m}M` : ""}${s || (!h && !m) ? `${s}S` : ""}`;
}

export function formatViews(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1).replace(".0", "")} M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1).replace(".0", "")} K`;
  return String(n);
}

export function timeAgo(iso: string | null): string {
  if (!iso) return "";
  const diff = Date.now() - new Date(iso).getTime();
  const day = 86400000;
  if (diff < 3600000) return `hace ${Math.max(1, Math.round(diff / 60000))} min`;
  if (diff < day) return `hace ${Math.round(diff / 3600000)} h`;
  if (diff < day * 30) return `hace ${Math.round(diff / day)} d`;
  if (diff < day * 365) return `hace ${Math.round(diff / (day * 30))} meses`;
  return `hace ${Math.round(diff / (day * 365))} años`;
}

export function listQuery(params: { q?: string; category?: string; sort?: string; page?: number; source?: string }): string {
  const sp = new URLSearchParams();
  if (params.q) sp.set("q", params.q);
  if (params.category) sp.set("category", params.category);
  if (params.sort && params.sort !== "recientes") sp.set("sort", params.sort);
  if (params.page && params.page > 1) sp.set("page", String(params.page));
  if (params.source) sp.set("source", params.source);
  const s = sp.toString();
  return s ? `?${s}` : "";
}

export function parseSortParam(v: unknown): TubeSort {
  return v === "populares" || v === "mejor-valorados" ? v : "recientes";
}

export function parsePageParam(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) && n >= 1 ? Math.min(200, Math.floor(n)) : 1;
}

// ── Álbumes de fotos ────────────────────────────────────────────────────────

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
  /** Foto completa cuando el proveedor la entrega directo (Eporner). */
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

export type PhotoDetail = { id: string; imageUrl: string; thumbUrl: string | null; prevId: string | null; nextId: string | null };

export function albumHref(album: Pick<AlbumItem, "id" | "title">): string {
  return `/fotos/${encodeURIComponent(album.id)}/${slugify(album.title)}`;
}
