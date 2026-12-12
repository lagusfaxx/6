import type { MetadataRoute } from "next";
import { CITY_LANDINGS } from "../lib/cities";
import { ESCORT_LANDINGS } from "../lib/escortLandings";
import { TAG_LANDINGS, tagLandingHref } from "../lib/escortSearchLandings";
import { cleanProfileHref } from "../lib/profileUrl";
import { COMUNAS } from "../lib/comunas";
import { fetchMotelDirectory, motelHref, motelsForComuna } from "../lib/motels";
import { cafeHref, cafesForComuna, fetchCafeDirectory } from "../lib/cafes";
import { MOTEL_OWNER_LANDINGS } from "../lib/motelOwnerLandings";
import { TUBE_CATEGORIES, channelHref, videoHref } from "../lib/tube";
import { HOT_LANDINGS } from "../lib/hotLandings";
import { HOT_ORIGIN } from "../lib/hotHost";

type ProfessionalItem = {
  id?: string | null;
  name?: string | null;
  username?: string | null;
  displayName?: string | null;
  serviceCategory?: string | null;
  locality?: string | null;
  city?: string | null;
  profile?: {
    username?: string | null;
    displayName?: string | null;
  } | null;
  lastSeen?: string | null;
  lastEditedAt?: string | null;
};

type ProfessionalsResponse = {
  professionals?: ProfessionalItem[];
};

type ForumCategory = {
  slug?: string | null;
};

type EstablishmentItem = {
  id?: string | null;
};

const DEFAULT_WEB_URL = "https://uzeed.cl";
const DEFAULT_API_URL = "https://api.uzeed.cl";

function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

function getWebBaseUrl(): string {
  const candidate =
    process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || DEFAULT_WEB_URL;
  return normalizeBaseUrl(candidate);
}

function getApiBaseUrl(): string {
  const candidate =
    process.env.NEXT_PUBLIC_API_URL || process.env.API_URL || DEFAULT_API_URL;
  return normalizeBaseUrl(candidate);
}

type TubeSitemap = { videos: Array<{ id: string; title: string; updatedAt: string }>; channels: string[] };

async function getTubeSitemap(): Promise<TubeSitemap> {
  try {
    const res = await fetch(`${getApiBaseUrl()}/tube/sitemap`, { next: { revalidate: 900 } });
    if (!res.ok) return { videos: [], channels: [] };
    return (await res.json()) as TubeSitemap;
  } catch {
    return { videos: [], channels: [] };
  }
}

function toAbsoluteUrl(baseUrl: string, path: string): string {
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  return `${baseUrl}${cleanPath}`;
}

