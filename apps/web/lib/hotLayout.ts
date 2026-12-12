import type { Metadata } from "next";
import { HOT_ORIGIN } from "./hotHost";

/**
 * Layout de las secciones Hot: con el subdominio activo, los canonical y
 * og:url relativos se resuelven contra él y no contra uzeed.cl.
 */
export const hotMetadata: Metadata = HOT_ORIGIN ? { metadataBase: new URL(HOT_ORIGIN) } : {};
