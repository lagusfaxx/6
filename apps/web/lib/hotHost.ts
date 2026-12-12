/**
 * UZEED Hot (videos, fotos y landings explícitas) en un subdominio propio.
 *
 * Google recomienda separar el contenido explícito del resto del sitio
 * (subdominio aparte) para que SafeSearch y la evaluación de calidad no
 * mezclen el directorio con el tube. Mientras NEXT_PUBLIC_HOT_HOST no esté
 * definido no cambia nada: todo sigue en uzeed.cl como hasta ahora.
 *
 * Al activarlo (ver docs/hot-subdominio.md):
 *  - uzeed.cl/<ruta hot>     → 301 a https://<HOT_HOST>/<ruta hot>
 *  - <HOT_HOST>/<otra ruta>  → 301 a https://uzeed.cl/<otra ruta>
 *  - <HOT_HOST>/             → 301 a /videos
 *  - <HOT_HOST>/robots.txt y /sitemap.xml propios (/hot/robots.txt, /hot/sitemap.xml)
 *  - canonicals, JSON-LD y sitemaps de las rutas hot con el origen del subdominio.
 *
 * Sin imports: lo usa el middleware (edge). Es NEXT_PUBLIC_ para que el valor
 * se fije igual en el build del servidor y del middleware.
 */

export const HOT_HOST = (process.env.NEXT_PUBLIC_HOT_HOST || "").trim().toLowerCase();
export const HOT_ORIGIN = HOT_HOST ? `https://${HOT_HOST}` : "";
export const MAIN_ORIGIN = (process.env.NEXT_PUBLIC_APP_URL || "https://uzeed.cl").replace(/\/+$/, "");

/** Secciones que se van al subdominio. */
const HOT_PREFIXES = [
  "/videos",
  "/fotos",
  "/hot",
  "/porno-chileno",
  "/porno-casero-chileno",
  "/chilenas-culiando",
  "/xxx-chile",
  "/packs-chile",
];

/**
 * Se quedan en uzeed.cl aunque estén bajo /videos: requieren sesión y la
 * cookie puede no valer en el subdominio (ver docs/hot-subdominio.md).
 */
const MAIN_ONLY_PREFIXES = ["/videos/subir", "/videos/mis-videos"];

function underPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function isHotPath(pathname: string): boolean {
  if (MAIN_ONLY_PREFIXES.some((p) => underPrefix(pathname, p))) return false;
  return HOT_PREFIXES.some((p) => underPrefix(pathname, p));
}

/** URL absoluta de una ruta hot (relativa mientras el subdominio no esté activo). */
export function hotHref(path: string): string {
  return HOT_ORIGIN && isHotPath(path) ? `${HOT_ORIGIN}${path}` : path;
}
