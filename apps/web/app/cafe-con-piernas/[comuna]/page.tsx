import type { Metadata } from "next";
import { notFound } from "next/navigation";
import CafeLandingView from "../../../components/cafes/CafeLandingView";
import { COMUNAS, getComuna } from "../../../lib/comunas";
import { cafesForComuna, fetchCafeDirectory } from "../../../lib/cafes";

export const revalidate = 300;

type Props = { params: Promise<{ comuna: string }> };

export function generateStaticParams() {
  return COMUNAS.map((c) => ({ comuna: c.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { comuna: slug } = await params;
  const comuna = getComuna(slug);
  if (!comuna) return { title: "Café con piernas", robots: { index: false, follow: true } };
  const { inside } = cafesForComuna(await fetchCafeDirectory(), comuna);
  const title = inside.length
    ? `Café con piernas en ${comuna.name}: direcciones, mapa y horarios`
    : `Café con piernas cerca de ${comuna.name}`;
  const description = inside.length
    ? `${inside.length} ${inside.length === 1 ? "café con piernas" : "cafés con piernas"} en ${comuna.name} con dirección, mapa, horario, fotos y calificaciones de Google y de usuarios de UZEED.`
    : `Cafés con piernas cerca de ${comuna.name}: dirección, mapa, horario y calificaciones en UZEED.`;
  return {
    title,
    description,
    keywords: [`café con piernas ${comuna.name.toLowerCase()}`, `cafe con piernas ${comuna.name.toLowerCase()}`, `cafés con piernas en ${comuna.name.toLowerCase()}`],
    alternates: { canonical: `/cafe-con-piernas/${comuna.slug}` },
    /* Sólo se indexan las comunas con cafés propios: las demás serían páginas casi vacías. */
    robots: inside.length ? undefined : { index: false, follow: true },
    openGraph: {
      title: `${title} | UZEED`,
      description,
      url: `https://uzeed.cl/cafe-con-piernas/${comuna.slug}`,
      type: "website",
      images: [{ url: "https://uzeed.cl/brand/isotipo-new.png", width: 720, height: 720, alt: `Café con piernas en ${comuna.name}` }],
    },
  };
}

export default async function CafesComunaPage({ params }: Props) {
  const { comuna: slug } = await params;
  const comuna = getComuna(slug);
  if (!comuna) notFound();
  const all = await fetchCafeDirectory();
  const { inside, nearby } = cafesForComuna(all, comuna);
  return <CafeLandingView all={all} comuna={comuna} cafes={inside} nearby={nearby} />;
}
