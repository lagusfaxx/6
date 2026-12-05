import Link from "next/link";
import { Coffee } from "lucide-react";
import CafeCard from "./CafeCard";
import { Breadcrumbs, Faq, JsonLd, breadcrumbLd } from "../motels/MotelSeo";
import type { Comuna } from "../../lib/comunas";
import {
  CAFES_PATH,
  cafeFaq,
  cafeHref,
  comunasWithCafes,
  countCafesByComuna,
  hasRmCafes,
  siteUrl,
  type CafeCard as Cafe,
} from "../../lib/cafes";

/** Vista común de /cafe-con-piernas y /cafe-con-piernas/{comuna}. Todo SSR. */
export default function CafeLandingView({
  all,
  comuna,
  cafes,
  nearby = [],
}: {
  all: Cafe[];
  comuna: Comuna | null;
  cafes: Cafe[];
  nearby?: Array<Cafe & { distanceKm: number }>;
}) {
  const place = comuna ? comuna.name : "Chile";
  const counts = countCafesByComuna(all);
  const withCafes = comunasWithCafes(all);
  const path = comuna ? `${CAFES_PATH}/${comuna.slug}` : CAFES_PATH;
  const chips = withCafes.filter((c) => c.slug !== comuna?.slug).slice(0, 12);
  const showMetroChip = hasRmCafes(all) && comuna?.slug !== "santiago";

  const heading = comuna
    ? cafes.length || comuna.isMetro
      ? `Café con piernas en ${comuna.name}`
      : `Café con piernas cerca de ${comuna.name}`
    : "Café con piernas en Santiago y Chile";

  const crumbs = [
    { name: "Inicio", path: "/" },
    { name: "Café con piernas", path: comuna ? CAFES_PATH : undefined },
    ...(comuna ? [{ name: comuna.name }] : []),
  ];

  const rated = cafes.filter((c) => c.googleRating != null);
  const best = rated.length ? [...rated].sort((a, b) => (b.googleRating! - a.googleRating!) || ((b.googleRatingCount || 0) - (a.googleRatingCount || 0)))[0] : null;

  return (
    <div className="-mx-4 -mt-4 px-4 pb-16 text-white">
      <header className="mx-auto max-w-7xl pb-2 pt-6">
        <Breadcrumbs items={crumbs} />
        <h1 className="mt-3 text-2xl font-bold tracking-tight sm:text-3xl">{heading}</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-white/55">
          {cafes.length > 0 ? (
            <>
              {cafes.length} {cafes.length === 1 ? "café con piernas" : "cafés con piernas"}
              {comuna ? ` en ${comuna.name}` : ""} con dirección, mapa, horario, fotos y calificaciones de Google y de usuarios de UZEED.
            </>
          ) : comuna ? (
            <>Aún no hay cafés con piernas publicados en {comuna.name}.{nearby.length ? " Estos son los más cercanos." : ""}</>
          ) : (
            <>El directorio de cafés con piernas de Chile: dirección, mapa, horario y calificaciones.</>
          )}
        </p>
        {(chips.length > 0 || showMetroChip) && (
          <div className="-mx-4 mt-4 flex gap-2 overflow-x-auto px-4 pb-1 scrollbar-none">
            {showMetroChip && (
              <Link href={`${CAFES_PATH}/santiago`} className="shrink-0 rounded-full border border-white/10 bg-white/[0.04] px-3.5 py-1.5 text-[13px] text-white/70 transition hover:bg-white/10 hover:text-white">
                Todo Santiago
              </Link>
            )}
            {chips.map((c) => (
              <Link key={c.slug} href={`${CAFES_PATH}/${c.slug}`} className="shrink-0 rounded-full border border-white/10 bg-white/[0.04] px-3.5 py-1.5 text-[13px] text-white/70 transition hover:bg-white/10 hover:text-white">
                {c.name} <span className="text-white/35">{counts.get(c.slug)}</span>
              </Link>
            ))}
          </div>
        )}
      </header>

      {cafes.length > 0 && (
        <section className="mx-auto mt-6 max-w-7xl">
          <h2 className="sr-only">Listado</h2>
          <div className="grid grid-cols-1 gap-x-5 gap-y-8 min-[480px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {cafes.map((c, i) => (
              <CafeCard key={c.id} cafe={c} priority={i < 2} />
            ))}
          </div>
        </section>
      )}

      {nearby.length > 0 && (
        <section className="mx-auto mt-12 max-w-7xl">
          <h2 className="text-lg font-semibold text-white/90">{cafes.length ? `Otros cafés cerca de ${place}` : "Los más cercanos"}</h2>
          <div className="mt-4 grid grid-cols-1 gap-x-5 gap-y-8 min-[480px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {nearby.map((c) => (
              <CafeCard key={c.id} cafe={c} distanceKm={c.distanceKm} />
            ))}
          </div>
        </section>
      )}

      {cafes.length === 0 && nearby.length === 0 && (
        <div className="mx-auto mt-6 max-w-xl rounded-2xl border border-dashed border-white/10 bg-white/[0.02] px-6 py-10 text-center">
          <Coffee className="mx-auto h-8 w-8 text-white/25" />
          <p className="mt-3 font-semibold text-white/80">Aún no hay cafés con piernas {comuna ? `en ${comuna.name}` : "publicados"}</p>
          {comuna && (
            <Link href={CAFES_PATH} className="btn-secondary mt-4 inline-block px-4 py-2 text-sm">Ver todos</Link>
          )}
        </div>
      )}

      <section className="mx-auto mt-14 max-w-3xl text-sm leading-relaxed text-white/55">
        <h2 className="text-lg font-semibold text-white/90">
          {comuna ? `Cafés con piernas en ${comuna.name}` : "Qué es un café con piernas"}
        </h2>
        <p className="mt-3">
          El café con piernas es una tradición chilena que nació en el centro de Santiago en los años 70: cafeterías de barra
          atendidas por garzonas, donde se toma un espresso o un cortado de pie y se conversa. Hoy los hay de vitrinas abiertas,
          a la vista desde la calle, y de vidrios oscuros{comuna && !comuna.isMetro ? `, y ${comuna.name} tiene los suyos` : ", repartidos sobre todo en Santiago Centro y Providencia"}.
        </p>
        <p className="mt-3">
          En UZEED cada local tiene su ficha con la dirección, el mapa y cómo llegar, el horario de atención, fotos y la
          calificación pública en Google junto a las opiniones de usuarios de UZEED.
          {best && best.googleRating != null ? ` El mejor evaluado${comuna ? ` en ${comuna.name}` : ""} es ${best.name}, con ${best.googleRating.toLocaleString("es-CL")} estrellas en Google.` : ""}
        </p>
      </section>

      <Faq items={cafeFaq(place, cafes.length)} />

      {withCafes.length > 0 && (
        <section className="mx-auto mt-14 max-w-7xl border-t border-white/[0.06] pt-10">
          <h2 className="text-lg font-semibold text-white/90">Café con piernas por comuna</h2>
          <ul className="mt-4 grid grid-cols-2 gap-x-4 gap-y-1.5 sm:grid-cols-3 lg:grid-cols-5">
            {withCafes.map((c) => (
              <li key={c.slug}>
                <Link href={`${CAFES_PATH}/${c.slug}`} className="text-[13px] text-white/60 transition hover:text-amber-200">
                  Café con piernas en {c.name} <span className="text-white/35">({counts.get(c.slug)})</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <JsonLd data={breadcrumbLd(crumbs)} />
      {cafes.length > 0 && (
        <JsonLd
          data={{
            "@context": "https://schema.org",
            "@type": "ItemList",
            name: heading,
            url: siteUrl(path),
            numberOfItems: cafes.length,
            itemListElement: cafes.slice(0, 50).map((c, i) => ({ "@type": "ListItem", position: i + 1, url: siteUrl(cafeHref(c)), name: c.name })),
          }}
        />
      )}
    </div>
  );
}
