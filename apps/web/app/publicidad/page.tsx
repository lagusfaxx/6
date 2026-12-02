import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  BadgeCheck,
  BarChart3,
  Beer,
  BedDouble,
  Eye,
  Globe,
  ImageIcon,
  MapPin,
  MousePointerClick,
  Pill,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Users,
} from "lucide-react";
import AdSimulator from "../../components/publicidad/AdSimulator";
import { Faq, JsonLd, breadcrumbLd } from "../../components/motels/MotelSeo";
import { AD_RULES, PLAN_WHERE, clp, num, unitLabel, withComunaNames, type AdPlansData } from "../../lib/adPlans";

export const revalidate = 3600;

const SITE = "https://uzeed.cl";
const OG = `${SITE}/brand/isotipo-new.png`;
const TITLE = "Publicidad para adultos en Chile: anuncia tu negocio en UZEED";
const DESCRIPTION =
  "Publicidad en UZEED para moteles, sex shops, bares y páginas para adultos. Banners por comuna o en todo Chile, con revisión, estadísticas de vistas y clicks, y pago en línea. Simula tu campaña con nuestro tráfico real.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  keywords: [
    "publicidad para adultos chile",
    "publicidad sitio para adultos",
    "anunciar en uzeed",
    "publicidad para moteles",
    "publicidad sex shop",
    "banner publicidad chile",
    "publicidad por comuna",
    "anuncios para adultos",
  ],
  alternates: { canonical: "/publicidad" },
  openGraph: {
    title: `${TITLE} | UZEED`,
    description: DESCRIPTION,
    url: `${SITE}/publicidad`,
    type: "website",
    locale: "es_CL",
    images: [{ url: OG, width: 720, height: 720, alt: "Publicidad en UZEED" }],
  },
  twitter: { card: "summary_large_image", title: `${TITLE} | UZEED`, description: DESCRIPTION, images: [OG] },
  robots: { index: true, follow: true },
};

function serverApiBase(): string {
  return (process.env.API_URL_INTERNAL || process.env.NEXT_PUBLIC_API_URL || process.env.API_URL || "https://api.uzeed.cl").replace(/\/+$/, "");
}

async function fetchPlans(): Promise<AdPlansData | null> {
  try {
    const res = await fetch(`${serverApiBase()}/ads/plans`, { next: { revalidate: 3600 }, headers: { Accept: "application/json" } });
    if (!res.ok) return null;
    return withComunaNames(await res.json());
  } catch {
    return null;
  }
}

const FOR_WHO = [
  { Icon: BedDouble, title: "Moteles y hoteles por hora", text: "Aparece justo cuando el cliente busca compañía en tu comuna." },
  { Icon: ShoppingBag, title: "Sex shops y lencería", text: "Juguetes, lencería y preservativos para un público que ya está en el tema." },
  { Icon: Beer, title: "Bares, clubes y eventos", text: "Night clubs, despedidas de soltero y fiestas para adultos." },
  { Icon: Pill, title: "Farmacias y salud sexual", text: "Preservativos, test, clínicas y bienestar sexual." },
  { Icon: Globe, title: "Páginas y apps para adultos", text: "Sitios de cámaras, contenido o citas que buscan tráfico chileno." },
  { Icon: Smartphone, title: "Servicios para el público adulto", text: "Taxis y transporte nocturno, delivery, apps y más." },
];

const STEPS = [
  { n: 1, title: "Elige tu plan", text: "Por comuna, portada, listados, fichas o todo el sitio. Simula vistas y clicks antes de pagar." },
  { n: 2, title: "Sube tu banner", text: "Una imagen de 1200×1000 px con tu marca y el enlace a tu sitio, WhatsApp o Instagram." },
  { n: 3, title: "Lo revisamos", text: "El equipo revisa el banner y lo aprueba o te dice qué cambiar. Si no se aprueba, no pagas." },
  { n: 4, title: "Pagas y sale al aire", text: "Pagas en línea con Flow y tu banner aparece al instante. Sigues vistas y clicks día a día." },
];

