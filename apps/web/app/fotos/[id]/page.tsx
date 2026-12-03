import { notFound, permanentRedirect } from "next/navigation";
import { albumHref, tubeServerFetch, type AlbumDetail } from "../../../lib/tube";

export default async function AlbumIdRedirect(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const data = await tubeServerFetch<{ album: AlbumDetail }>(`/tube/albums/${encodeURIComponent(params.id)}`, 1800);
  if (!data?.album) notFound();
  permanentRedirect(albumHref(data.album));
}
