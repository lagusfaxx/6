import type { Metadata } from "next";
import UploadClient from "./UploadClient";

export const metadata: Metadata = {
  title: "Subir video",
  robots: { index: false, follow: false },
};

export default function UploadPage() {
  return <UploadClient />;
}