const FAQ = [
  {
    q: "¿Cuánto cuesta anunciar en UZEED?",
    a: "Depende del plan: el exclusivo por comuna parte en $10.000 al mes, la portada y las fichas se cobran por mes y los listados de todo Chile por semana. En esta página ves el precio de cada plan y simulas el total según la duración.",
  },
  {
    q: "¿Qué pasa si mi banner no se aprueba?",
    a: "No pagas nada: primero se revisa y recién cuando está aprobado se paga. Si hay que cambiar algo, te decimos qué y lo vuelves a enviar desde tu panel.",
  },
  {
    q: "¿Puedo poner contenido explícito en el banner?",
    a: "No. Los banners salen en páginas que ve cualquier visitante, así que no se aceptan desnudos ni contenido sexual explícito. Sí puedes anunciar negocios para adultos con imágenes sugerentes y de buen gusto.",
  },
  {
    q: "¿Cómo sé cuántas personas vieron mi anuncio?",
    a: "En tu panel ves las vistas y los clicks de cada día. Una vista cuenta cuando el banner estuvo al menos un segundo en pantalla, y no contamos bots ni recargas seguidas de la misma persona.",
  },
  {
    q: "¿Qué significa exclusivo por comuna?",
    a: "Que en los listados de esa comuna (por ejemplo, escorts en Maipú) sólo sale tu banner: no se turna con otros anunciantes. Hay un único anunciante por comuna a la vez.",
  },
  {
    q: "¿Cómo pago?",
    a: "En línea con Flow (tarjetas de débito, crédito y otros medios). Si prefieres transferencia, escríbenos y lo dejamos al aire cuando confirmemos el pago.",
  },
];

