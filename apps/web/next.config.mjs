/** @type {import('next').NextConfig} */
const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";
const apiHost = new URL(apiUrl).hostname;

const nextConfig = {
  output: "standalone",
  // No anunciar "X-Powered-By: Next.js": le dice a un atacante qué fallas probar.
  poweredByHeader: false,
  // Enable gzip/brotli compression for all responses
  compress: true,
  experimental: {
    // Tree-shake heavy packages — only imports actually used end up in the bundle
    optimizePackageImports: [
      "framer-motion",
      "lucide-react",
      "@radix-ui/react-icons",
      "@radix-ui/react-tabs",
      "@radix-ui/react-dialog",
      "date-fns",
      "zod",
      "mapbox-gl",
      "livekit-client",
    ],
  },

  images: {
    // Sólo las fotos subidas a la API (/uploads): el optimizador no procesa
    // nada más de ese servidor ni de ningún otro.
    remotePatterns: [
      {
        protocol: "https",
        hostname: apiHost,
        pathname: "/uploads/**",
      },
      {
        protocol: "http",
        hostname: apiHost,
        pathname: "/uploads/**",
      },
      {
        protocol: "https",
        hostname: "api.uzeed.cl",
        pathname: "/uploads/**",
      },
    ],
    // Nunca procesar SVG (puede llevar código) y servir el resultado como
    // archivo, no como página.
    dangerouslyAllowSVG: false,
    contentDispositionType: "attachment",
    // Sólo WebP: AVIF pesa un poco menos pero cuesta varias veces más CPU
    // generarlo, y después de cada deploy se regeneran todas las fotos
    // (perfiles, historias). WebP no carga el servidor.
    formats: ["image/webp"],
    deviceSizes: [640, 750, 828, 1080, 1200],
    imageSizes: [64, 128, 256, 384],
    minimumCacheTTL: 2592000, // 30 days
  },

  async headers() {
    return [
      {
        // Va PRIMERO a propósito: si varias reglas calzan, Next.js deja la
        // última. Al final, su "no-store" pisaba el caché de un año de
        // /_next/static (el JavaScript), /brand y los listados, y cada visita
        // volvía a bajar todo. Las reglas de abajo reemplazan el Cache-Control
        // donde corresponde. HTML: sin caché para contenido dinámico/sesión.
        source: '/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'no-cache, no-store, must-revalidate',
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            // HSTS: el navegador pasa directo a https (Semrush "No HSTS
            // support"). Sin includeSubDomains para no forzar subdominios.
            key: 'Strict-Transport-Security',
            value: 'max-age=31536000',
          },
          {
            key: 'X-Frame-Options',
            value: 'SAMEORIGIN',
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
          {
            key: 'Permissions-Policy',
            value: 'camera=(self), microphone=(self), geolocation=(self)',
          },
          {
            // Política de contenido básica que no toca scripts ni anuncios:
            // nadie puede meter el sitio en un iframe ajeno, cargar plugins
            // (<object>/<embed>) ni cambiar la base de los enlaces.
            key: 'Content-Security-Policy',
            value: "frame-ancestors 'self'; object-src 'none'; base-uri 'self'; upgrade-insecure-requests",
          },
        ],
      },
      {
        // Favicon must stay cacheable — the global no-store rule above would
        // otherwise apply and Google prefers a stable, cacheable favicon.
        // This rule is defined last so its Cache-Control wins for /favicon.ico.
        source: '/favicon.ico',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=604800, stale-while-revalidate=86400',
          },
          {
            key: 'Content-Type',
            value: 'image/x-icon',
          },
        ],
      },
      {
        // Static JS/CSS assets — immutable with long cache
        source: '/_next/static/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=31536000, immutable',
          },
        ],
      },
      {
        // Next.js image optimization cache
        source: '/_next/image',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=2592000, stale-while-revalidate=86400',
          },
        ],
      },
      {
        // Static brand assets
        source: '/brand/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=2592000, immutable',
          },
        ],
      },
      {
        // Public directory pages — allow Google to cache for better crawl efficiency
        source: '/escorts/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=0, s-maxage=600, stale-while-revalidate=300',
          },
        ],
      },
      {
        source: '/services',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=0, s-maxage=600, stale-while-revalidate=300',
          },
        ],
      },
      {
        source: '/hombres',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=0, s-maxage=600, stale-while-revalidate=300',
          },
        ],
      },
      {
        source: '/masajistas',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=0, s-maxage=600, stale-while-revalidate=300',
          },
        ],
      },
      {
        source: '/foro/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=0, s-maxage=300, stale-while-revalidate=300',
          },
        ],
      }
    ];
  },

  // Generate unique build ID for cache busting
  generateBuildId: async () => {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    return `build-${timestamp}`;
  },

  async redirects() {
    return [
      // ── City param → clean indexable URL (301) ──
      // /escorts?city=santiago was inert (never filtered) and canonicalized
      // to /escorts. Consolidate its link equity into /escorts/santiago.
      {
        source: "/escorts",
        has: [{ type: "query", key: "city", value: "(?<city>[^&]+)" }],
        destination: "/escorts/:city",
        permanent: true,
      },
      // ── Consolidate duplicate routes → single canonical URL ──
      { source: "/servicios", destination: "/services", permanent: true },
      // "a domicilio" es la keyword (8,1k búsquedas); la landing curada vive ahí.
      { source: "/escorts/domicilio", destination: "/escorts/a-domicilio", permanent: true },
      // Los hombres tienen sección propia con todos los perfiles masculinos.
      { source: "/escorts/hombres", destination: "/hombres", permanent: true },
      { source: "/chats", destination: "/chat", permanent: true },
      { source: "/chats/:userId", destination: "/chat/:userId", permanent: true },
      { source: "/perfil/:username", destination: "/profile/:username", permanent: true },
      { source: "/sexshops", destination: "/sexshop", permanent: true },
      { source: "/hospedajes", destination: "/moteles", permanent: true },
      /* El listado viejo de moteles. Como redirect de la página estática
         respondía 308 sin cabecera Location. */
      { source: "/hospedaje", destination: "/moteles", permanent: true },
      /* /hot es la sección de videos y fotos (UZEED Hot). */
      { source: "/hot", destination: "/videos", permanent: true },
      /* /live ya no redirige directo: es el paso con anuncio antes de las
         cámaras de live.uzeed.cl (app/live/page.tsx). */
    ];
  },
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${apiUrl}/:path*`
      }
    ];
  }
};

export default nextConfig;
