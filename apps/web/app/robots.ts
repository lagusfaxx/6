import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: ["/", "/fotos/categoria/"],
      disallow: [
        "/admin",
        "/dashboard",
        "/chat",
        "/chats",
        "/wallet",
        "/marketplace/compras",
        "/marketplace/vender",
        "/videocall",
        "/cuenta",
        "/favoritos",
        "/pago",
        "/ui",
        "/login",
        "/forgot-password",
        "/api/",
        // /_next/ NO se bloquea: ahí están el JS y el CSS que Google necesita
        // para renderizar ("Google Search won't render JavaScript from blocked files").
        "/calificar",
        "/perfil",
        "/live/studio",
        "/videos/subir",
        // Álbumes sueltos fuera del rastreo (cada uno pedía la página a
        // Pornhub); /fotos y /fotos/categoria/* siguen permitidas (allow).
        "/fotos/*/",
        "/videos/mis-videos",
        "/*?sort=*",
      ],
    },
    sitemap: ["https://uzeed.cl/sitemap.xml", "https://uzeed.cl/videos/sitemap.xml"],
  };
}
