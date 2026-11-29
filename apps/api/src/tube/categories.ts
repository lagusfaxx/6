/**
 * Categorías de UZEED Videos. El slug en español es la URL indexable
 * (/videos/categoria/{slug}); `ph` y `ep` son lo que entiende cada proveedor
 * externo. Los videos subidos en UZEED guardan el slug en `TubeVideo.category`.
 */

export type TubeCategory = {
  slug: string;
  name: string;
  /** Categoría en la API de Pornhub. */
  ph: string;
  /** Término de búsqueda en Eporner. */
  ep: string;
  /** Palabra para sesgar a títulos en castellano (por defecto "español"). */
  bias?: string;
};

export const TUBE_CATEGORIES: TubeCategory[] = [
  { slug: "latinas", name: "Latinas", ph: "latina", ep: "latina" },
  { slug: "chilenas", name: "Chilenas", ph: "latina", ep: "chilena", bias: "chilena" },
  { slug: "amateur", name: "Amateur", ph: "amateur", ep: "amateur" },
  { slug: "caseros", name: "Caseros", ph: "verified-amateurs", ep: "homemade" },
  { slug: "parejas-reales", name: "Parejas reales", ph: "real-couples", ep: "couple" },
  { slug: "jovenes", name: "Jóvenes 18+", ph: "18-25", ep: "teen" },
  { slug: "maduras", name: "Maduras", ph: "mature", ep: "mature" },
  { slug: "milf", name: "MILF", ph: "milf", ep: "milf" },
  { slug: "tetonas", name: "Tetonas", ph: "big-tits", ep: "big tits" },
  { slug: "culonas", name: "Culonas", ph: "big-ass", ep: "big ass" },
  { slug: "rubias", name: "Rubias", ph: "blonde", ep: "blonde" },
  { slug: "morenas", name: "Morenas", ph: "brunette", ep: "brunette" },
  { slug: "pelirrojas", name: "Pelirrojas", ph: "red-head", ep: "redhead" },
  { slug: "lesbianas", name: "Lesbianas", ph: "lesbian", ep: "lesbian" },
  { slug: "trios", name: "Tríos", ph: "threesome", ep: "threesome" },
  { slug: "anal", name: "Anal", ph: "anal", ep: "anal" },
  { slug: "oral", name: "Oral", ph: "blowjob", ep: "blowjob" },
  { slug: "masajes", name: "Masajes", ph: "massage", ep: "massage" },
  { slug: "masturbacion", name: "Masturbación", ph: "masturbation", ep: "masturbation" },
  { slug: "squirt", name: "Squirt", ph: "squirt", ep: "squirt" },
  { slug: "pov", name: "POV", ph: "pov", ep: "pov" },
  { slug: "webcam", name: "Webcam", ph: "webcam", ep: "webcam" },
  { slug: "trans", name: "Trans", ph: "transgender", ep: "shemale" },
  { slug: "hardcore", name: "Hardcore", ph: "hardcore", ep: "hardcore" },
  { slug: "romantico", name: "Romántico", ph: "romantic", ep: "romantic" },
  { slug: "lenceria", name: "Lencería", ph: "striptease", ep: "lingerie" },
  { slug: "japonesas", name: "Japonesas", ph: "japanese", ep: "japanese" },
  { slug: "brasilenas", name: "Brasileñas", ph: "brazilian", ep: "brazilian", bias: "brasileña" },
];

const BY_SLUG = new Map(TUBE_CATEGORIES.map((c) => [c.slug, c]));

export function findCategory(slug: unknown): TubeCategory | null {
  if (typeof slug !== "string") return null;
  return BY_SLUG.get(slug.trim().toLowerCase()) || null;
}
