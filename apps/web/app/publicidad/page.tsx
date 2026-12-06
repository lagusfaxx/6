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
const TITLE = "Publicidad en sitios para adultos y páginas porno en Chile";
const DESCRIPTION =
  "Publicidad para adultos en UZEED, sitio +18 de Chile con escorts, videos y fotos. Banners para sex shops, moteles, bares y páginas porno, por comuna o en todo el país. Simula tu campaña con tráfico real.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  keywords: [
    "publicidad sitios para adultos",
    "publicidad páginas porno",
    "publicidad para adultos",
    "publicidad para adultos chile",
    "publicidad en páginas para adultos",
    "publicidad porno",
    "anunciar en páginas porno",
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
  { Icon: BedDouble, title: "Moteles" },
  { Icon: ShoppingBag, title: "Sex shops y lencería" },
  { Icon: Beer, title: "Bares y clubes" },
  { Icon: Pill, title: "Salud sexual" },
  { Icon: Globe, title: "Páginas para adultos" },
  { Icon: Smartphone, title: "Delivery y transporte" },
];

const STEPS = [
  { n: 1, title: "Elige tu plan" },
  { n: 2, title: "Sube tu banner" },
  { n: 3, title: "Lo aprobamos" },
  { n: 4, title: "Pagas y sale al aire" },
];

const FAQ = [
  { q: "¿Se puede hacer publicidad en páginas porno?", a: "Sí. UZEED es un sitio para adultos y vende banners directos, sin intermediarios." },
  { q: "¿Cuánto cuesta anunciar en UZEED?", a: "Desde $10.000 al mes por comuna. Los precios de cada plan están arriba." },
  { q: "¿Y si no aprueban mi banner?", a: "No pagas. Te decimos qué cambiar y lo vuelves a enviar." },
  { q: "¿Puedo poner contenido explícito?", a: "No. Sugerente sí, desnudos no." },
  { q: "¿Cómo veo los resultados?", a: "En tu panel: vistas y clicks de cada día." },
  { q: "¿Qué es exclusivo por comuna?", a: "Que en esa comuna sólo sale tu banner." },
  { q: "¿Cómo pago?", a: "Con Flow (débito o crédito) o por transferencia." },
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
            Publicidad en sitios para adultos
          </h1>
          <p className="mt-4 text-[15px] leading-relaxed text-white/65 sm:text-lg">
            Tu banner en UZEED, sitio +18 de Chile con escorts, videos y fotos: miles de personas al mes, en tu comuna o en todo el país.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link href="/publicidad/crear" className="btn-primary px-6 py-3.5 text-[15px]">
              Crear mi campaña <ArrowRight className="ml-2 h-4 w-4" />
            </Link>
            <a href="#simulador" className="btn-secondary px-6 py-3.5 text-[15px]">
              Ver precios
            </a>
          </div>
          <ul className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-[13px] text-white/55">
            <li className="flex items-center gap-1.5"><ShieldCheck className="h-4 w-4 text-emerald-400" /> Pagas al aprobarse</li>
            <li className="flex items-center gap-1.5"><BarChart3 className="h-4 w-4 text-emerald-400" /> Vistas y clicks</li>
            <li className="flex items-center gap-1.5"><MapPin className="h-4 w-4 text-emerald-400" /> Por comuna</li>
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
          <p className="mt-2 text-center text-[11px] text-white/35">Páginas vistas al ritmo actual; personas y contactos, últimos 30 días</p>
        </section>
      )}

      {/* Simulador */}
      {data && (
        <section id="simulador" className="mx-auto mt-14 max-w-6xl scroll-mt-20">
          <h2 className="text-2xl font-bold">Calcula tu campaña</h2>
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
                    ~{num(p.estimate.views)} vistas por {unitLabel(p.unit)}
                  </p>
                )}
                {p.needsZone && <p className="mt-2 text-[12px] text-white/50">Según la comuna.</p>}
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
          <h2 className="text-2xl font-bold">Comunas más buscadas</h2>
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
        <h2 className="text-2xl font-bold">Ideal para</h2>
        <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-3">
          {FOR_WHO.map((f) => (
            <div key={f.title} className="editor-card flex items-center gap-3 p-4">
              <f.Icon className="h-5 w-5 shrink-0 text-fuchsia-300" />
              <h3 className="font-semibold">{f.title}</h3>
            </div>
          ))}
        </div>
      </section>

      {/* Cómo funciona */}
      <section className="mx-auto mt-14 max-w-6xl">
        <h2 className="text-2xl font-bold">Cómo funciona</h2>
        <ol className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {STEPS.map((s) => (
            <li key={s.n} className="editor-card flex items-center gap-3 p-4">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-fuchsia-500/20 text-sm font-bold text-fuchsia-200">{s.n}</span>
              <h3 className="font-semibold">{s.title}</h3>
            </li>
          ))}
        </ol>
      </section>

      {/* Normas */}
      <section className="mx-auto mt-14 max-w-6xl">
        <h2 className="text-2xl font-bold">El banner</h2>
        <div className="mt-6 grid gap-4 lg:grid-cols-2">
          <div className="editor-card p-5">
            <h3 className="flex items-center gap-2 font-semibold">
              <ImageIcon className="h-4 w-4 text-fuchsia-300" /> Formato
            </h3>
            <ul className="mt-3 space-y-1.5 text-[13px] text-white/65">
              <li>• <strong>{data?.rules.recommended ?? "1200×1000"} px</strong></li>
              <li>• {(data?.rules.formats ?? ["JPG", "PNG", "WebP"]).join(", ")}, máx. {data?.rules.maxMb ?? 3} MB</li>
              <li>• Enlace a tu web, WhatsApp o Instagram</li>
            </ul>
          </div>
          <div className="editor-card p-5">
            <h3 className="flex items-center gap-2 font-semibold">
              <BadgeCheck className="h-4 w-4 text-fuchsia-300" /> No se acepta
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
        <h2 className="text-xl font-semibold text-white/90">Publicidad en páginas porno y para adultos en Chile</h2>
        <p className="mt-3">
          Google Ads y las redes sociales no aceptan publicidad para adultos. En UZEED sí: anuncia tu sex shop, motel,
          bar, página porno o de contenido +18 en Santiago, Maipú, Providencia, Ñuñoa, Puente Alto, Viña del Mar,
          Concepción y el resto de Chile. ¿Tienes un motel?{" "}
          <Link href="/publicar-motel" className="text-fuchsia-300 hover:text-fuchsia-200">Publícalo gratis en el directorio</Link>.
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
          serviceType: "Publicidad en sitios para adultos y páginas porno",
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
