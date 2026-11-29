import type { Metadata } from "next";
import Link from "next/link";
import { ShoppingBag, ChevronRight } from "lucide-react";
import TubeNav from "./TubeNav";
import VideoGrid from "./VideoGrid";
import AlbumRail from "./photos/AlbumRail";
import { jsonLdString } from "../../lib/jsonLd";
import { HOT_LANDINGS, type HotLanding } from "../../lib/hotLandings";
import { SITE_URL, TUBE_CATEGORIES, tubeServerFetch, videoHref, type AlbumItem, type TubeListResponse } from "../../lib/tube";

export function hotLandingMetadata(l: HotLanding): Metadata {
  const path = `/${l.slug}`;
  return {
    title: l.title,
    description: l.description,
    keywords: l.keywords,
    alternates: { canonical: path },
    openGraph: { title: `${l.title} | UZEED`, description: l.description, url: path, type: "website", siteName: "UZEED", locale: "es_CL" },
    twitter: { card: "summary_large_image", title: l.title, description: l.description },
    other: { rating: "adult" },
  };
}

/** "texto con **negrita**" → nodos con <strong>. */
function rich(text: string) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith("**") ? <strong key={i} className="font-semibold text-white/85">{part.slice(2, -2)}</strong> : part,
  );
}

export default async function HotLandingPage({ landing: l }: { landing: HotLanding }) {
  const [videos, albums] = await Promise.all([
    tubeServerFetch<TubeListResponse>(`/tube/videos?${new URLSearchParams(l.videoQuery).toString()}`, 600),
    tubeServerFetch<{ albums: AlbumItem[] }>(`/tube/albums?${new URLSearchParams(l.albumQuery).toString()}`, 900),
  ]);
  const list = videos?.videos || [];
  const path = `/${l.slug}`;
  const moreHref = l.videoQuery.category ? `/videos/categoria/${l.videoQuery.category}` : `/videos/buscar?q=${encodeURIComponent(l.videoQuery.q || "")}`;
  const others = HOT_LANDINGS.filter((o) => o.slug !== l.slug);

  const ld = [
    {
      "@context": "https://schema.org",
      "@type": "CollectionPage",
      name: l.h1,
      description: l.description,
      url: `${SITE_URL}${path}`,
      isFamilyFriendly: false,
      mainEntity: {
        "@type": "ItemList",
        itemListElement: list.slice(0, 20).map((v, i) => ({ "@type": "ListItem", position: i + 1, url: `${SITE_URL}${videoHref(v)}`, name: v.title })),
      },
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: l.faqs.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Inicio", item: SITE_URL },
        { "@type": "ListItem", position: 2, name: "Hot", item: `${SITE_URL}/videos` },
        { "@type": "ListItem", position: 3, name: l.h1, item: `${SITE_URL}${path}` },
      ],
    },
  ];

  return (
    <div className="-mx-4 -mt-2 min-h-screen bg-[#07070d] px-3 pb-16 text-white sm:px-6 md:mx-0 md:mt-0 md:rounded-2xl">
      <TubeNav activeCategory={l.videoQuery.category} />
      <header className="mb-5 max-w-4xl">
        <h1 className="text-2xl font-black tracking-tight sm:text-4xl">{l.h1}</h1>
        <p className="mt-2 text-sm leading-relaxed text-white/60 sm:text-base">{rich(l.intro[0])}</p>
      </header>

      {l.showPacksCta && (
        <Link
          href="/contenido"
          className="mb-6 flex items-center gap-3 rounded-2xl border border-fuchsia-500/25 bg-gradient-to-r from-fuchsia-950/50 to-violet-950/40 p-4 transition hover:border-fuchsia-500/50"
        >
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-gradient-to-br from-fuchsia-500 to-violet-600">
            <ShoppingBag className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-bold">Packs de chilenas verificadas</span>
            <span className="block text-xs text-white/60">Compra directo a la creadora, con pago protegido</span>
          </span>
          <ChevronRight className="h-5 w-5 text-white/50" />
        </Link>
      )}

      <VideoGrid videos={list.slice(0, 8)} />
      <AlbumRail albums={(albums?.albums || []).slice(0, 14)} title="Fotos" href={l.albumQuery.category ? `/fotos/categoria/${l.albumQuery.category}` : "/fotos"} />
      <VideoGrid videos={list.slice(8)} />

      <div className="mt-8 flex justify-center">
        <Link href={moreHref} className="rounded-full bg-gradient-to-r from-fuchsia-600 to-violet-600 px-6 py-3 text-sm font-bold shadow-glow-fuchsia hover:brightness-110">
          Ver más videos
        </Link>
      </div>

      <section className="mt-14 max-w-4xl border-t border-white/[0.06] pt-8 text-sm leading-relaxed text-white/60">
        {l.intro.slice(1).map((p, i) => (
          <p key={i} className="mb-3">{rich(p)}</p>
        ))}
        <h2 className="mb-3 mt-6 text-lg font-bold text-white">Preguntas frecuentes</h2>
        <dl className="space-y-4">
          {l.faqs.map((f) => (
            <div key={f.q}>
              <dt className="font-semibold text-white/85">{f.q}</dt>
              <dd className="mt-1">{f.a}</dd>
            </div>
          ))}
        </dl>
      </section>

      <nav aria-label="Lo más buscado" className="mt-10 border-t border-white/[0.06] pt-6">
        <h2 className="mb-3 text-base font-bold">Lo más buscado</h2>
        <div className="flex flex-wrap gap-2">
          {others.map((o) => (
            <Link key={o.slug} href={`/${o.slug}`} className="rounded-full border border-white/[0.08] px-3 py-1.5 text-xs text-white/70 hover:border-fuchsia-500/40 hover:text-white">
              {o.h1}
            </Link>
          ))}
          {TUBE_CATEGORIES.slice(0, 8).map((c) => (
            <Link key={c.slug} href={`/videos/categoria/${c.slug}`} className="rounded-full border border-white/[0.08] px-3 py-1.5 text-xs text-white/70 hover:border-fuchsia-500/40 hover:text-white">
              Videos {c.name.toLowerCase()}
            </Link>
          ))}
        </div>
      </nav>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(ld) }} />
    </div>
  );
}
