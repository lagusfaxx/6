import type { Metadata } from "next";
import { redirect } from "next/navigation";
import TubeListing from "../../../components/tube/TubeListing";
import { listQuery, parsePageParam, parseSortParam, tubeServerFetch, type TubeListResponse } from "../../../lib/tube";

type SP = { q?: string; page?: string; sort?: string };

function cleanQ(q: unknown): string {
  return typeof q === "string" ? q.trim().replace(/\s+/g, " ").slice(0, 80) : "";
}

/* Las búsquedas no se indexan (contenido duplicado infinito), pero los
   enlaces se siguen para que Google llegue a los videos. */
export async function generateMetadata(props: { searchParams: Promise<SP> }): Promise<Metadata> {
  const searchParams = await props.searchParams;
  const q = cleanQ(searchParams.q);
  return {
    title: q ? `Videos de ${q}` : "Buscar videos",
    description: q ? `Resultados de videos para "${q}" en UZEED Videos.` : "Busca videos en UZEED Videos.",
    robots: { index: false, follow: true },
    alternates: { canonical: "/videos" },
  };
}

export default async function SearchPage(props: { searchParams: Promise<SP> }) {
  const searchParams = await props.searchParams;
  const q = cleanQ(searchParams.q);
  if (!q) redirect("/videos");
  const page = parsePageParam(searchParams.page);
  const sort = parseSortParam(searchParams.sort);
  const data = await tubeServerFetch<TubeListResponse>(`/tube/videos${listQuery({ q, page, sort })}`, 300);

  return (
    <TubeListing
      h1={`Videos de “${q}”`}
      videos={data?.videos || []}
      page={page}
      hasMore={Boolean(data?.hasMore)}
      sort={sort}
      q={q}
      hrefFor={(p) => `/videos/buscar${listQuery({ q, page: p.page, sort: p.sort })}`}
      breadcrumbs={[
        { name: "Inicio", path: "/" },
        { name: "Videos", path: "/videos" },
      ]}
    />
  );
}
