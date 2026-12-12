import Link from "next/link";
import { cleanProfileHref } from "../lib/profileUrl";
import { tagFilterParams, type TagFilter } from "../lib/escortSearchLandings";

/**
 * Lista de perfiles renderizada en el SERVIDOR para que Google indexe contenido
 * real (no solo el texto SEO) en las landings de ciudad y de tag. El listado
 * interactivo principal (DirectoryPage) es client-side y llega vacío al
 * crawler; esto garantiza enlaces internos y perfiles rastreables sin depender
 * de la ejecución de JavaScript.
 */

const DEFAULT_API =
  process.env.NEXT_PUBLIC_API_URL || process.env.API_URL || "https://api.uzeed.cl";

function apiBase(): string {
  return DEFAULT_API.replace(/\/+$/, "");
}

type ProfileSummary = {
  id: string;
  username?: string;
  displayName?: string | null;
  city?: string | null;
  serviceCategory?: string | null;
  distance?: number | null;
  age?: number | null;
  baseRate?: number | null;
  availableNow?: boolean;
  planExpired?: boolean;
  serviceTags?: string[];
  nearestMetro?: { name: string; lines?: string[] } | null;
};

/** Radio de una landing de ciudad: lo que cuenta como "en {ciudad}". */
const CITY_RADIUS_KM = 60;
/** Radio para mostrar las más cercanas cuando la ciudad no tiene perfiles. */
const NEARBY_RADIUS_KM = 200;

type Props = {
  heading: string;
  /** Coordenadas para landing de ciudad. */
  lat?: number;
  lng?: number;
  /** Tag de perfil/servicio para landing de atributo. */
  tag?: string;
  /** Filtro completo de una landing de atributo (gana sobre `tag`). */
  filter?: TagFilter;
  categorySlug?: string;
  entityType?: "professional" | "establishment" | "shop";
  /**
   * Nombre de la ciudad (landing de ciudad). Si no hay perfiles en el radio de
   * la ciudad, se dice así y se listan los más cercanos con su ciudad y
   * distancia reales, en vez de dejar la página vacía (soft 404).
   */
  cityName?: string;
};

