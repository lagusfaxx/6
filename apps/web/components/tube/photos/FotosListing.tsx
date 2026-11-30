import type { ReactNode } from "react";
import TubeNav from "../TubeNav";
import AlbumGrid from "./AlbumGrid";
import VideoGrid from "../VideoGrid";
import Pagination from "../Pagination";
import { jsonLdString } from "../../../lib/jsonLd";
import { SITE_URL, albumHref, tubeServerFetch, type AlbumItem, type TubeListResponse, type TubeSort } from "../../../lib/tube";

type ListResponse = { albums: AlbumItem[]; page: number; hasMore: boolean };

/** Listado SSR de álbumes con la cabecera de UZEED Hot (pestaña Fotos). */
export default async function FotosListing({
  h1,
  intro,
  q,
  category,
  sort,
  page,
  hrefFor,
  breadcrumbs,
  footer,
}: {
  h1: string;
  intro?: ReactNode;
  q?: string;
  category?: string | null;
  sort: TubeSort;
  page: number;
  hrefFor: (p: { page?: number; sort?: TubeSort }) => string;
  breadcrumbs: Array<{ name: string; path: string }>;
  footer?: ReactNode;
}) {
  const qs = new URLSearchParams({ sort, page: String(page) });
  if (category) qs.set("category", category);
  if (q) qs.set("q", q);
  const data = await tubeServerFetch<ListResponse>(`/tube/albums?${qs.toString()}`, 900);
  const albums = data?.albums || [];
  /* Sin álbumes (el proveedor no responde o no hay resultados): en vez de una
     página vacía se muestran videos populares de la misma categoría. */
  /* Categorías con pocas galerías (ej. chilenas: hay muy pocas): se completa
     con latinas para que la página no quede casi vacía. */
  const filler =
    albums.length > 0 && albums.length < 12 && page === 1 && category !== "latinas"
      ? (await tubeServerFetch<ListResponse>(`/tube/albums?category=latinas&sort=${sort}&page=1`, 900))?.albums.filter(
          (a) => !albums.some((x) => x.id === a.id),
        ) ?? []
      : [];
  const fallback =
    albums.length === 0 && page === 1
      ? await tubeServerFetch<TubeListResponse>(`/tube/videos?sort=populares${category ? `&category=${category}` : ""}`, 600)
      : null;

  const ld = [
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: breadcrumbs.map((b, i) => ({ "@type": "ListItem", position: i + 1, name: b.name, item: `${SITE_URL}${b.path}` })),
    },
    {
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: h1,
      itemListElement: albums.slice(0, 30).map((a, i) => ({ "@type": "ListItem", position: i + 1, url: `${SITE_URL}${albumHref(a)}`, name: a.title })),
    },
  ];

  return (
    <div className="min-h-screen bg-[#050508] px-3 pb-16 text-white sm:px-6">
      <TubeNav mode="fotos" q={q} activeCategory={category} />
      <header className="mb-4 flex flex-col gap-3 sm:mb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl font-black tracking-tight sm:text-3xl">
            {h1}
            {page > 1 && <span className="ml-2 text-base font-medium text-white/40">· página {page}</span>}
          </h1>
          {intro && page === 1 && <div className="mt-1 line-clamp-2 max-w-3xl text-[13px] leading-relaxed text-white/55 sm:mt-1.5 sm:line-clamp-none sm:text-sm">{intro}</div>}
        </div>
        {/* Sin orden: el proveedor de fotos (Eporner) sólo permite "más
            recientes" según su robots.txt. */}
      </header>
      {albums.length > 0 ? (
        <>
          <AlbumGrid albums={albums} />
          {filler.length > 0 && (
            <section className="mt-8">
              <h2 className="mb-3 text-lg font-bold">Más fotos de latinas</h2>
              <AlbumGrid albums={filler.slice(0, 24)} />
            </section>
          )}
        </>
      ) : fallback?.videos?.length ? (
        <>
          <p className="mb-4 rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-3 text-sm text-white/60">
            Las fotos se están actualizando y vuelven en un rato. Mientras tanto, mira estos videos.
          </p>
          <VideoGrid videos={fallback.videos.slice(0, 24)} />
        </>
      ) : (
        <AlbumGrid albums={albums} emptyText="Las fotos se están actualizando y vuelven en un rato." />
      )}
      <Pagination page={page} hasMore={Boolean(data?.hasMore)} hrefFor={(p) => hrefFor({ page: p, sort })} />
      {footer}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(ld) }} />
    </div>
  );
}
