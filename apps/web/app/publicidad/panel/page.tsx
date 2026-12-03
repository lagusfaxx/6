import type { Metadata } from "next";
import { Suspense } from "react";
import PanelPublicidadClient from "./PanelPublicidadClient";

export const metadata: Metadata = {
  title: "Mis campañas de publicidad",
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <Suspense fallback={<div className="min-h-[60vh]" />}>
      <PanelPublicidadClient />
    </Suspense>
  );
}
