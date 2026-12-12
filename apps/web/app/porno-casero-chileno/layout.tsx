import type { ReactNode } from "react";
import { hotMetadata } from "../../lib/hotLayout";

// Con el subdominio Hot activo, canonical y og:url salen con su origen.
export const metadata = hotMetadata;

export default function HotSectionLayout({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