export default async function PublicidadPage() {
  const data = await fetchPlans();
  const a = data?.audience;
  const stats = a
    ? [
        { Icon: Eye, value: num(a.listados + a.fichas + a.home), label: "páginas vistas al mes" },
        { Icon: Users, value: num(a.personas), label: "personas al mes" },
        { Icon: MousePointerClick, value: num(a.contactos), label: "contactan a una profesional al mes" },
        ...(a.movilPct ? [{ Icon: Smartphone, value: `${a.movilPct}%`, label: "visitas desde el teléfono" }] : []),
      ].filter((s) => s.value !== "0")
    : [];
  const crumbs = [{ name: "Inicio", path: "/" }, { name: "Publicidad" }];

  return (
    <div className="-mx-4 -mt-4 px-4 pb-16 text-white">
      {/* Hero */}
      <section className="relative mx-auto max-w-6xl overflow-hidden pb-10 pt-8 sm:pt-14">
        <div className="pointer-events-none absolute -left-24 -top-24 h-72 w-72 rounded-full bg-fuchsia-600/20 blur-3xl" />
        <div className="pointer-events-none absolute -right-24 top-10 h-72 w-72 rounded-full bg-violet-600/20 blur-3xl" />
        <div className="relative max-w-3xl">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-fuchsia-400/30 bg-fuchsia-500/10 px-3 py-1 text-[12px] font-medium text-fuchsia-200">
            <BarChart3 className="h-3.5 w-3.5" /> Publicidad en UZEED
          </span>
          <h1 className="mt-4 text-3xl font-bold leading-tight tracking-tight sm:text-5xl">
            Publicidad para adultos en Chile, donde tu cliente ya está buscando
          </h1>
          <p className="mt-4 text-[15px] leading-relaxed text-white/65 sm:text-lg">
            UZEED es el directorio de escorts, masajistas y moteles de Chile. Pon tu banner frente a hombres que buscan
            compañía en su comuna: por comuna, en la portada, en los listados o en todo el sitio. Revisamos cada anuncio,
            pagas en línea y ves tus vistas y clicks día a día.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link href="/publicidad/crear" className="btn-primary px-6 py-3.5 text-[15px]">
              Crear mi campaña <ArrowRight className="ml-2 h-4 w-4" />
            </Link>
            <a href="#simulador" className="btn-secondary px-6 py-3.5 text-[15px]">
              Simular vistas y clicks
            </a>
          </div>
          <ul className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-[13px] text-white/55">
            <li className="flex items-center gap-1.5"><ShieldCheck className="h-4 w-4 text-emerald-400" /> Pagas sólo si se aprueba</li>
            <li className="flex items-center gap-1.5"><BarChart3 className="h-4 w-4 text-emerald-400" /> Estadísticas en vivo</li>
            <li className="flex items-center gap-1.5"><MapPin className="h-4 w-4 text-emerald-400" /> Por comuna o todo Chile</li>
          </ul>
        </div>
      </section>

      {/* Audiencia real */}
      {stats.length > 0 && (
        <section className="mx-auto max-w-6xl">
          <h2 className="sr-only">Audiencia de UZEED</h2>
          <div className={`grid grid-cols-2 gap-3 ${stats.length > 3 ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}>
            {stats.map((s) => (
              <div key={s.label} className="editor-card p-4 text-center">
                <s.Icon className="mx-auto h-5 w-5 text-fuchsia-300" />
                <p className="mt-1 text-2xl font-bold sm:text-3xl">{s.value}</p>
                <p className="mt-0.5 text-[12px] text-white/45">{s.label}</p>
              </div>
            ))}
          </div>
          <p className="mt-2 text-center text-[11px] text-white/35">Datos reales de los últimos 30 días, sin bots ni tráfico del equipo.</p>
        </section>
      )}

      {/* Simulador */}
      {data && (
        <section id="simulador" className="mx-auto mt-14 max-w-6xl scroll-mt-20">
          <h2 className="text-2xl font-bold">Simula tu campaña</h2>
          <p className="mt-2 max-w-2xl text-[14px] text-white/55">
            Elige un plan y la duración: te mostramos el precio y cuántas vistas y clicks puedes esperar con el tráfico
            real de UZEED.
          </p>
          <div className="mt-6">
            <AdSimulator data={data} />
          </div>
        </section>
      )}

      {/* Planes */}
      {data && (
        <section className="mx-auto mt-14 max-w-6xl">
          <h2 className="text-2xl font-bold">Planes de publicidad</h2>
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.plans.map((p) => (
              <div key={p.code} className="editor-card flex flex-col p-5">
                <p className="text-[12px] font-semibold uppercase tracking-wider text-fuchsia-300/80">{PLAN_WHERE[p.code]}</p>
                <h3 className="mt-1 text-lg font-semibold">{p.name}</h3>
                <p className="mt-1 text-[13px] leading-relaxed text-white/55">{p.description}</p>
                <p className="mt-4 text-3xl font-extrabold">
                  {p.needsZone ? <span className="text-base font-medium text-white/50">desde </span> : null}
                  {clp(p.priceClp)}
                  <span className="text-sm font-normal text-white/45"> / {unitLabel(p.unit)}</span>
                </p>
                {p.estimate && (
                  <p className="mt-2 text-[12px] text-white/50">
                    ~{num(p.estimate.views)} vistas y {num(p.estimate.clicksLow)}–{num(p.estimate.clicksHigh)} clicks por {unitLabel(p.unit)}
                  </p>
                )}
                {p.needsZone && (
                  <p className="mt-2 text-[12px] text-white/50">El precio depende de las visitas de cada comuna.</p>
                )}
                <div className="mt-auto pt-5">
                  <Link href={`/publicidad/crear?plan=${p.code}`} className="btn-secondary w-full justify-center px-4 py-2.5 text-[14px]">
                    Elegir este plan
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Comunas más buscadas */}
      {data && data.comunas.length > 0 && (
        <section className="mx-auto mt-14 max-w-6xl">
          <h2 className="text-2xl font-bold">Publicidad por comuna: las más buscadas</h2>
          <p className="mt-2 max-w-2xl text-[14px] text-white/55">
            Con el plan exclusivo, tu banner es el único en los listados de tu comuna. Visitas al mes y precio mensual:
          </p>
          <div className="mt-5 overflow-hidden rounded-2xl border border-white/[0.08]">
            <table className="w-full text-left text-[13px]">
              <thead className="bg-white/[0.04] text-white/50">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Comuna</th>
                  <th className="px-4 py-2.5 font-medium">Visitas al mes</th>
                  <th className="px-4 py-2.5 font-medium">Precio mensual</th>
                  <th className="hidden px-4 py-2.5 font-medium sm:table-cell">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {data.comunas.slice(0, 15).map((c) => (
                  <tr key={c.slug}>
                    <td className="px-4 py-2.5 font-medium">{c.name}</td>
                    <td className="px-4 py-2.5 text-white/70">{num(c.views)}</td>
                    <td className="px-4 py-2.5">{clp(c.priceClp)}</td>
                    <td className="hidden px-4 py-2.5 sm:table-cell">
                      {c.taken ? <span className="text-white/35">Ocupada</span> : <span className="text-emerald-300">Disponible</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Para quién */}
      <section className="mx-auto mt-14 max-w-6xl">
        <h2 className="text-2xl font-bold">¿Quién se anuncia en UZEED?</h2>
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FOR_WHO.map((f) => (
            <div key={f.title} className="editor-card p-5">
              <f.Icon className="h-5 w-5 text-fuchsia-300" />
              <h3 className="mt-3 font-semibold">{f.title}</h3>
              <p className="mt-1 text-[13px] leading-relaxed text-white/55">{f.text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Cómo funciona */}
      <section className="mx-auto mt-14 max-w-6xl">
        <h2 className="text-2xl font-bold">Cómo funciona</h2>
        <ol className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((s) => (
            <li key={s.n} className="editor-card p-5">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-fuchsia-500/20 text-sm font-bold text-fuchsia-200">{s.n}</span>
              <h3 className="mt-3 font-semibold">{s.title}</h3>
              <p className="mt-1 text-[13px] leading-relaxed text-white/55">{s.text}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* Normas */}
      <section className="mx-auto mt-14 max-w-6xl">
        <h2 className="text-2xl font-bold">Normas y formato del banner</h2>
        <div className="mt-6 grid gap-4 lg:grid-cols-2">
          <div className="editor-card p-5">
            <h3 className="flex items-center gap-2 font-semibold">
              <ImageIcon className="h-4 w-4 text-fuchsia-300" /> Formato
            </h3>
            <ul className="mt-3 space-y-1.5 text-[13px] text-white/65">
              <li>• Medida recomendada: <strong>{data?.rules.recommended ?? "1200×1000"} px</strong> (proporción {data?.rules.ratio ?? "6:5"}).</li>
              <li>• Mínimo {data?.rules.minWidth ?? 600}×{data?.rules.minHeight ?? 500} px.</li>
              <li>• {(data?.rules.formats ?? ["JPG", "PNG", "WebP"]).join(", ")}, hasta {data?.rules.maxMb ?? 3} MB. Sin GIF animado.</li>
              <li>• Lo optimizamos para que cargue rápido sin perder calidad.</li>
              <li>• Enlace a tu sitio, WhatsApp, Instagram o tienda.</li>
            </ul>
          </div>
          <div className="editor-card p-5">
            <h3 className="flex items-center gap-2 font-semibold">
              <BadgeCheck className="h-4 w-4 text-fuchsia-300" /> Contenido
            </h3>
            <ul className="mt-3 space-y-1.5 text-[13px] text-white/65">
              {AD_RULES.map((r) => (
                <li key={r}>• {r}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* SEO */}
      <section className="mx-auto mt-14 max-w-3xl text-[14px] leading-relaxed text-white/55">
        <h2 className="text-xl font-semibold text-white/90">Publicidad en un sitio para adultos, con un público que decide</h2>
        <p className="mt-3">
          Quien entra a UZEED está buscando compañía, un motel o un panorama para esa misma noche. Por eso un banner de
          motel en los listados de su comuna, o de un sex shop en las fichas de perfil, llega en el momento justo. A
          diferencia de las redes de anuncios genéricas, en UZEED eliges exactamente dónde sale tu marca y ves cuántas
          personas la vieron y cuántas entraron a tu sitio.
        </p>
        <p className="mt-3">
          Puedes anunciar en Santiago y sus comunas (Maipú, Providencia, Ñuñoa, Puente Alto, La Florida y más), en Viña
          del Mar, Concepción y el resto de Chile. Todos los banners pasan por revisión para cuidar la experiencia de
          quien visita el sitio y el valor de tu anuncio.
        </p>
        <p className="mt-3">
          ¿Tienes un motel? También puedes{" "}
          <Link href="/publicar-motel" className="text-fuchsia-300 hover:text-fuchsia-200">publicar tu motel gratis en el directorio</Link>{" "}
          y recibir reservas por chat.
        </p>
      </section>

      <Faq items={FAQ} />

      <section className="mx-auto mt-12 max-w-3xl text-center">
        <Link href="/publicidad/crear" className="btn-primary px-7 py-3.5 text-[15px]">
          Crear mi campaña <ArrowRight className="ml-2 h-4 w-4" />
        </Link>
        <p className="mt-3 text-[12px] text-white/40">
          ¿Ya tienes una campaña? <Link href="/publicidad/panel" className="text-fuchsia-300">Ver mi panel</Link>
        </p>
      </section>

      <JsonLd data={breadcrumbLd(crumbs)} />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "Service",
          name: TITLE,
          serviceType: "Publicidad online para negocios para adultos",
          description: DESCRIPTION,
          url: `${SITE}/publicidad`,
          areaServed: { "@type": "Country", name: "Chile" },
          provider: { "@type": "Organization", name: "UZEED", url: SITE, logo: OG },
          ...(data
            ? {
                offers: data.plans.map((p) => ({
                  "@type": "Offer",
                  name: p.name,
                  price: p.priceClp,
                  priceCurrency: "CLP",
                  description: `${p.description} Precio por ${p.unit}.`,
                })),
              }
            : {}),
        }}
      />
    </div>
  );
}
