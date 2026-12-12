# UZEED Hot en subdominio (hot.uzeed.cl)

El código ya está en la web, pero **no hace nada** hasta que exista la variable
`NEXT_PUBLIC_HOT_HOST`. Mientras no esté, todo sigue en uzeed.cl como hoy.

## Qué se mueve

Al subdominio van `/videos` (salvo `/videos/subir` y `/videos/mis-videos`),
`/fotos`, `/hot` y las landings `/porno-chileno`, `/porno-casero-chileno`,
`/chilenas-culiando`, `/xxx-chile` y `/packs-chile`.
La lista está en `apps/web/lib/hotHost.ts`.

| Petición | Respuesta |
|---|---|
| `uzeed.cl/videos/...` (y las otras rutas Hot) | 301 a `https://hot.uzeed.cl/videos/...` |
| `hot.uzeed.cl/` | 301 a `/videos` |
| `hot.uzeed.cl/escorts/...` (cualquier ruta que no es Hot) | 301 a `https://uzeed.cl/...` |
| `hot.uzeed.cl/robots.txt` | robots propio, con sus sitemaps |
| `hot.uzeed.cl/sitemap.xml` | sitemap propio |
| `hot.uzeed.cl/videos/sitemap.xml` | sitemap de video |

Además:
- El sitemap y el robots.txt de uzeed.cl dejan de listar las rutas Hot.
- Los canonical, `og:url` y el JSON-LD de las rutas Hot salen con `https://hot.uzeed.cl`.

## Pasos manuales (en este orden)

1. **DNS en Cloudflare.**
   - En la zona uzeed.cl, agregar un registro `A`: nombre `hot`, contenido `31.97.64.196`, proxied (nube naranja).
   - Si `uzeed.cl` usa otro tipo de registro, copiar ese mismo registro para `hot`.
2. **Cloudflare SSL.**
   - El certificado universal cubre `*.uzeed.cl`, así que no hay que hacer nada.
   - Si hay reglas de caché, WAF o redirección que filtran por hostname `uzeed.cl`, agregar `hot.uzeed.cl` donde corresponda.
3. **Coolify, en la aplicación web.**
   - En **Domains**, agregar `https://hot.uzeed.cl` junto a los dominios actuales. Es la misma aplicación; no hay que crear otra.
   - En **Environment Variables**, agregar `NEXT_PUBLIC_HOT_HOST=hot.uzeed.cl`. Marcarla también como **Build Variable**: es `NEXT_PUBLIC_` y queda fija en el build, incluido el middleware.
   - Volver a desplegar con un build nuevo, no solo reiniciar.
4. **Cookie de sesión (API).**
   - Para que la sesión sirva en el subdominio (dar like, comentar), la API debe tener `COOKIE_DOMAIN=.uzeed.cl`.
   - Revisar el valor actual en Coolify, en la aplicación API.
   - Subir y administrar videos se queda en uzeed.cl, así que eso funciona igual sin este cambio.
5. **Search Console.**
   - Agregar la propiedad `hot.uzeed.cl`, o usar la propiedad de dominio `uzeed.cl` si ya existe.
   - Enviar `https://hot.uzeed.cl/sitemap.xml` y `https://hot.uzeed.cl/videos/sitemap.xml`.
   - En la propiedad de uzeed.cl, quitar `uzeed.cl/videos/sitemap.xml`.
   - No usar la herramienta de "Cambio de dirección": eso es para mover el dominio completo, no una sección.
6. **Comprobar.**

```bash
curl -sI https://uzeed.cl/videos | grep -i location
```

```bash
curl -sI https://hot.uzeed.cl/ | grep -i location
```

```bash
curl -s https://hot.uzeed.cl/robots.txt
```

```bash
curl -s https://hot.uzeed.cl/porno-chileno | grep -o '<link rel="canonical"[^>]*>'
```

## Volver atrás

Borrar `NEXT_PUBLIC_HOT_HOST` y hacer un build nuevo. Las redirecciones 301 que
los navegadores ya guardaron siguen un tiempo: conviene decidir antes de activarlo.
