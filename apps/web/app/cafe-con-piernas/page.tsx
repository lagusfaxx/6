import type { Metadata } from "next";
import CafeLandingView from "../../components/cafes/CafeLandingView";
import { fetchCafeDirectory } from "../../lib/cafes";

export const revalidate = 300;

export async function generateMetadata(): Promise<Metadata> {
  const all = await fetchCafeDirectory();
  const title = "Café con piernas en Santiago: direcciones, mapa y calificaciones";
  const description = all.length
    ? `${all.length} cafés con piernas en Santiago y Chile con dirección, mapa, horario, fotos y calificaciones de Google y de usuarios. Encuentra el más cercano en UZEED.`
    : "Directorio de cafés con piernas en Santiago y Chile: dirección, mapa, horario, fotos y calificaciones.";
  return {
    title,
    description,
    keywords: ["café con piernas", "cafe con piernas santiago", "cafés con piernas", "café con piernas centro", "café con piernas providencia"],
    alternates: { canonical: "/cafe-con-piernas" },
    robots: all.length ? undefined : { index: false, follow: true },
    openGraph: {
      title: `${title} | UZEED`,
      description,
      url: "https://uzeed.cl/cafe-con-piernas",
      type: "website",
      images: [{ url: "https://uzeed.cl/brand/isotipo-new.png", width: 720, height: 720, alt: "Café con piernas" }],
    },
  };
}

export default async function CafesPage() {
  const all = await fetchCafeDirectory();
  return <CafeLandingView all={all} comuna={null} cafes={all} />;
}
