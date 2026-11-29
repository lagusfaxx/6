import type { ReactNode } from "react";
import TubeNav from "./TubeNav";
import VideoGrid from "./VideoGrid";
import Pagination from "./Pagination";
import SortTabs from "./SortTabs";
import { jsonLdString } from "../../lib/jsonLd";
import { SITE_URL, videoHref, type TubeItem, type TubeSort } from "../../lib/tube";

type Props = {
  h1: string;
  intro?: ReactNode;
  videos: TubeItem[];
  page: number;
  hasMore: boolean;
  sort: TubeSort;
  q?: string;
  activeCategory?: string | null;
  hrefFor: (params: { page?: number; sort?: TubeSort }) => string;
  breadcrumbs: Array<{ name: string; path: string }>;
  footer?: ReactNode;
  /** Bloque que se intercala después de los primeros videos (ej. álbumes). */
  rail?: ReactNode;
};

/** Página de listado SSR: H1, intro, grilla, paginación y JSON-LD. */
const RAIL_AFTER = 8;

export default function TubeListing({ h1, intro, videos, page, hasMore, sort, q, activeCategory, hrefFor, breadcrumbs, footer, rail }: Props) {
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
      itemListElement: videos.slice(0, 30).map((v, i) => ({ "@type": "ListItem", position: i + 1, url: `${SITE_URL}${videoHref(v)}`, name: v.title })),
    },
  ];

  return (
    <div className="-mx-4 -mt-2 min-h-screen bg-[#07070d] px-3 pb-16 text-white sm:px-6 md:mx-0 md:mt-0 md:rounded-2xl">
      <TubeNav q={q} activeCategory={activeCategory} />
      <header className="mb-4 flex flex-col gap-3 sm:mb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl font-black tracking-tight sm:text-3xl">
            {h1}
            {page > 1 && <span className="ml-2 text-base font-medium text-white/40">· página {page}</span>}
          </h1>
          {/* En el teléfono el texto se acorta a 2 líneas: sigue en el HTML para
              Google, pero no empuja los videos fuera de la pantalla. */}
          {intro && page === 1 && <div className="mt-1 line-clamp-2 max-w-3xl text-[13px] leading-relaxed text-white/55 sm:mt-1.5 sm:line-clamp-none sm:text-sm">{intro}</div>}
        </div>
        <SortTabs sort={sort} hrefFor={(s) => hrefFor({ sort: s, page: 1 })} />
      </header>
      {rail && videos.length > RAIL_AFTER ? (
        <>
          <VideoGrid videos={videos.slice(0, RAIL_AFTER)} />
          {rail}
          <VideoGrid videos={videos.slice(RAIL_AFTER)} />
        </>
      ) : (
        <>
          <VideoGrid videos={videos} />
          {rail}
        </>
      )}
      <Pagination page={page} hasMore={hasMore} hrefFor={(p) => hrefFor({ page: p, sort })} />
      {footer}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(ld) }} />
    </div>
  );
}
