import type { Metadata } from "next";
import { redirect } from "next/navigation";
import FotosListing from "../../../components/tube/photos/FotosListing";
import { parsePageParam, parseSortParam } from "../../../lib/tube";

type SP = { q?: string; page?: string; sort?: string };

const cleanQ = (q: unknown) => (typeof q === "string" ? q.trim().replace(/\s+/g, " ").slice(0, 80) : "");

export async function generateMetadata(props: { searchParams: Promise<SP> }): Promise<Metadata> {
  const searchParams = await props.searchParams;
  const q = cleanQ(searchParams.q);
  return { title: q ? `Fotos de ${q}` : "Buscar fotos", robots: { index: false, follow: true }, alternates: { canonical: "/fotos" } };
}

export default async function FotosSearchPage(props: { searchParams: Promise<SP> }) {
  const searchParams = await props.searchParams;
  const q = cleanQ(searchParams.q);
  if (!q) redirect("/fotos");
  const page = parsePageParam(searchParams.page);
  const sort = parseSortParam(searchParams.sort);
  return (
    <FotosListing
      h1={`Fotos de “${q}”`}
      q={q}
      sort={sort}
      page={page}
      hrefFor={(p) => {
        const sp = new URLSearchParams({ q });
        if (p.sort && p.sort !== "recientes") sp.set("sort", p.sort);
        if (p.page && p.page > 1) sp.set("page", String(p.page));
        return `/fotos/buscar?${sp.toString()}`;
      }}
      breadcrumbs={[{ name: "Inicio", path: "/" }, { name: "Fotos", path: "/fotos" }]}
    />
  );
}
