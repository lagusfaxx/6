import { notFound, permanentRedirect } from "next/navigation";
import { tubeServerFetch, videoHref, type TubeDetail } from "../../../lib/tube";

/** /videos/{id} sin slug → 301 a la URL canónica con slug. */
export default async function VideoIdRedirect(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const id = decodeURIComponent(params.id);
  const data = await tubeServerFetch<{ video: TubeDetail }>(`/tube/videos/${encodeURIComponent(id)}`, 600);
  if (!data?.video) notFound();
  permanentRedirect(videoHref(data.video));
}
