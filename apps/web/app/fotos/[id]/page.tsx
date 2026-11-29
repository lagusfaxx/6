import { notFound, permanentRedirect } from "next/navigation";
import { albumHref, tubeServerFetch, type AlbumDetail } from "../../../lib/tube";

export default async function AlbumIdRedirect({ params }: { params: { id: string } }) {
  const data = await tubeServerFetch<{ album: AlbumDetail }>(`/tube/albums/${encodeURIComponent(params.id)}`, 1800);
  if (!data?.album) notFound();
  permanentRedirect(albumHref(data.album));
}
