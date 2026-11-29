import VideoCard from "./VideoCard";
import type { TubeItem } from "../../lib/tube";

export default function VideoGrid({ videos, emptyText = "No encontramos videos." }: { videos: TubeItem[]; emptyText?: string }) {
  if (!videos.length) {
    return <p className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-10 text-center text-sm text-white/50">{emptyText}</p>;
  }
  return (
    <div className="grid grid-cols-1 gap-x-3 gap-y-5 min-[480px]:grid-cols-2 sm:gap-x-4 sm:gap-y-6 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
      {videos.map((v, i) => (
        <VideoCard key={v.id} video={v} priority={i < 4} />
      ))}
    </div>
  );
}