async function fetchJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, {
      next: { revalidate: 3600 },
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

type ProfessionalPath = { path: string; lastModified?: Date };

async function getPublicProfessionalPaths(): Promise<ProfessionalPath[]> {
  const data = await fetchJson<ProfessionalsResponse>(
    `${getApiBaseUrl()}/professionals`,
  );
  if (!data) return [];
  const items = Array.isArray(data.professionals) ? data.professionals : [];
  const paths = new Map<string, ProfessionalPath>();
  for (const item of items) {
    const id = item.id?.trim();
    if (!id) continue;
    const name =
      item.name || item.displayName || item.profile?.displayName || item.profile?.username || item.username || null;
    const city = item.locality || item.city || null;
    const username = item.profile?.username || item.username || null;
    // URL limpia por username (/escort/{username}); cae a /profesional/{id}/{slug}
    // si el username no es URL-safe.
    const edited = item.lastEditedAt ? new Date(item.lastEditedAt) : null;
    paths.set(id, {
      path: cleanProfileHref({ id, username, serviceCategory: item.serviceCategory, name, city }),
      lastModified: edited && !Number.isNaN(edited.getTime()) ? edited : undefined,
    });
  }
  return Array.from(paths.values());
}

async function getForumCategorySlugs(): Promise<string[]> {
  const data = await fetchJson<ForumCategory[]>(
    `${getApiBaseUrl()}/forum/categories`,
  );
  if (!Array.isArray(data)) return [];
  return data
    .map((c) => c.slug)
    .filter((s): s is string => Boolean(s && s.trim()));
}

async function getEstablishmentIds(): Promise<string[]> {
  const data = await fetchJson<{ establishments?: EstablishmentItem[] }>(
    `${getApiBaseUrl()}/establishments`,
  );
  if (!data) return [];
  const items = Array.isArray(data.establishments)
    ? data.establishments
    : [];
  return items
    .map((e) => e.id)
    .filter((id): id is string => Boolean(id));
}

// Tags de perfil y servicio para generar landing pages /escorts/[tag]
const ESCORT_TAGS = [
  // Físico
  "tetona", "culona", "delgada", "fitness", "gordita", "flaca", "curvy",
  // Apariencia
  "rubia", "morena", "pelirroja", "trigueña", "latina", "colombiana", "venezolana",
  // Personalidad
  "sumisa", "dominante", "caliente", "cariñosa", "natural", "discreta",
  // Estilo
  "tatuada", "piercing",
  // Edad
  "maduras", "jovenes",
  // Servicios
  "anal", "trios", "packs", "videollamada",
  "masaje-erotico", "despedidas", "discapacitados", "fetiches",
  "bdsm", "sexo-oral", "lluvia-dorada", "rol", "nuru", "tantra",
  // Disponibilidad
  "disponible-hoy", "24-horas",
  // /escorts/domicilio redirige a /escorts/a-domicilio (landing curada).
];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = getWebBaseUrl();
  const urls = new Map<string, MetadataRoute.Sitemap[number]>();

  const add = (
    path: string,
    changeFrequency: MetadataRoute.Sitemap[number]["changeFrequency"],
    priority: number,
    lastModified?: Date,
  ) => {
    const url = toAbsoluteUrl(baseUrl, path);
    // <lastmod> sólo cuando conocemos la fecha real de edición: Google lo usa
    // únicamente si es "consistently and verifiably accurate", y antes se
    // emitía la hora del request en todas las URLs (señal que Google ignora).
    urls.set(url, { url, changeFrequency, priority, ...(lastModified ? { lastModified } : {}) });
  };

  // ── Página principal ──
  add("/", "daily", 1.0);

  // ── Directorios principales (alta prioridad - generan tráfico) ──
  // Only canonical URLs — aliases (/servicios, /sexshops, /hospedajes, /hot)
  // are 301-redirected in next.config.mjs and must NOT appear here.
  add("/escorts", "daily", 0.9);
  add("/masajistas", "daily", 0.9);
  add("/contenido", "daily", 0.8);
  add("/hombres", "daily", 0.9);
  add("/moteles", "daily", 0.9);
  add("/establecimientos", "daily", 0.85);
  add("/profesionales", "daily", 0.85);
  add("/sexshop", "daily", 0.8);
  add("/services", "daily", 0.85);

  // ── Landing pages por tag de escort (long-tail SEO) ──
  for (const tag of ESCORT_TAGS) {
    add(`/escorts/${encodeURIComponent(tag)}`, "daily", 0.8);
  }
  // Landings con copy propio (keywords de Semrush): a domicilio, hombres,
  // trans, maduras… Van con más prioridad que las de plantilla.
  // /escorts/hombres redirige a /hombres (sección propia): va con su URL final.
  for (const landing of TAG_LANDINGS) {
    add(tagLandingHref(landing.slug), "daily", 0.85);
  }

  // ── Landing pages por ciudad (geo-targeting SEO) ──
  // URLs LIMPIAS e indexables (/escorts/{ciudad}) con canonical propio y
  // resultados filtrados por ubicación. Antes se emitían como ?city= que
  // Google canonicalizaba a /escorts (duplicado) y no indexaba.
  for (const city of CITY_LANDINGS) {
    add(`/escorts/${city.slug}`, "daily", 0.8);
  }

  // ── Combinaciones tag + ciudad top eliminadas ──
  // Las combinaciones tag+ciudad generaban ~77 URLs de contenido delgado
  // que Google marcaba como "Descubiertas, no indexadas".
  // Se mantienen solo las landing pages por tag y por ciudad por separado.

  // ── UZEED Videos: portada, categorías, canales y videos propios ──
  // Los videos externos (API) no van: el sitemap de video
  // (/videos/sitemap.xml) y este listan sólo lo subido en UZEED.
  // Con el subdominio Hot activo estas URLs van en su propio sitemap
  // (/hot/sitemap.xml, servido como hot.uzeed.cl/sitemap.xml).
  if (!HOT_ORIGIN) {
    add("/videos", "hourly", 0.9);
    // Landings por búsqueda fuerte ("porno chileno", "xxx chile", "packs chile"…).
    for (const l of HOT_LANDINGS) add(`/${l.slug}`, "daily", 0.9);
    for (const c of TUBE_CATEGORIES) add(`/videos/categoria/${c.slug}`, "daily", 0.8);
    const tube = await getTubeSitemap();
    for (const v of tube.videos) add(videoHref(v), "weekly", 0.7, new Date(v.updatedAt));
    for (const u of tube.channels) add(channelHref(u), "daily", 0.6);
    // Fotos (pestaña de UZEED Hot): portada y categorías. Los álbumes vienen de
    // un proveedor externo y no se listan uno por uno.
    add("/fotos", "hourly", 0.85);
    for (const c of TUBE_CATEGORIES) add(`/fotos/categoria/${c.slug}`, "daily", 0.75);
  }

  // ── Contenido dinámico ──
  // /live es un redirect temporal a live.uzeed.cl: no va al sitemap.
  add("/foro", "hourly", 0.85);
  // /hot y /premium redirigen al inicio — fuera del sitemap

  // ── Landings del lado OFERTA (captar escorts y creadoras) ──
  // El SEO del sitio apuntaba solo al cliente que busca escorts; estas URLs
  // cubren la intención contraria ("trabajar de escort", "vender packs",
  // "publicar anuncio gratis"). /creadoras iba con noindex hasta ahora.
  for (const landing of ESCORT_LANDINGS) {
    add(`/${landing.slug}`, "weekly", 0.85);
  }
  // Dueños de moteles: publicar, reservas online, publicidad.
  for (const landing of MOTEL_OWNER_LANDINGS) {
    add(`/${landing.slug}`, "weekly", 0.85);
  }

  // Comercios que quieren anunciarse (banners de publicidad directa).
  add("/publicidad", "weekly", 0.85);

  // ── Registro (indexable para captar profesionales) ──
  add("/register", "weekly", 0.7);
  // /register?type=PROFESSIONAL declara canonical /register: no va al sitemap.

  // ── Páginas informativas ──
  add("/contacto", "monthly", 0.5);
  add("/terminos", "yearly", 0.3);
  add("/privacidad", "yearly", 0.3);

  // ── Perfiles públicos dinámicos ──
  const [professionalPaths, forumSlugs, establishmentIds, motels] = await Promise.all([
    getPublicProfessionalPaths(),
    getForumCategorySlugs(),
    getEstablishmentIds(),
    fetchMotelDirectory(),
  ]);
  const cafes = await fetchCafeDirectory();

  // ── Café con piernas: sólo comunas con cafés y la ficha de cada uno ──
  if (cafes.length) {
    add("/cafe-con-piernas", "daily", 0.85);
    for (const comuna of COMUNAS) {
      if (cafesForComuna(cafes, comuna).inside.length) add(`/cafe-con-piernas/${comuna.slug}`, "daily", 0.8);
    }
    for (const cafe of cafes) {
      const edited = new Date(cafe.updatedAt);
      add(cafeHref(cafe), "weekly", 0.7, Number.isNaN(edited.getTime()) ? undefined : edited);
    }
  }

  // ── Moteles: landing por comuna + ficha de cada motel ──
  // Sólo las comunas con moteles propios o cercanos: las demás son noindex.
  for (const comuna of COMUNAS) {
    const { inside, nearby } = motelsForComuna(motels, comuna);
    if (comuna.isMetro || inside.length || nearby.length) {
      add(`/moteles/${comuna.slug}`, "daily", inside.length ? 0.85 : 0.6);
    }
  }
  for (const motel of motels) {
    const edited = new Date(motel.updatedAt);
    add(motelHref(motel), "weekly", motel.kind === "profile" ? 0.8 : 0.65, Number.isNaN(edited.getTime()) ? undefined : edited);
  }

  // URLs con slug semántico (/profesional/{id}/{nombre-ciudad}); ya vienen
  // codificadas desde profileHref.
  for (const { path, lastModified } of professionalPaths.slice(0, 5000)) {
    add(path, "daily", 0.7, lastModified);
  }

  // ── Categorías del foro ──
  for (const slug of forumSlugs) {
    add(`/foro/categoria/${encodeURIComponent(slug)}`, "daily", 0.65);
  }

  // ── Establecimientos ──
  for (const id of establishmentIds.slice(0, 2000)) {
    add(`/establecimiento/${encodeURIComponent(id)}`, "weekly", 0.6);
  }

  return Array.from(urls.values());
}
