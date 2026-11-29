import type { Metadata } from "next";
import Link from "next/link";
import TubeListing from "../../components/tube/TubeListing";
import {
  TUBE_CATEGORIES, listQuery, parsePageParam, parseSortParam, tubeServerFetch, type TubeListResponse,
} from "../../lib/tube";

type SP = { page?: string; sort?: string };

export function generateMetadata({ searchParams }: { searchParams: SP }): Metadata {
  const page = parsePageParam(searchParams.page);
  const title = page > 1 ? `Videos porno gratis – página ${page}` : "Videos porno gratis en HD – latinas, chilenas y caseros";
  const description =
    "Mira videos porno gratis en HD en UZEED Videos: latinas, chilenas, amateur y caseros. Videos nuevos cada día y contenido subido por creadoras verificadas.";
  return {
    title,
    description,
    alternates: { canonical: page > 1 ? `/videos?page=${page}` : "/videos" },
    openGraph: { title: `${title} | UZEED Videos`, description, url: "/videos", type: "website", siteName: "UZEED Videos", locale: "es_CL" },
    twitter: { card: "summary_large_image", title, description },
    other: { rating: "adult" },
  };
}

export default async function VideosPage({ searchParams }: { searchParams: SP }) {
  const page = parsePageParam(searchParams.page);
  const sort = parseSortParam(searchParams.sort);
  const data = await tubeServerFetch<TubeListResponse>(`/tube/videos${listQuery({ page, sort })}`, 300);

  return (
    <TubeListing
      h1={sort === "populares" ? "Videos porno más vistos" : sort === "mejor-valorados" ? "Videos porno mejor valorados" : "Videos porno gratis"}
      intro={
        <p>
          Los mejores <strong>videos porno gratis</strong> en un solo lugar: latinas, chilenas, amateur y caseros, junto a videos
          exclusivos subidos por creadoras de UZEED. ¿Haces contenido?{" "}
          <Link href="/videos/subir" className="text-fuchsia-300 hover:underline">Sube tus videos</Link> y revisa tus estadísticas.
        </p>
      }
      videos={data?.videos || []}
      page={page}
      hasMore={Boolean(data?.hasMore)}
      sort={sort}
      hrefFor={(p) => `/videos${listQuery({ page: p.page, sort: p.sort })}`}
      breadcrumbs={[
        { name: "Inicio", path: "/" },
        { name: "Videos", path: "/videos" },
      ]}
      footer={
        <section className="mt-14 border-t border-white/[0.06] pt-8">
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
