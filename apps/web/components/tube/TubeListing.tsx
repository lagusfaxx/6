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
};

/** Página de listado SSR: H1, intro, grilla, paginación y JSON-LD. */
export default function TubeListing({ h1, intro, videos, page, hasMore, sort, q, activeCategory, hrefFor, breadcrumbs, footer }: Props) {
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
    <div className="min-h-screen bg-[#07070d] px-4 pb-16 text-white sm:px-6">
      <TubeNav q={q} activeCategory={activeCategory} />
      <header className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-black tracking-tight sm:text-3xl">
            {h1}
            {page > 1 && <span className="ml-2 text-base font-medium text-white/40">· página {page}</span>}
          </h1>
          {intro && page === 1 && <div className="mt-1.5 max-w-3xl text-sm leading-relaxed text-white/55">{intro}</div>}
        </div>
        <SortTabs sort={sort} hrefFor={(s) => hrefFor({ sort: s, page: 1 })} />
      </header>
      <VideoGrid videos={videos} />
      <Pagination page={page} hasMore={hasMore} hrefFor={(p) => hrefFor({ page: p, sort })} />
      {footer}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(ld) }} />
    </div>
  );
}
