import type { Metadata } from "next";
import Link from "next/link";
import AlbumGrid from "../../components/tube/photos/AlbumGrid";
import Pagination from "../../components/tube/Pagination";
import SortTabs from "../../components/tube/SortTabs";
import { jsonLdString } from "../../lib/jsonLd";
import {
  SITE_URL, TUBE_CATEGORIES, albumHref, findTubeCategory, parsePageParam, parseSortParam, tubeServerFetch,
  type AlbumItem, type TubeSort,
} from "../../lib/tube";

type SP = { page?: string; sort?: string; category?: string; q?: string };
type ListResponse = { albums: AlbumItem[]; page: number; hasMore: boolean };

export const revalidate = 900;

function hrefFor(p: { page?: number; sort?: TubeSort; category?: string | null; q?: string }) {
  const sp = new URLSearchParams();
  if (p.q) sp.set("q", p.q);
  if (p.category) sp.set("category", p.category);
  if (p.sort && p.sort !== "recientes") sp.set("sort", p.sort);
  if (p.page && p.page > 1) sp.set("page", String(p.page));
  const s = sp.toString();
  return `/fotos${s ? `?${s}` : ""}`;
}

export function generateMetadata({ searchParams }: { searchParams: SP }): Metadata {
  const cat = findTubeCategory(searchParams.category);
  const page = parsePageParam(searchParams.page);
  const title = cat ? `Fotos porno de ${cat.name.toLowerCase()}` : "Fotos porno gratis – álbumes de chicas reales";
  return {
    title: page > 1 ? `${title} – página ${page}` : title,
    description: cat
      ? `Álbumes de fotos de ${cat.name.toLowerCase()}: chicas reales y modelos verificadas. Míralas gratis en UZEED.`
      : "Álbumes de fotos porno gratis: chicas reales, amateurs y modelos verificadas. Nuevos álbumes cada día en UZEED.",
    alternates: { canonical: hrefFor({ category: cat?.slug, page }) },
    robots: searchParams.q ? { index: false, follow: true } : undefined,
    other: { rating: "adult" },
  };
}

export default async function FotosPage({ searchParams }: { searchParams: SP }) {
  const page = parsePageParam(searchParams.page);
  const sort = parseSortParam(searchParams.sort);
  const cat = findTubeCategory(searchParams.category);
  const q = typeof searchParams.q === "string" ? searchParams.q.trim().slice(0, 80) : "";
  const qs = new URLSearchParams({ sort, page: String(page) });
  if (cat) qs.set("category", cat.slug);
  if (q) qs.set("q", q);
  const data = await tubeServerFetch<ListResponse>(`/tube/albums?${qs.toString()}`, 900);
  const albums = data?.albums || [];
  const h1 = q ? `Fotos de “${q}”` : cat ? `Fotos de ${cat.name.toLowerCase()}` : "Fotos porno";

  const ld = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: h1,
    itemListElement: albums.slice(0, 30).map((a, i) => ({ "@type": "ListItem", position: i + 1, url: `${SITE_URL}${albumHref(a)}`, name: a.title })),
  };

  return (
    <div className="-mx-4 -mt-2 min-h-screen bg-[#07070d] px-3 pb-16 pt-3 text-white sm:px-6 md:mx-0 md:mt-0 md:rounded-2xl md:pt-5">
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <Link href="/fotos" className="text-lg font-black tracking-tight">
          UZEED<span className="bg-gradient-to-r from-fuchsia-400 to-violet-400 bg-clip-text text-transparent"> Fotos</span>
        </Link>
        <form action="/fotos" method="get" role="search" className="w-full sm:ml-auto sm:w-80">
          <label htmlFor="fotos-q" className="sr-only">Buscar fotos</label>
          <input id="fotos-q" name="q" type="search" enterKeyHint="search" defaultValue={q} placeholder="Buscar fotos…" maxLength={80}
            className="h-10 w-full rounded-xl border border-white/10 bg-white/[0.05] px-4 text-base text-white placeholder:text-white/35 outline-none focus:border-fuchsia-500/50 sm:text-sm" />
        </form>
      </div>
      <nav aria-label="Categorías de fotos" className="-mx-3 mb-4 flex gap-2 overflow-x-auto px-3 pb-0.5 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden">
        <Link href="/fotos" className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium ${!cat ? "bg-white text-black" : "bg-white/[0.06] text-white/70"}`}>Todas</Link>
        {TUBE_CATEGORIES.map((c) => (
          <Link key={c.slug} href={hrefFor({ category: c.slug })} className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium ${cat?.slug === c.slug ? "bg-white text-black" : "bg-white/[0.06] text-white/70 hover:text-white"}`}>
            {c.name}
          </Link>
        ))}
      </nav>
      <header className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <h1 className="text-xl font-black tracking-tight sm:text-3xl">
          {h1}
          {page > 1 && <span className="ml-2 text-base font-medium text-white/40">· página {page}</span>}
        </h1>
        <SortTabs sort={sort} hrefFor={(s) => hrefFor({ sort: s, category: cat?.slug, q })} />
      </header>
      <AlbumGrid albums={albums} />
      <Pagination page={page} hasMore={Boolean(data?.hasMore)} hrefFor={(p) => hrefFor({ page: p, sort, category: cat?.slug, q })} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(ld) }} />
    </div>
  );
}
