import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import FotosListing from "../../../../components/tube/photos/FotosListing";
import { TUBE_CATEGORIES, findTubeCategory, parsePageParam, parseSortParam } from "../../../../lib/tube";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ page?: string; sort?: string }> };

export const revalidate = 900;

export function generateStaticParams() {
  return TUBE_CATEGORIES.map((c) => ({ slug: c.slug }));
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const params = await props.params;
  const searchParams = await props.searchParams;
  const cat = findTubeCategory(params.slug);
  if (!cat) return { title: "Categoría no encontrada", robots: { index: false } };
  const page = parsePageParam(searchParams.page);
  const base = `/fotos/categoria/${cat.slug}`;
  const title = `Fotos porno de ${cat.name.toLowerCase()}${page > 1 ? ` – página ${page}` : ""}`;
  const description = `Álbumes de fotos de ${cat.name.toLowerCase()} gratis: chicas reales y modelos verificadas en UZEED Hot.`;
  return {
    title,
    description,
    alternates: { canonical: page > 1 ? `${base}?page=${page}` : base },
    openGraph: { title: `${title} | UZEED Hot`, description, url: base, type: "website", siteName: "UZEED", locale: "es_CL" },
    other: { rating: "adult" },
  };
}

export default async function FotosCategoryPage(props: Props) {
  const params = await props.params;
  const searchParams = await props.searchParams;
  const cat = findTubeCategory(params.slug);
  if (!cat) notFound();
  const page = parsePageParam(searchParams.page);
  const sort = parseSortParam(searchParams.sort);
  const base = `/fotos/categoria/${cat.slug}`;
  return (
    <FotosListing
      h1={`Fotos de ${cat.name.toLowerCase()}`}
      intro={<p>Álbumes de fotos de {cat.name.toLowerCase()}. ¿Buscas en movimiento? <Link href={`/videos/categoria/${cat.slug}`} className="text-fuchsia-300 hover:underline">Videos de {cat.name.toLowerCase()}</Link>.</p>}
      category={cat.slug}
      sort={sort}
      page={page}
      hrefFor={(p) => {
        const sp = new URLSearchParams();
        if (p.sort && p.sort !== "recientes") sp.set("sort", p.sort);
        if (p.page && p.page > 1) sp.set("page", String(p.page));
        const s = sp.toString();
        return `${base}${s ? `?${s}` : ""}`;
      }}
      breadcrumbs={[{ name: "Inicio", path: "/" }, { name: "Fotos", path: "/fotos" }, { name: cat.name, path: base }]}
    />
  );
}
