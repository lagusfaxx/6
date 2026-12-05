import Link from "next/link";
import { Clock, ExternalLink, Globe, MapPin, Navigation, Phone, Star } from "lucide-react";
import CafeCard from "./CafeCard";
import CafeGallery from "./CafeGallery";
import CafeReviewForm from "./CafeReviewForm";
import { Breadcrumbs, JsonLd, breadcrumbLd } from "../motels/MotelSeo";
import { getComuna } from "../../lib/comunas";
import {
  CAFES_PATH,
  cafeHref,
  comunaName,
  formatRating,
  hoursToSchema,
  siteUrl,
  type CafeCard as Cafe,
  type CafeDetailResponse,
} from "../../lib/cafes";

function Stars({ value, size = "h-4 w-4" }: { value: number; size?: string }) {
  return (
    <span className="flex" aria-label={`${formatRating(value)} de 5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} className={`${size} ${value >= n - 0.25 ? "fill-amber-400 text-amber-400" : value >= n - 0.75 ? "fill-amber-400/50 text-amber-400" : "text-white/20"}`} />
      ))}
    </span>
  );
}

const DAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

export default function CafeDetailView({ data, nearby }: { data: CafeDetailResponse; nearby: Array<Cafe & { distanceKm: number }> }) {
  const { cafe, rating, ratingCount, reviews } = data;
  const comuna = getComuna(cafe.comuna);
  const place = comunaName(cafe.comuna);
  const path = cafeHref(cafe);
  const todayName = DAYS[new Date(new Date().toLocaleString("en-US", { timeZone: "America/Santiago" })).getDay()];

  const mapQuery = cafe.latitude != null && cafe.longitude != null ? `${cafe.latitude},${cafe.longitude}` : `${cafe.name}, ${cafe.address}`;
  const directions =
    `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(cafe.latitude != null ? `${cafe.latitude},${cafe.longitude}` : `${cafe.name}, ${cafe.address}`)}` +
    (cafe.googlePlaceId ? `&destination_place_id=${encodeURIComponent(cafe.googlePlaceId)}` : "");
  const embed = `https://maps.google.com/maps?q=${encodeURIComponent(cafe.googlePlaceId ? `${cafe.name}, ${cafe.address}` : mapQuery)}&z=17&hl=es&output=embed`;

  const crumbs = [
    { name: "Inicio", path: "/" },
    { name: "Café con piernas", path: CAFES_PATH },
    { name: place, path: `${CAFES_PATH}/${cafe.comuna}` },
    { name: cafe.name },
  ];

  const ownPhotos = cafe.photos.filter((p) => p.source === "uzeed").map((p) => p.url);
  const hours = hoursToSchema(cafe.openingHours);

  return (
    <article className="-mx-4 -mt-4 px-4 pb-16 text-white">
      <div className="mx-auto max-w-6xl pt-6">
        <Breadcrumbs items={crumbs} />
        <h1 className="mt-3 text-2xl font-bold tracking-tight sm:text-3xl">{cafe.name}</h1>
        <p className="mt-1.5 flex items-start gap-1.5 text-sm text-white/55">
          <MapPin className="mt-0.5 h-4 w-4 shrink-0" />
          <span>Café con piernas en {place} · {cafe.address}</span>
        </p>

        <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
          {cafe.googleRating != null && (
            <span className="flex items-center gap-2">
              <span className="font-semibold">{formatRating(cafe.googleRating)}</span>
              <Stars value={cafe.googleRating} />
              <span className="text-white/50">
                {cafe.googleRatingCount?.toLocaleString("es-CL")} reseñas en Google
              </span>
            </span>
          )}
          {rating != null && ratingCount > 0 && (
            <a href="#opiniones" className="flex items-center gap-2 text-white/70 hover:text-white">
              <span className="font-semibold text-white">{formatRating(rating)}</span>
              <Stars value={rating} />
              <span className="text-white/50">{ratingCount} {ratingCount === 1 ? "opinión" : "opiniones"} en UZEED</span>
            </a>
          )}
        </div>

        <div className="mt-5">
          <CafeGallery photos={cafe.photos} name={cafe.name} />
        </div>

        <div className="mt-6 flex flex-wrap gap-2">
          <a href={directions} target="_blank" rel="noopener nofollow" className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:brightness-110">
            <Navigation className="h-4 w-4" /> Cómo llegar
          </a>
          {cafe.phone && (
            <a href={`tel:${cafe.phone.replace(/[^\d+]/g, "")}`} className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2.5 text-sm text-white/85 transition hover:bg-white/10">
              <Phone className="h-4 w-4" /> {cafe.phone}
            </a>
          )}
          {cafe.websiteUrl && (
            <a href={cafe.websiteUrl} target="_blank" rel="noopener nofollow" className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2.5 text-sm text-white/85 transition hover:bg-white/10">
              <Globe className="h-4 w-4" /> Sitio web
            </a>
          )}
          {cafe.googleMapsUri && (
            <a href={cafe.googleMapsUri} target="_blank" rel="noopener nofollow" className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2.5 text-sm text-white/85 transition hover:bg-white/10">
              <ExternalLink className="h-4 w-4" /> Ver en Google Maps
            </a>
          )}
        </div>

        <div className="mt-10 grid gap-10 lg:grid-cols-[1fr_340px]">
          <div className="min-w-0 space-y-10">
            <section>
              <h2 className="text-lg font-semibold text-white/90">Sobre {cafe.name}</h2>
              {cafe.description ? (
                <div className="mt-3 space-y-3 text-sm leading-relaxed text-white/65">
                  {cafe.description.split(/\n{2,}/).map((p, i) => <p key={i}>{p}</p>)}
                </div>
              ) : (
                <p className="mt-3 text-sm leading-relaxed text-white/65">
                  {cafe.name} es un café con piernas en {place}
                  {comuna && !comuna.isMetro && comuna.region ? `, ${comuna.region}` : ""}, ubicado en {cafe.address.split(",")[0]}.
                  {cafe.googleRating != null && cafe.googleRatingCount
                    ? ` Tiene una calificación de ${cafe.googleRating.toLocaleString("es-CL")} estrellas en Google sobre ${cafe.googleRatingCount.toLocaleString("es-CL")} reseñas.`
                    : ""}
                  {cafe.openingHours?.length ? " Revisa el horario de atención y cómo llegar en esta ficha." : ""}
                </p>
              )}
            </section>

            {cafe.googleReviews.length > 0 && (
              <section>
                <div className="flex items-baseline justify-between gap-3">
                  <h2 className="text-lg font-semibold text-white/90">Reseñas en Google</h2>
                  {cafe.googleMapsUri && (
                    <a href={cafe.googleMapsUri} target="_blank" rel="noopener nofollow" className="shrink-0 text-[13px] text-amber-200/80 hover:text-amber-100">Ver todas en Google</a>
                  )}
                </div>
                <ul className="mt-4 space-y-3">
                  {cafe.googleReviews.map((r, i) => (
                    <li key={i} className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4">
                      <div className="flex items-center justify-between gap-3">
                        <span className="flex min-w-0 items-center gap-2">
                          {r.authorPhoto ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={r.authorPhoto} alt="" className="h-7 w-7 shrink-0 rounded-full" loading="lazy" referrerPolicy="no-referrer" />
                          ) : (
                            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/10 text-xs font-semibold text-white/70">{r.author[0]}</span>
                          )}
                          {r.authorUri ? (
                            <a href={r.authorUri} target="_blank" rel="noopener nofollow ugc" className="truncate text-sm font-medium text-white/85 hover:underline">{r.author}</a>
                          ) : (
                            <span className="truncate text-sm font-medium text-white/85">{r.author}</span>
                          )}
                        </span>
                        <span className="shrink-0 text-[12px] text-white/40">{r.relativeTime}</span>
                      </div>
                      <div className="mt-2"><Stars value={r.rating} size="h-3.5 w-3.5" /></div>
                      {r.text && <p className="mt-2 text-sm leading-relaxed text-white/65">{r.text}</p>}
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-right text-[11px] text-white/35">Reseñas y calificación: Google</p>
              </section>
            )}

            <section id="opiniones">
              <h2 className="text-lg font-semibold text-white/90">Opiniones en UZEED</h2>
              <div className="mt-4">
                <CafeReviewForm slug={cafe.slug} path={path} />
              </div>
              {reviews.length > 0 ? (
                <ul className="mt-4 space-y-3">
                  {reviews.map((r) => (
                    <li key={r.id} className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4">
                      <div className="flex items-center justify-between gap-3">
                        <span className="truncate text-sm font-medium text-white/85">{r.author}</span>
                        <time dateTime={r.createdAt} className="shrink-0 text-[12px] text-white/40">
                          {new Date(r.createdAt).toLocaleDateString("es-CL", { day: "numeric", month: "short", year: "numeric" })}
                        </time>
                      </div>
                      <div className="mt-2"><Stars value={r.stars} size="h-3.5 w-3.5" /></div>
                      {r.comment && <p className="mt-2 text-sm leading-relaxed text-white/65">{r.comment}</p>}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-3 text-sm text-white/45">Aún no hay opiniones de usuarios de UZEED. Sé el primero.</p>
              )}
            </section>
          </div>

          <aside className="space-y-6">
            {cafe.openingHours && cafe.openingHours.length > 0 && (
              <section className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4">
                <h2 className="flex items-center gap-2 text-[15px] font-semibold text-white/90"><Clock className="h-4 w-4 text-amber-300" /> Horario</h2>
                <ul className="mt-3 space-y-1.5 text-[13px]">
                  {cafe.openingHours.map((line) => {
                    const [day, ...rest] = line.split(":");
                    const isToday = day.trim().toLowerCase() === todayName;
                    return (
                      <li key={line} className={`flex justify-between gap-3 ${isToday ? "font-semibold text-white" : "text-white/60"}`}>
                        <span className="capitalize">{day}</span>
                        <span className="text-right">{rest.join(":").trim()}</span>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.02]">
              <iframe
                title={`Mapa de ${cafe.name}`}
                src={embed}
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
                className="block h-72 w-full border-0"
              />
              <div className="p-4">
                <p className="text-[13px] text-white/60">{cafe.address}</p>
                <a href={directions} target="_blank" rel="noopener nofollow" className="mt-2 inline-flex items-center gap-1.5 text-[13px] font-medium text-amber-200 hover:text-amber-100">
                  <Navigation className="h-3.5 w-3.5" /> Cómo llegar
                </a>
              </div>
            </section>
          </aside>
        </div>

        {nearby.length > 0 && (
          <section className="mt-14">
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="text-lg font-semibold text-white/90">Otros cafés con piernas cerca</h2>
              <Link href={`${CAFES_PATH}/${cafe.comuna}`} className="shrink-0 text-sm text-amber-200/80 hover:text-amber-100">Ver todos en {place}</Link>
            </div>
            <div className="mt-4 grid grid-cols-1 gap-x-5 gap-y-8 min-[480px]:grid-cols-2 lg:grid-cols-4">
              {nearby.map((c) => <CafeCard key={c.id} cafe={c} distanceKm={c.distanceKm} />)}
            </div>
          </section>
        )}
      </div>

      <JsonLd data={breadcrumbLd(crumbs)} />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "CafeOrCoffeeShop",
          "@id": `${siteUrl(path)}#cafe`,
          name: cafe.name,
          url: siteUrl(path),
          ...(cafe.description ? { description: cafe.description.slice(0, 500) } : {}),
          ...(ownPhotos.length ? { image: ownPhotos.slice(0, 5) } : {}),
          ...(cafe.phone ? { telephone: cafe.phone } : {}),
          address: {
            "@type": "PostalAddress",
            streetAddress: cafe.address.split(",")[0],
            addressLocality: place,
            ...(comuna?.region ? { addressRegion: comuna.region } : {}),
            addressCountry: "CL",
          },
          ...(cafe.latitude != null && cafe.longitude != null
            ? { geo: { "@type": "GeoCoordinates", latitude: cafe.latitude, longitude: cafe.longitude } }
            : {}),
          ...(hours.length ? { openingHours: hours } : {}),
          ...(cafe.googleMapsUri ? { hasMap: cafe.googleMapsUri } : {}),
          // Sólo opiniones propias de UZEED (las de Google no se pueden marcar).
          ...(rating != null && ratingCount > 0
            ? {
                aggregateRating: { "@type": "AggregateRating", ratingValue: rating, reviewCount: ratingCount, bestRating: 5, worstRating: 1 },
                review: reviews.slice(0, 5).map((r) => ({
                  "@type": "Review",
                  author: { "@type": "Person", name: r.author },
                  datePublished: r.createdAt.slice(0, 10),
                  reviewRating: { "@type": "Rating", ratingValue: r.stars, bestRating: 5, worstRating: 1 },
                  ...(r.comment ? { reviewBody: r.comment } : {}),
                })),
              }
            : {}),
        }}
      />
    </article>
  );
}
