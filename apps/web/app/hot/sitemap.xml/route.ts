import { HOT_ORIGIN } from "../../../lib/hotHost";
import { HOT_LANDINGS } from "../../../lib/hotLandings";
import { TUBE_CATEGORIES, channelHref, tubeServerFetch, videoHref } from "../../../lib/tube";

/**
 * Sitemap del subdominio Hot (se sirve como <HOT_HOST>/sitemap.xml por el
 * middleware). Mismas URLs que salían en el sitemap de uzeed.cl: portada,
 * landings, categorías, canales y sólo los videos subidos a UZEED.
 */
export const revalidate = 900;

type TubeSitemap = { videos: Array<{ id: string; title: string; updatedAt: string }>; channels: string[] };

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export async function GET() {
  if (!HOT_ORIGIN) return new Response("Not found", { status: 404 });
  const entries: Array<{ path: string; lastmod?: string; changefreq: string; priority: number }> = [];
  const add = (path: string, changefreq: string, priority: number, lastmod?: string) =>
    entries.push({ path, changefreq, priority, lastmod });

  add("/videos", "hourly", 0.9);
  for (const l of HOT_LANDINGS) add(`/${l.slug}`, "daily", 0.9);
  for (const c of TUBE_CATEGORIES) add(`/videos/categoria/${c.slug}`, "daily", 0.8);
  const tube = await tubeServerFetch<TubeSitemap>("/tube/sitemap", 900);
  for (const v of tube?.videos || []) add(videoHref(v), "weekly", 0.7, v.updatedAt);
  for (const u of tube?.channels || []) add(channelHref(u), "daily", 0.6);
  add("/fotos", "hourly", 0.85);
  for (const c of TUBE_CATEGORIES) add(`/fotos/categoria/${c.slug}`, "daily", 0.75);

  const body = entries
    .map(
      (e) =>
        `<url><loc>${esc(`${HOT_ORIGIN}${e.path}`)}</loc>` +
        (e.lastmod ? `<lastmod>${esc(e.lastmod)}</lastmod>` : "") +
        `<changefreq>${e.changefreq}</changefreq><priority>${e.priority}</priority></url>`,
    )
    .join("");
  const xml = `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${body}</urlset>`;
  return new Response(xml, {
    headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=900" },
  });
}
