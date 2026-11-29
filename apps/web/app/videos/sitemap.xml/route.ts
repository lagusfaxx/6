import { SITE_URL, tubeServerFetch, videoHref } from "../../../lib/tube";

/**
 * Sitemap de video de Google (namespace video:) para los videos subidos en
 * UZEED: miniatura, título, descripción, archivo, duración y vistas. Es lo
 * que Google usa para mostrarlos en la pestaña "Videos".
 */
export const revalidate = 900;

type Row = {
  id: string;
  title: string;
  description: string | null;
  updatedAt: string;
  publishedAt: string;
  thumbnailUrl: string | null;
  videoUrl: string;
  durationSec: number;
  views: number;
  tags: string[];
};

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

export async function GET() {
  const data = await tubeServerFetch<{ videos: Row[] }>("/tube/sitemap", 900);
  const rows = (data?.videos || []).filter((v) => v.thumbnailUrl && v.videoUrl);
  const body = rows
    .map((v) => {
      const loc = `${SITE_URL}${videoHref(v)}`;
      const desc = (v.description || `${v.title} – míralo gratis en UZEED Videos.`).replace(/\s+/g, " ").slice(0, 2000);
      const tags = v.tags.slice(0, 32).map((t) => `<video:tag>${esc(t)}</video:tag>`).join("");
      return (
        `<url><loc>${esc(loc)}</loc><lastmod>${esc(v.updatedAt)}</lastmod><video:video>` +
        `<video:thumbnail_loc>${esc(v.thumbnailUrl!)}</video:thumbnail_loc>` +
        `<video:title>${esc(v.title.slice(0, 100))}</video:title>` +
        `<video:description>${esc(desc)}</video:description>` +
        `<video:content_loc>${esc(v.videoUrl)}</video:content_loc>` +
        (v.durationSec > 0 ? `<video:duration>${Math.min(28800, v.durationSec)}</video:duration>` : "") +
        `<video:view_count>${v.views}</video:view_count>` +
        `<video:publication_date>${esc(v.publishedAt)}</video:publication_date>` +
        `<video:family_friendly>no</video:family_friendly>` +
        tags +
        `</video:video></url>`
      );
    })
    .join("");
  const xml = `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">${body}</urlset>`;
  return new Response(xml, { headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=900" } });
}
