import type { Metadata } from "next";
import Link from "next/link";
import FotosListing from "../../components/tube/photos/FotosListing";
import { HOT_LANDINGS } from "../../lib/hotLandings";
import { TUBE_CATEGORIES, parsePageParam, parseSortParam } from "../../lib/tube";

type SP = { page?: string; sort?: string };

export const revalidate = 900;

const href = (p: { page?: number; sort?: string }) => {
  const sp = new URLSearchParams();
  if (p.sort && p.sort !== "recientes") sp.set("sort", p.sort);
  if (p.page && p.page > 1) sp.set("page", String(p.page));
  const s = sp.toString();
  return `/fotos${s ? `?${s}` : ""}`;
};

export async function generateMetadata(props: { searchParams: Promise<SP> }): Promise<Metadata> {
  const searchParams = await props.searchParams;
  const page = parsePageParam(searchParams.page);
  const title = page > 1 ? `Fotos porno gratis – página ${page}` : "Fotos porno gratis – álbumes de chicas reales";
  const description = "Álbumes de fotos porno gratis: chicas reales, amateurs y modelos verificadas. Nuevos álbumes cada día en UZEED Hot.";
  return {
    title,
    description,
    alternates: { canonical: page > 1 ? `/fotos?page=${page}` : "/fotos" },
    openGraph: { title: `${title} | UZEED Hot`, description, url: "/fotos", type: "website", siteName: "UZEED", locale: "es_CL" },
    other: { rating: "adult" },
  };
}

export default async function FotosPage(props: { searchParams: Promise<SP> }) {
  const searchParams = await props.searchParams;
  const page = parsePageParam(searchParams.page);
  const sort = parseSortParam(searchParams.sort);
  return (
    <FotosListing
      h1="Fotos porno"
      intro={<p>Álbumes de <strong>fotos porno gratis</strong>: chicas reales, amateurs y modelos verificadas. ¿Prefieres moverte? Mira los <Link href="/videos" className="text-fuchsia-300 hover:underline">videos</Link>.</p>}
      sort={sort}
      page={page}
      hrefFor={href}
      breadcrumbs={[{ name: "Inicio", path: "/" }, { name: "Fotos", path: "/fotos" }]}
      footer={
        <section className="mt-14 border-t border-white/[0.06] pt-8">
          <h2 className="mb-3 text-lg font-bold">Lo más buscado</h2>
          <div className="mb-8 flex flex-wrap gap-2">
            {HOT_LANDINGS.map((l) => (
              <Link key={l.slug} href={`/${l.slug}`} className="rounded-full bg-gradient-to-r from-fuchsia-600/25 to-violet-600/25 px-3.5 py-1.5 text-sm font-medium text-white/85">
                {l.h1}
              </Link>
            ))}
          </div>
          <h2 className="mb-3 text-lg font-bold">Categorías de fotos</h2>
          <ul className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3 lg:grid-cols-6">
            {TUBE_CATEGORIES.map((c) => (
              <li key={c.slug}>
                <Link href={`/fotos/categoria/${c.slug}`} className="block rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2 text-white/70 hover:border-fuchsia-500/40 hover:text-white">
                  Fotos {c.name.toLowerCase()}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      }
    />
  );
}
