import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BadgeCheck } from "lucide-react";
import TubeNav from "../../../../components/tube/TubeNav";
import VideoGrid from "../../../../components/tube/VideoGrid";
import Pagination from "../../../../components/tube/Pagination";
import { resolveMediaUrl } from "../../../../lib/api";
import { jsonLdString } from "../../../../lib/jsonLd";
import { SITE_URL, channelHref, formatViews, parsePageParam, tubeServerFetch, type TubeItem } from "../../../../lib/tube";

type Channel = {
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
  coverUrl: string | null;
  bio: string | null;
  isVerified: boolean;
  videoCount: number;
  totalViews: number;
};
type ChannelResponse = { channel: Channel; videos: TubeItem[]; page: number; hasMore: boolean };
type Props = { params: Promise<{ username: string }>; searchParams: Promise<{ page?: string }> };

function load(username: string, page: number) {
  return tubeServerFetch<ChannelResponse>(`/tube/channel/${encodeURIComponent(username)}${page > 1 ? `?page=${page}` : ""}`, 300);
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const params = await props.params;
  const searchParams = await props.searchParams;
  const page = parsePageParam(searchParams.page);
  const data = await load(params.username, page);
  if (!data) return { title: "Canal no encontrado", robots: { index: false } };
  const name = data.channel.displayName || data.channel.username;
  const path = channelHref(data.channel.username);
  return {
    title: `Videos de ${name}${page > 1 ? ` – página ${page}` : ""}`,
    description: `${data.channel.videoCount} videos de ${name} en UZEED Videos. ${data.channel.bio?.slice(0, 120) || "Contenido exclusivo subido por la creadora."}`,
    alternates: { canonical: page > 1 ? `${path}?page=${page}` : path },
    openGraph: { type: "profile", url: path, title: `Videos de ${name} | UZEED Videos`, images: data.channel.avatarUrl ? [resolveMediaUrl(data.channel.avatarUrl)!] : undefined },
    other: { rating: "adult" },
  };
}

export default async function ChannelPage(props: Props) {
  const params = await props.params;
  const searchParams = await props.searchParams;
  const page = parsePageParam(searchParams.page);
  const data = await load(params.username, page);
  if (!data) notFound();
  const { channel } = data;
  const name = channel.displayName || channel.username;
  const path = channelHref(channel.username);

  const ld = {
    "@context": "https://schema.org",
    "@type": "ProfilePage",
    mainEntity: { "@type": "Person", name, alternateName: channel.username, url: `${SITE_URL}${path}`, image: resolveMediaUrl(channel.avatarUrl) || undefined },
  };

  return (
    <div className="min-h-screen bg-[#050508] px-3 pb-16 text-white sm:px-6">
      <TubeNav />
      <header className="relative mb-8 overflow-hidden rounded-2xl border border-white/[0.07] bg-gradient-to-br from-fuchsia-950/40 via-[#0d0b18] to-violet-950/30 p-5 sm:p-7">
        <div className="flex items-center gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={resolveMediaUrl(channel.avatarUrl) || "/brand/isotipo-new.png"} alt={name} width={88} height={88} className="h-20 w-20 rounded-full object-cover ring-2 ring-fuchsia-500/40 sm:h-24 sm:w-24" />
          <div className="min-w-0">
            <h1 className="flex items-center gap-2 text-2xl font-black sm:text-3xl">
              {name} {channel.isVerified && <BadgeCheck className="h-6 w-6 text-sky-400" aria-label="Verificada" />}
            </h1>
            <p className="mt-1 text-sm text-white/55">
              @{channel.username} · {channel.videoCount} videos · {formatViews(channel.totalViews)} vistas
            </p>
          </div>
        </div>
        {channel.bio && page === 1 && <p className="mt-4 max-w-3xl whitespace-pre-line text-sm text-white/65">{channel.bio}</p>}
      </header>
      <h2 className="mb-4 text-lg font-bold">Videos</h2>
      <VideoGrid videos={data.videos} />
      <Pagination page={page} hasMore={data.hasMore} hrefFor={(p) => (p > 1 ? `${path}?page=${p}` : path)} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(ld) }} />
    </div>
  );
}
