import HotLandingPage, { hotLandingMetadata } from "../../components/tube/HotLandingPage";
import { findHotLanding } from "../../lib/hotLandings";

const landing = findHotLanding("porno-casero-chileno")!;

export const revalidate = 600;
export const metadata = hotLandingMetadata(landing);

export default function Page() {
  return <HotLandingPage landing={landing} />;
}
