/**
 * Landings SEO de UZEED Hot: una URL por búsqueda fuerte en Chile.
 * El texto está escrito como busca la gente (directo, con modismos
 * chilenos). Cada landing apunta a una intención distinta para que no
 * compitan entre ellas.
 *
 * Nunca usar términos de contenido filtrado/robado ("pack filtrado",
 * "video filtrado"): implican material sin consentimiento.
 */

export type HotLanding = {
  slug: string;
  /** <title> (la plantilla agrega " | UZEED"). */
  title: string;
  description: string;
  h1: string;
  keywords: string[];
  /** Párrafos de texto (HTML simple no; texto plano con **negritas** opcionales). */
  intro: string[];
  /** Consulta a /tube/videos. */
  videoQuery: Record<string, string>;
  /** Consulta a /tube/albums. */
  albumQuery: Record<string, string>;
  /** Llamado a Contenido (creadoras que venden packs). */
  showPacksCta?: boolean;
  faqs: Array<{ q: string; a: string }>;
};

export const HOT_LANDINGS: HotLanding[] = [
  {
    slug: "porno-chileno",
    title: "Porno chileno gratis – videos XXX de chilenas",
    description:
      "Porno chileno gratis: videos XXX de chilenas culiando, caseros y amateur. Las minas más ricas de Chile en un solo lugar, nuevos todos los días en UZEED.",
    h1: "Porno chileno: videos XXX de chilenas",
    keywords: ["porno chileno", "porno chilenas", "videos porno chilenos", "xxx chilenas", "sexo chileno", "chilenas culiando"],
    intro: [
      "El mejor **porno chileno** gratis, sin vueltas: chilenas reales culiando, caseros grabados con el celular y videos amateur de parejas de Santiago, Viña, Concepción y todo Chile.",
      "Acá juntamos los **videos porno de chilenas** más vistos y los más nuevos, más los que suben las creadoras de UZEED directo a la plataforma. Todo en HD y listo para ver desde el teléfono.",
    ],
    videoQuery: { category: "chilenas" },
    albumQuery: { category: "chilenas" },
    faqs: [
      { q: "¿Dónde ver porno chileno gratis?", a: "En UZEED Hot tienes videos porno chilenos gratis, caseros y amateur, actualizados todos los días y sin registrarte." },
      { q: "¿Los videos son de chilenas reales?", a: "Sí: priorizamos videos en español de chilenas y latinas, y además las creadoras de UZEED suben su propio contenido casero." },
      { q: "¿Puedo subir mis videos?", a: "Sí. Crea tu cuenta gratis, sube tus videos desde el teléfono y revisa tus visitas en tu panel de estadísticas." },
    ],
  },
  {
    slug: "porno-casero-chileno",
    title: "Porno casero chileno – videos caseros de chilenas",
    description:
      "Porno casero chileno de verdad: parejas chilenas culiando en la casa, minas grabándose con el celu y videos amateur sin guion. Gratis y en HD en UZEED.",
    h1: "Porno casero chileno",
    keywords: ["porno casero chileno", "videos caseros chilenos", "porno casero chilenas", "parejas chilenas", "chilenas amateur", "casero chile"],
    intro: [
      "**Porno casero chileno** grabado en la pieza, en el auto o donde los pilló la calentura: parejas chilenas reales, sin actores ni guion.",
      "Si buscas videos caseros de chilenas, acá están los más nuevos y los más vistos. Y si eres creadora, puedes subir tus propios caseros a UZEED y ver cuánta gente los mira.",
    ],
    videoQuery: { q: "casero chilena" },
    albumQuery: { category: "caseros" },
    faqs: [
      { q: "¿Qué es el porno casero chileno?", a: "Son videos grabados por parejas y chilenas comunes, sin producción: lo más real que hay." },
      { q: "¿Es gratis?", a: "Sí, todos los videos se ven gratis y en HD, también desde el celular." },
      { q: "¿Cómo subo un video casero?", a: "Crea tu cuenta gratis en UZEED y usa el botón Subir en la sección Hot. Tú decides el título y las etiquetas." },
    ],
  },
  {
    slug: "chilenas-culiando",
    title: "Chilenas culiando – videos XXX gratis",
    description:
      "Chilenas culiando rico: videos XXX gratis de minas chilenas y latinas cachando con todo. Caseros, amateur y los más vistos de la semana en UZEED.",
    h1: "Chilenas culiando",
    keywords: ["chilenas culiando", "culiando", "chilenas cachando", "minas culiando", "videos culiando", "chilena culiando rico"],
    intro: [
      "Los mejores videos de **chilenas culiando**: minas que se mueven rico, parejas cachando en la casa y caseros que se pasan de calientes.",
      "Juntamos lo más visto en español para que no pierdas el tiempo buscando: puro contenido de chilenas y latinas, actualizado todos los días.",
    ],
    videoQuery: { q: "chilena culiando" },
    albumQuery: { category: "latinas" },
    faqs: [
      { q: "¿Dónde hay videos de chilenas culiando?", a: "En UZEED Hot: videos gratis de chilenas y latinas culiando, ordenados por los más nuevos y los más vistos." },
      { q: "¿Se pueden ver en el celular?", a: "Sí, la página está hecha para el teléfono: los videos cargan rápido y se ven en pantalla completa." },
      { q: "¿Hay fotos también?", a: "Sí, en la pestaña Fotos tienes álbumes de chicas reales y modelos verificadas." },
    ],
  },
  {
    slug: "xxx-chile",
    title: "XXX Chile – porno gratis de chilenas y latinas",
    description:
      "XXX Chile: el porno más caliente de chilenas y latinas, gratis y en HD. Videos caseros, amateur y fotos de minas ricas. Nuevo contenido cada día en UZEED.",
    h1: "XXX Chile",
    keywords: ["xxx chile", "xxx chilenas", "porno chile", "sexo chile", "videos xxx chile", "xxx latinas"],
    intro: [
      "Todo el **XXX de Chile** en un solo lugar: videos porno de chilenas y latinas, caseros, amateur y fotos de minas ricas, gratis y sin registrarte.",
      "UZEED es el sitio chileno para adultos: además de videos tienes escorts verificadas, creadoras que venden packs y cámaras en vivo.",
    ],
    videoQuery: { q: "culiando", sort: "populares" },
    albumQuery: { category: "latinas", sort: "populares" },
    showPacksCta: true,
    faqs: [
      { q: "¿Qué encuentro en XXX Chile de UZEED?", a: "Videos y fotos porno gratis de chilenas y latinas, además de creadoras chilenas que venden su contenido exclusivo." },
      { q: "¿Es seguro?", a: "Sí. UZEED es un sitio chileno; no pedimos datos para ver los videos y puedes activar el modo discreto." },
      { q: "¿Tengo que pagar?", a: "No, los videos y fotos son gratis. Sólo pagas si compras packs exclusivos a una creadora." },
    ],
  },
  {
    slug: "packs-chile",
    title: "Packs Chile – packs de chilenas reales",
    description:
      "Packs Chile: compra packs de fotos y videos de chilenas reales y verificadas, directo a la creadora. Además, videos caseros chilenos gratis en UZEED.",
    h1: "Packs de chilenas",
    keywords: ["packs chile", "packs de chilenas", "packs chilenas", "comprar packs chile", "vender packs chile", "packs xxx chile"],
    intro: [
      "¿Buscas **packs de chilenas**? En UZEED compras packs de fotos y videos directo a creadoras chilenas verificadas, con pago protegido y entrega dentro de la plataforma.",
      "Mientras eliges, mira gratis los videos caseros de chilenas más vistos. Y si quieres **vender packs en Chile**, publicar es gratis.",
    ],
    videoQuery: { q: "casero chilena", sort: "populares" },
    albumQuery: { category: "chilenas", sort: "populares" },
    showPacksCta: true,
    faqs: [
      { q: "¿Dónde comprar packs de chilenas?", a: "En la sección Contenido de UZEED: creadoras chilenas verificadas venden sus packs directo, con pago protegido." },
      { q: "¿Las creadoras son reales?", a: "Sí, las creadoras que venden en UZEED pasan por verificación de identidad." },
      { q: "¿Cómo vendo mis packs?", a: "Crea tu cuenta de creadora gratis, sube tus packs y define el precio. UZEED se encarga del cobro." },
    ],
  },
];

export function findHotLanding(slug: string): HotLanding | null {
  return HOT_LANDINGS.find((l) => l.slug === slug) || null;
}
