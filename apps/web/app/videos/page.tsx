import type { Metadata } from "next";
import Link from "next/link";
import TubeListing from "../../components/tube/TubeListing";
import AlbumRail from "../../components/tube/photos/AlbumRail";
import { HOT_LANDINGS } from "../../lib/hotLandings";
import {
  TUBE_CATEGORIES, listQuery, parsePageParam, parseSortParam, tubeServerFetch, type AlbumItem, type TubeListResponse,
} from "../../lib/tube";

type SP = { page?: string; sort?: string };

export async function generateMetadata(props: { searchParams: Promise<SP> }): Promise<Metadata> {
  const searchParams = await props.searchParams;
  const page = parsePageParam(searchParams.page);
  const title = page > 1 ? `Videos porno gratis – página ${page}` : "Videos porno gratis: porno chileno, casero y latino XXX";
  const description =
    "Videos porno gratis en HD: porno chileno, chilenas culiando, caseros y latinas XXX. Nuevos todos los días y contenido subido por creadoras chilenas en UZEED Hot.";
  return {
    title,
    description,
    keywords: ["videos porno gratis", "porno chileno", "xxx chile", "porno casero chileno", "chilenas culiando", "porno latino"],
    alternates: { canonical: page > 1 ? `/videos?page=${page}` : "/videos" },
    openGraph: { title: `${title} | UZEED Videos`, description, url: "/videos", type: "website", siteName: "UZEED Videos", locale: "es_CL" },
    twitter: { card: "summary_large_image", title, description },
    other: { rating: "adult" },
  };
}

export default async function VideosPage(props: { searchParams: Promise<SP> }) {
  const searchParams = await props.searchParams;
  const page = parsePageParam(searchParams.page);
  const sort = parseSortParam(searchParams.sort);
  const [data, albums] = await Promise.all([
    tubeServerFetch<TubeListResponse>(`/tube/videos${listQuery({ page, sort })}`, 300),
    page === 1 ? tubeServerFetch<{ albums: AlbumItem[] }>(`/tube/albums?sort=populares`, 900) : Promise.resolve(null),
  ]);

  return (
    <TubeListing
      h1={sort === "populares" ? "Videos porno más vistos" : sort === "mejor-valorados" ? "Videos porno mejor valorados" : "Videos porno gratis"}
      intro={
        <p>
          Los mejores <strong>videos porno gratis</strong>: <Link href="/porno-chileno" className="text-fuchsia-300 hover:underline">porno chileno</Link>,{" "}
          <Link href="/porno-casero-chileno" className="text-fuchsia-300 hover:underline">caseros</Link>, latinas y amateur, junto a videos
          exclusivos subidos por creadoras de UZEED. ¿Haces contenido?{" "}
          <Link href="/videos/subir" className="text-fuchsia-300 hover:underline">Sube tus videos</Link> y revisa tus estadísticas.
        </p>
      }
      videos={data?.videos || []}
      page={page}
      hasMore={Boolean(data?.hasMore)}
      sort={sort}
      rail={<AlbumRail albums={(albums?.albums || []).slice(0, 14)} title="Álbumes de fotos populares" />}
      hrefFor={(p) => `/videos${listQuery({ page: p.page, sort: p.sort })}`}
      breadcrumbs={[
        { name: "Inicio", path: "/" },
        { name: "Videos", path: "/videos" },
      ]}
      footer={
        <section className="mt-14 border-t border-white/[0.06] pt-8">
          <h2 className="mb-3 text-lg font-bold">Lo más buscado</h2>
          <div className="mb-8 flex flex-wrap gap-2">
            {HOT_LANDINGS.map((l) => (
              <Link key={l.slug} href={`/${l.slug}`} className="rounded-full bg-gradient-to-r from-fuchsia-600/25 to-violet-600/25 px-3.5 py-1.5 text-sm font-medium text-white/85 hover:from-fuchsia-600/40 hover:to-violet-600/40">
                {l.h1}
              </Link>
            ))}
          </div>
          <h2 className="mb-3 text-lg font-bold">Categorías de videos</h2>
          <ul className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3 lg:grid-cols-6">
            {TUBE_CATEGORIES.map((c) => (
              <li key={c.slug}>
                <Link href={`/videos/categoria/${c.slug}`} className="block rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2 text-white/70 hover:border-fuchsia-500/40 hover:text-white">
                  Videos {c.name.toLowerCase()}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      }
    />
  );
}
