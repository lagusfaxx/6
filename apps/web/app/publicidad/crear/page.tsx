import type { Metadata } from "next";
import { Suspense } from "react";
import CrearCampanaClient from "./CrearCampanaClient";

export const metadata: Metadata = {
  title: "Crear campaña de publicidad",
  description: "Elige tu plan, sube tu banner y envíalo a revisión.",
  alternates: { canonical: "/publicidad/crear" },
  robots: { index: false, follow: true },
};

export default function Page() {
  return (
    <Suspense fallback={<div className="min-h-[60vh]" />}>
      <CrearCampanaClient />
    </Suspense>
  );
}
