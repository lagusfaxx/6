import { HOT_ORIGIN } from "../../../lib/hotHost";

/** robots.txt del subdominio Hot (servido como <HOT_HOST>/robots.txt por el middleware). */
export const dynamic = "force-static";

export function GET() {
  if (!HOT_ORIGIN) return new Response("Not found", { status: 404 });
  const txt = [
    "User-agent: *",
    "Allow: /",
    "Allow: /fotos/categoria/",
    "Disallow: /api/",
    // Álbumes sueltos (proveedor externo) fuera del rastreo, igual que en uzeed.cl.
    "Disallow: /fotos/*/",
    "Disallow: /*?sort=*",
    "",
    `Sitemap: ${HOT_ORIGIN}/sitemap.xml`,
    `Sitemap: ${HOT_ORIGIN}/videos/sitemap.xml`,
    "",
  ].join("\n");
  return new Response(txt, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