/** null = la API falló (distinto de "no hay perfiles"). */
async function fetchProfiles(params: Record<string, string>): Promise<ProfileSummary[] | null> {
  try {
    const qs = new URLSearchParams(params).toString();
    const res = await fetch(`${apiBase()}/directory/search?${qs}`, {
      next: { revalidate: 600 },
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.results || [];
  } catch {
    return null;
  }
}

/**
 * Parámetros de la lista de una landing de ciudad: sólo mujeres (las landings
 * /escorts/{comuna} son de escorts mujeres; hombres y trans tienen las suyas)
 * y `city`, que hace que la API ponga primero los perfiles de esa comuna.
 */
function cityParams(lat: number, lng: number, radiusKm: number, cityName?: string): Record<string, string> {
  return {
    entityType: "professional",
    categorySlug: "escort",
    sort: "featured",
    // 120 (máximo de la API): alcanza para contar todas las de la comuna.
    limit: "120",
    gender: "FEMALE",
    lat: String(lat),
    lng: String(lng),
    radiusKm: String(radiusKm),
    ...(cityName ? { city: cityName } : {}),
  };
}

function normCity(value: string | null | undefined): string {
  return (value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
}

/** ¿El perfil es de esa comuna? Mismo criterio que la API (matchesSelectedCity). */
function inCity(profileCity: string | null | undefined, cityName: string): boolean {
  const a = normCity(profileCity);
  const b = normCity(cityName);
  if (!a || !b) return false;
  return a === b || a.includes(b) || b.includes(a);
}

/**
 * ¿Hay escorts publicadas EN la comuna (no sólo cerca)? Misma consulta que la
 * lista de la landing (el fetch se deduplica), para que el <title> y el texto
 * no prometan perfiles de la comuna que la página no tiene.
 */
export async function cityHasProfiles(lat: number, lng: number, cityName: string): Promise<boolean> {
  const profiles = await fetchProfiles(cityParams(lat, lng, CITY_RADIUS_KM, cityName));
  // Si la API falla no cambiamos el título por un error pasajero.
  if (profiles === null) return true;
  return profiles.some((p) => inCity(p.city, cityName) && !p.planExpired);
}

export type CityStats = {
  count: number;
  withRate: number;
  rateMin: number | null;
  rateMax: number | null;
  rateMedian: number | null;
  ageMin: number | null;
  ageMax: number | null;
  /** Estaciones de metro más cercanas a los perfiles, con cuántos hay en cada una. */
  sectors: Array<{ name: string; count: number }>;
  /** Servicios más publicados, con cuántos perfiles los ofrecen. */
  services: Array<{ name: string; count: number }>;
};

function topCounts(values: string[], max: number): Array<{ name: string; count: number }> {
  const m = new Map<string, number>();
  for (const v of values) m.set(v, (m.get(v) || 0) + 1);
  return [...m.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "es"))
    .slice(0, max);
}

/**
 * Datos reales de la comuna, calculados de los perfiles publicados en ella
 * (misma consulta que la lista; el fetch se deduplica). null si la API falla
 * o la comuna no tiene perfiles propios.
 */
export async function getCityStats(lat: number, lng: number, cityName: string): Promise<CityStats | null> {
  const profiles = await fetchProfiles(cityParams(lat, lng, CITY_RADIUS_KM, cityName));
  if (!profiles) return null;
  const own = profiles.filter((p) => inCity(p.city, cityName) && !p.planExpired);
  if (own.length === 0) return null;
  const rates = own
    .map((p) => p.baseRate)
    .filter((n): n is number => typeof n === "number" && n > 0)
    .sort((a, b) => a - b);
  const ages = own.map((p) => p.age).filter((n): n is number => typeof n === "number" && n >= 18);
  return {
    count: own.length,
    withRate: rates.length,
    rateMin: rates.length ? rates[0] : null,
    rateMax: rates.length ? rates[rates.length - 1] : null,
    rateMedian: rates.length ? rates[Math.floor((rates.length - 1) / 2)] : null,
    ageMin: ages.length ? Math.min(...ages) : null,
    ageMax: ages.length ? Math.max(...ages) : null,
    sectors: topCounts(own.map((p) => p.nearestMetro?.name).filter((n): n is string => Boolean(n)), 6),
    services: topCounts(own.flatMap((p) => p.serviceTags || []), 6),
  };
}

function ProfileLinks({ profiles, withDistance }: { profiles: ProfileSummary[]; withDistance?: boolean }) {
  return (
    <ul className="flex flex-wrap gap-2">
      {profiles.map((p) => (
        <li key={p.id}>
          <Link
            href={cleanProfileHref({ id: p.id, username: p.username, serviceCategory: p.serviceCategory, name: p.displayName || p.username, city: p.city })}
            className="inline-block rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-sm text-white/60 hover:text-fuchsia-300 hover:border-fuchsia-500/30 transition"
          >
            {p.displayName || p.username}
            {p.city ? ` — ${p.city}` : ""}
            {withDistance && typeof p.distance === "number" ? ` (a ${Math.round(p.distance)} km)` : ""}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/**
 * Landing de comuna: primero las escorts de la comuna y, aparte, las de los
 * alrededores con su distancia. Sin perfiles propios, se dice así y se listan
 * las más cercanas (NearbyProfiles).
 */
async function CityProfiles({ heading, cityName, lat, lng }: { heading: string; cityName: string; lat: number; lng: number }) {
  const profiles = await fetchProfiles(cityParams(lat, lng, CITY_RADIUS_KM, cityName));
  if (profiles === null) return null;
  const own = profiles.filter((p) => inCity(p.city, cityName) && !p.planExpired);
  if (own.length === 0) return <NearbyProfiles cityName={cityName} lat={lat} lng={lng} />;
  const around = profiles
    .filter((p) => !inCity(p.city, cityName) && !p.planExpired && typeof p.distance === "number")
    .sort((a, b) => (a.distance as number) - (b.distance as number))
    .slice(0, 20);

  return (
    <nav className="max-w-5xl mx-auto px-4 pb-8" aria-label={heading}>
      <h2 className="text-lg font-bold text-white/70 mb-3">{heading}</h2>
      <ProfileLinks profiles={own} />
      {around.length > 0 && (
        <>
          <h2 className="text-lg font-bold text-white/70 mt-6 mb-3">Escorts cerca de {cityName}</h2>
          <ProfileLinks profiles={around} withDistance />
        </>
      )}
    </nav>
  );
}

export default async function DirectorySeoLinks({
  heading,
  lat,
  lng,
  tag,
  filter,
  categorySlug = "escort",
  entityType = "professional",
  cityName,
}: Props) {
  if (cityName && typeof lat === "number" && typeof lng === "number") {
    return <CityProfiles heading={heading} cityName={cityName} lat={lat} lng={lng} />;
  }

  const params: Record<string, string> = {
    entityType,
    categorySlug,
    sort: "featured",
    limit: "30",
  };
  if (typeof lat === "number" && typeof lng === "number") {
    params.lat = String(lat);
    params.lng = String(lng);
    params.radiusKm = String(CITY_RADIUS_KM);
  }
  if (filter) Object.assign(params, tagFilterParams(filter));
  else if (tag) params.profileTags = tag;

  const profiles = (await fetchProfiles(params))?.slice(0, 30) ?? null;
  if (profiles === null) return null;
  if (profiles.length === 0) return null;

  return (
    <nav className="max-w-5xl mx-auto px-4 pb-8" aria-label={heading}>
      <h2 className="text-lg font-bold text-white/70 mb-3">{heading}</h2>
      <ul className="flex flex-wrap gap-2">
        {profiles.map((p) => (
          <li key={p.id}>
            <Link
              href={cleanProfileHref({ id: p.id, username: p.username, serviceCategory: p.serviceCategory, name: p.displayName || p.username, city: p.city })}
              className="inline-block rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-sm text-white/60 hover:text-fuchsia-300 hover:border-fuchsia-500/30 transition"
            >
              {p.displayName || p.username}
              {p.city ? ` — ${p.city}` : ""}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/**
 * Ciudad sin perfiles publicados: lo dice tal cual, muestra las escorts más
 * cercanas con su ciudad y distancia reales, e invita a publicar en la ciudad.
 */
async function NearbyProfiles({ cityName, lat, lng }: { cityName: string; lat: number; lng: number }) {
  const nearby = ((await fetchProfiles(cityParams(lat, lng, NEARBY_RADIUS_KM))) ?? [])
    .filter((p) => typeof p.distance === "number" && !p.planExpired)
    .sort((a, b) => (a.distance as number) - (b.distance as number))
    .slice(0, 12);

  return (
    <section className="max-w-5xl mx-auto px-4 pb-8" aria-label={`Escorts cerca de ${cityName}`}>
      <p className="text-sm text-white/60 mb-4">
        Aún no hay escorts publicadas en {cityName}.
        {nearby.length > 0 ? " Estas son las más cercanas:" : ""}
      </p>
      {nearby.length > 0 && (
        <>
          <h2 className="text-lg font-bold text-white/70 mb-3">Escorts cerca de {cityName}</h2>
          <ul className="flex flex-wrap gap-2 mb-6">
            {nearby.map((p) => (
              <li key={p.id}>
                <Link
                  href={cleanProfileHref({ id: p.id, username: p.username, serviceCategory: p.serviceCategory, name: p.displayName || p.username, city: p.city })}
                  className="inline-block rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-sm text-white/60 hover:text-fuchsia-300 hover:border-fuchsia-500/30 transition"
                >
                  {p.displayName || p.username}
                  {p.city ? ` — ${p.city}` : ""}
                  {` (a ${Math.round(p.distance as number)} km)`}
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="text-sm text-white/60">
        ¿Eres escort en {cityName}?{" "}
        <Link href="/publicar-anuncio-escort" className="text-fuchsia-300 hover:underline">
          Publica tu anuncio
        </Link>{" "}
        y aparece primera en esta página.
      </p>
    </section>
  );
}
