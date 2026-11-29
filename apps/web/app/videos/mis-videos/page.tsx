import type { Metadata } from "next";
import CreatorDashboard from "./CreatorDashboard";

export const metadata: Metadata = {
  title: "Mis videos y estadísticas",
  robots: { index: false, follow: false },
};

export default function MyVideosPage() {
  return <CreatorDashboard />;
}
