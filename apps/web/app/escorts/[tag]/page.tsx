import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import DirectoryPage from "../../../components/DirectoryPage";
import DirectorySeoLinks, { cityHasProfiles, getCityStats, type CityStats } from "../../../components/DirectorySeoLinks";
import { getCity } from "../../../lib/cities";
import { CITY_SEO, getTagLanding, tagFilter, type SeoCopy } from "../../../lib/escortSearchLandings";
import { TEMPLATE_TAG_SEO } from "../../../lib/escortSemrushSeo";
import { jsonLdString } from "../../../lib/jsonLd";
import DirectorySkeleton from "../../../components/DirectorySkeleton";

type Props = { params: Promise<{ tag: string }> };

const OG_IMAGE = "https://uzeed.cl/brand/isotipo-new.png";

function buildMetadata(path: string, title: string, description: string, alt: string, extra: Partial<Metadata> = {}): Metadata {
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: {
      title: `${title} | UZEED`,
      description,
      url: `https://uzeed.cl${path}`,
      type: "website",
      images: [{ url: OG_IMAGE, width: 720, height: 720, alt }],
    },
    twitter: {
      card: "summary_large_image",
      title: `${title} | UZEED`,
      description,
      images: [OG_IMAGE],
    },
    ...extra,
  };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { tag } = await params;

  // ── Landing de ciudad (/escorts/santiago, /escorts/las-condes …) ──
  const city = getCity(tag);
  if (city) {
    const seo = CITY_SEO[city.slug];
    // Sin perfiles PROPIOS de la comuna (no basta con tener cerca), el título
    // no promete "verificadas hoy" en ella: la página muestra las más
    // cercanas con su distancia (ver DirectorySeoLinks).
    const hasProfiles = await cityHasProfiles(city.lat, city.lng, city.name);
    const title = seo?.title && hasProfiles
      ? seo.title
      : hasProfiles
        ? `Escorts en ${city.name} - Verificadas Hoy`
        : `Escorts en ${city.name} y alrededores`;
    const description = seo?.description && hasProfiles
      ? seo.description
      : hasProfiles
        ? `Escorts y putas verificadas en ${city.name}${city.region ? `, ${city.region}` : ""}. Fotos reales, contacto directo por WhatsApp y disponibilidad hoy en UZEED.`
        : `Escorts verificadas cerca de ${city.name}${city.region ? `, ${city.region}` : ""}: perfiles con fotos reales en las ciudades más cercanas y contacto directo en UZEED.`;
    return buildMetadata(`/escorts/${city.slug}`, title, description, `UZEED Escorts ${city.name}`,
      seo ? { keywords: seo.keywords } : {});
  }

  // ── Landing curada (a-domicilio, hombres, trans, maduras …) ──
  const landing = getTagLanding(tag);
  if (landing) {
    return buildMetadata(`/escorts/${landing.slug}`, landing.title, landing.description, `UZEED ${landing.name}`,
      { keywords: landing.keywords });
  }

  // ── Landing por atributo/servicio (tetona, anal, colombiana …) ──
  const label = tag.charAt(0).toUpperCase() + tag.slice(1).replace(/-/g, " ");
  return buildMetadata(
    `/escorts/${tag}`,
    `Escorts ${label} en Chile - Verificadas Hoy`,
    `Escorts y putas ${label.toLowerCase()} verificadas en Santiago, Viña del Mar y todo Chile. Fotos reales, contacto directo y disponibilidad hoy en UZEED.`,
    `UZEED Escorts ${label}`,
  );
}

function breadcrumbJsonLd(name: string) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Inicio", item: "https://uzeed.cl" },
      { "@type": "ListItem", position: 2, name: "Escorts", item: "https://uzeed.cl/escorts" },
      { "@type": "ListItem", position: 3, name },
    ],
  };
}

const clp = (n: number) => `$${n.toLocaleString("es-CL")}`;

