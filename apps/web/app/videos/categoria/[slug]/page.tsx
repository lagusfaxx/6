import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import TubeListing from "../../../../components/tube/TubeListing";
import AlbumRail from "../../../../components/tube/photos/AlbumRail";
import {
  TUBE_CATEGORIES, findTubeCategory, listQuery, parsePageParam, parseSortParam, tubeServerFetch, type AlbumItem, type TubeListResponse,
} from "../../../../lib/tube";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ page?: string; sort?: string }> };

export const revalidate = 600;

export function generateStaticParams() {
  return TUBE_CATEGORIES.map((c) => ({ slug: c.slug }));
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const params = await props.params;
  const searchParams = await props.searchParams;
  const cat = findTubeCategory(params.slug);
  if (!cat) return { title: "Categoría no encontrada", robots: { index: false } };
  const page = parsePageParam(searchParams.page);
  const base = `/videos/categoria/${cat.slug}`;
  const title = `Videos porno de ${cat.name.toLowerCase()} gratis${page > 1 ? ` – página ${page}` : ""}`;
  return {
    title,
    description: `${cat.intro} Mira videos de ${cat.name.toLowerCase()} gratis en HD en UZEED Videos.`,
    alternates: { canonical: page > 1 ? `${base}?page=${page}` : base },
    openGraph: { title: `${title} | UZEED Videos`, description: cat.intro, url: base, type: "website", siteName: "UZEED Videos", locale: "es_CL" },
    other: { rating: "adult" },
  };
}

export default async function CategoryPage(props: Props) {
  const params = await props.params;
  const searchParams = await props.searchParams;
  const cat = findTubeCategory(params.slug);
  if (!cat) notFound();
  const page = parsePageParam(searchParams.page);
  const sort = parseSortParam(searchParams.sort);
  const [data, albums] = await Promise.all([
    tubeServerFetch<TubeListResponse>(`/tube/videos${listQuery({ category: cat.slug, page, sort })}`, 600),
    page === 1 ? tubeServerFetch<{ albums: AlbumItem[] }>(`/tube/albums?category=${cat.slug}&sort=populares`, 900) : Promise.resolve(null),
  ]);
  const base = `/videos/categoria/${cat.slug}`;
  const related = TUBE_CATEGORIES.filter((c) => c.slug !== cat.slug).slice(0, 12);

  return (
    <TubeListing
      h1={`Videos de ${cat.name.toLowerCase()}`}
      intro={<p>{cat.intro}</p>}
      videos={data?.videos || []}
      page={page}
      hasMore={Boolean(data?.hasMore)}
      sort={sort}
      activeCategory={cat.slug}
      rail={<AlbumRail albums={(albums?.albums || []).slice(0, 14)} title={`Fotos de ${cat.name.toLowerCase()}`} href={`/fotos/categoria/${cat.slug}`} />}
      hrefFor={(p) => `${base}${listQuery({ page: p.page, sort: p.sort })}`}
      breadcrumbs={[
        { name: "Inicio", path: "/" },
        { name: "Videos", path: "/videos" },
        { name: cat.name, path: base },
      ]}
      footer={
        <section className="mt-14 border-t border-white/[0.06] pt-8">
          <h2 className="mb-3 text-lg font-bold">Otras categorías</h2>
          <div className="flex flex-wrap gap-2">
            {related.map((c) => (
              <Link key={c.slug} href={`/videos/categoria/${c.slug}`} className="rounded-full border border-white/[0.08] px-3 py-1.5 text-xs text-white/70 hover:border-fuchsia-500/40 hover:text-white">
                {c.name}
              </Link>
            ))}
          </div>
        </section>
      }
    />
  );
}
