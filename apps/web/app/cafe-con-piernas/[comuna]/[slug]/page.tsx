import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import CafeDetailView from "../../../../components/cafes/CafeDetailView";
import { distanceKm } from "../../../../lib/comunas";
import { cafeHref, comunaName, fetchCafe, fetchCafeDirectory, formatRating } from "../../../../lib/cafes";

export const revalidate = 300;

type Props = { params: Promise<{ comuna: string; slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const data = await fetchCafe(slug);
  if (!data) return { title: "Café con piernas", robots: { index: false, follow: true } };
  const { cafe } = data;
  const place = comunaName(cafe.comuna);
  const title = `${cafe.name}, café con piernas en ${place}`;
  const description = [
    `${cafe.name}: café con piernas en ${cafe.address.split(",")[0]}, ${place}.`,
    cafe.googleRating != null && cafe.googleRatingCount ? `${formatRating(cafe.googleRating)} estrellas en Google (${cafe.googleRatingCount.toLocaleString("es-CL")} reseñas).` : null,
    cafe.openingHours?.length ? "Horario, mapa, fotos y cómo llegar." : "Mapa, fotos y cómo llegar.",
  ]
    .filter(Boolean)
    .join(" ");
  const own = cafe.photos.find((p) => p.source === "uzeed");
  return {
    title,
    description,
    alternates: { canonical: cafeHref(cafe) },
    openGraph: {
      title: `${title} | UZEED`,
      description,
      url: `https://uzeed.cl${cafeHref(cafe)}`,
      type: "website",
      images: [{ url: own?.url || "https://uzeed.cl/brand/isotipo-new.png", alt: cafe.name }],
    },
  };
}

export default async function CafePage({ params }: Props) {
  const { comuna, slug } = await params;
  const data = await fetchCafe(slug);
  if (!data) notFound();
  /* Una sola URL por café: si cambió de comuna, redirige a la nueva. */
  if (data.cafe.comuna !== comuna) permanentRedirect(cafeHref(data.cafe));

  const { cafe } = data;
  const all = await fetchCafeDirectory();
  const nearby =
    cafe.latitude != null && cafe.longitude != null
      ? all
          .filter((c) => c.id !== cafe.id && c.latitude != null && c.longitude != null)
          .map((c) => ({ ...c, distanceKm: distanceKm(cafe.latitude as number, cafe.longitude as number, c.latitude as number, c.longitude as number) }))
          .filter((c) => c.distanceKm <= 5)
          .sort((a, b) => a.distanceKm - b.distanceKm)
          .slice(0, 4)
      : [];
  return <CafeDetailView data={data} nearby={nearby} />;
}