function listEs(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} y ${items[items.length - 1]}`;
}

/** Preguntas frecuentes armadas sólo con datos reales de la comuna. */
function cityDataFaq(cityName: string, st: CityStats): SeoCopy["faq"] {
  const faq: SeoCopy["faq"] = [
    {
      question: `¿Cuántas escorts hay en ${cityName}?`,
      answer: `Hoy hay ${st.count} ${st.count === 1 ? "escort publicada" : "escorts publicadas"} en ${cityName} en UZEED. La lista se actualiza sola cuando una profesional publica, pausa o vence su perfil.`,
    },
  ];
  if (st.rateMin != null && st.rateMax != null) {
    faq.push({
      question: `¿Cuánto cobra una escort en ${cityName}?`,
      answer:
        st.rateMin === st.rateMax
          ? `La tarifa publicada en ${cityName} es de ${clp(st.rateMin)}. Cada profesional fija la suya; revisa la ficha antes de escribir.`
          : `Las tarifas publicadas en ${cityName} van de ${clp(st.rateMin)} a ${clp(st.rateMax)}, con una mediana de ${clp(st.rateMedian!)} (${st.withRate} de ${st.count} perfiles publican tarifa). Cada profesional fija la suya.`,
    });
  }
  if (st.sectors.length > 0) {
    faq.push({
      question: `¿En qué sectores de ${cityName} atienden?`,
      answer: `Los perfiles de ${cityName} están cerca del metro ${listEs(st.sectors.map((x) => x.name))}. La ubicación exacta la acuerdas directamente con la profesional.`,
    });
  }
  return faq;
}

/** Bloque de datos de la comuna (reemplaza al texto de plantilla). */
function CityFacts({ cityName, region, st }: { cityName: string; region?: string; st: CityStats }) {
  return (
    <section className="max-w-4xl mx-auto px-4 pb-4 pt-8 text-white/60 text-sm leading-relaxed">
      <h2 className="text-xl font-bold text-white/80 mb-3">Escorts en {cityName} hoy</h2>
      <ul className="grid gap-2 sm:grid-cols-2">
        <li>
          <strong className="text-white/80">{st.count}</strong>{" "}
          {st.count === 1 ? "escort publicada" : "escorts publicadas"} en {cityName}
          {region ? `, ${region}` : ""}.
        </li>
        {st.rateMin != null && st.rateMax != null && (
          <li>
            Tarifas publicadas:{" "}
            <strong className="text-white/80">
              {st.rateMin === st.rateMax ? clp(st.rateMin) : `${clp(st.rateMin)} a ${clp(st.rateMax)}`}
            </strong>
            {st.withRate < st.count ? ` (${st.withRate} de ${st.count} publican tarifa)` : ""}.
          </li>
        )}
        {st.ageMin != null && st.ageMax != null && (
          <li>
            Edades: {st.ageMin === st.ageMax ? `${st.ageMin} años` : `de ${st.ageMin} a ${st.ageMax} años`}.
          </li>
        )}
        {st.sectors.length > 0 && (
          <li>
            Sectores: cerca del metro {listEs(st.sectors.map((x) => (x.count > 1 ? `${x.name} (${x.count})` : x.name)))}.
          </li>
        )}
        {st.services.length > 0 && (
          <li className="sm:col-span-2">
            Servicios más publicados: {listEs(st.services.map((x) => `${x.name} (${x.count})`))}.
          </li>
        )}
      </ul>
    </section>
  );
}

/** Texto, FAQ y enlaces relacionados de una landing con copy propio. */
function SeoCopySection({ seo }: { seo: Pick<SeoCopy, "h1" | "paragraphs" | "faq" | "related"> }) {
  const faqJsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: seo.faq.map((f) => ({
      "@type": "Question",
      name: f.question,
      acceptedAnswer: { "@type": "Answer", text: f.answer },
    })),
  };
  return (
    <section className="max-w-4xl mx-auto px-4 pb-12 pt-8 text-white/60 text-sm leading-relaxed">
      {seo.faq.length > 0 && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(faqJsonLd) }} />
      )}
      <h2 className="text-xl font-bold text-white/80 mb-3">{seo.h1}</h2>
      {seo.paragraphs.map((p, i) => (
        <p key={i} className="mb-4">{p}</p>
      ))}
      {seo.faq.length > 0 && (
        <div className="mt-8">
          <h3 className="text-base font-semibold text-white/70 mb-3">Preguntas Frecuentes</h3>
          {seo.faq.map((f, i) => (
            <details key={i} className="mb-3 group">
              <summary className="cursor-pointer font-medium text-white/70 group-open:text-fuchsia-300 transition-colors">
                {f.question}
              </summary>
              <p className="mt-1 pl-4 text-white/50">{f.answer}</p>
            </details>
          ))}
        </div>
      )}
      {seo.related.length > 0 && (
        <nav className="mt-8" aria-label="Búsquedas relacionadas">
          <h3 className="text-base font-semibold text-white/70 mb-3">Búsquedas relacionadas</h3>
          <ul className="flex flex-wrap gap-2">
            {seo.related.map((r) => (
              <li key={r.href}>
                <Link
                  href={r.href}
                  className="inline-block rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-sm text-white/60 hover:text-fuchsia-300 hover:border-fuchsia-500/30 transition"
                >
                  {r.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </section>
  );
}

export default async function EscortsTagPage({ params }: Props) {
  const { tag } = await params;

  // ─────────────────────────────────────────────────────────────
  // Landing de CIUDAD: /escorts/{ciudad}
  // Resultados filtrados por ubicación (coords de la ciudad), canonical
  // propio y contenido único. Reemplaza a ?city= (inerte y canonicalizado
  // a /escorts).
  // ─────────────────────────────────────────────────────────────
  const city = getCity(tag);
  if (city) {
    const seo = CITY_SEO[city.slug];
    const [hasOwn, stats] = await Promise.all([
      cityHasProfiles(city.lat, city.lng, city.name),
      getCityStats(city.lat, city.lng, city.name),
    ]);
    // Una sola FAQ por página: primero las respuestas con datos reales de la
    // comuna y después las del copy propio, si lo hay.
    const dataFaq = stats ? cityDataFaq(city.name, stats) : [];
    return (
      <>
        <Suspense fallback={<DirectorySkeleton />}>
          <DirectoryPage
            key={`escort-city-${city.slug}`}
            entityType="professional"
            categorySlug="escort"
            title={`Escorts en ${city.name}`}
            city={{ name: city.name, lat: city.lat, lng: city.lng }}
            withMap={false}
            defaultGender="FEMALE"
          />
        </Suspense>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: jsonLdString(breadcrumbJsonLd(`Escorts en ${city.name}`)) }}
        />
        {/* Perfiles de la comuna primero (o, si no tiene, las más cercanas
            con distancia real e invitación a publicar). */}
        <DirectorySeoLinks
          heading={`Escorts en ${city.name}`}
          lat={city.lat}
          lng={city.lng}
          cityName={city.name}
        />
        {hasOwn && stats && <CityFacts cityName={city.name} region={city.region} st={stats} />}
        {/* Comuna sin perfiles propios: página corta y honesta, sin texto de
            plantilla ni promesas de "verificadas en X". */}
        {hasOwn && seo && <SeoCopySection seo={{ ...seo, faq: [...dataFaq, ...seo.faq] }} />}
        {hasOwn && !seo && dataFaq.length > 0 && (
          <SeoCopySection seo={{ h1: `Preguntas sobre escorts en ${city.name}`, paragraphs: [], faq: dataFaq, related: [] }} />
        )}
      </>
    );
  }

  // ─────────────────────────────────────────────────────────────
  // Landing de ATRIBUTO: /escorts/{tag}
  // El filtro sale de lib/escortSearchLandings: tags de perfil o de
  // servicio, género, a domicilio (acceptsOutcalls) o maduras (edad >= 40,
  // calculada por la API, nunca un tag manual).
  // ─────────────────────────────────────────────────────────────
  const filter = tagFilter(tag);
  const landing = getTagLanding(tag);
  const label = tag.charAt(0).toUpperCase() + tag.slice(1).replace(/-/g, " ");
  const name = landing?.name ?? `Escorts ${label}`;
  /* Plantilla con texto sumado (ej. /escorts/pelirroja): el título no cambia
     porque la página ya recibe clics con él. */
  const templateSeo = !landing && Object.prototype.hasOwnProperty.call(TEMPLATE_TAG_SEO, tag) ? TEMPLATE_TAG_SEO[tag] : undefined;

  return (
    <>
      <Suspense fallback={<DirectorySkeleton />}>
        <DirectoryPage
          key={`escort-${tag}`}
          entityType="professional"
          categorySlug="escort"
          title={name}
          filter={filter}
          defaultGender={filter.gender}
          withMap={false}
        />
      </Suspense>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdString(breadcrumbJsonLd(name)) }}
      />
      {landing ? (
        <SeoCopySection seo={landing} />
      ) : (
        /* Server-rendered SEO text for long-tail indexing */
        <section className="max-w-4xl mx-auto px-4 pb-12 pt-8 text-white/60 text-sm leading-relaxed">
          <h2 className="text-xl font-bold text-white/80 mb-3">
            Escorts y Acompañantes {label} en Chile
          </h2>
          <p className="mb-4">
            Directorio de escorts y acompañantes {tag.replace(/-/g, " ")} verificadas en Chile. Encuentra
            perfiles con fotos reales en Santiago, Las Condes, Providencia, Viña del Mar
            y más de 20 ciudades. Contacto directo por WhatsApp y disponibilidad hoy.
          </p>
          <p>
            Usa los filtros de ubicación, servicios y disponibilidad inmediata para encontrar
            exactamente lo que buscas. Todos los perfiles son verificados con fotos reales.
          </p>
        </section>
      )}
      {templateSeo && <SeoCopySection seo={templateSeo} />}
      {/* Perfiles renderizados en servidor para indexación */}
      <DirectorySeoLinks heading={`Perfiles destacados: ${name}`} filter={filter} />
    </>
  );
}
