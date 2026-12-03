# Seguridad de UZEED: lo que se configura fuera del código

Lo que está en el código (Next.js 15.5.29, IP real tras Cloudflare, límites
por cuenta, cabeceras) ya está hecho. Esto es lo que se activa en los paneles
de Cloudflare, Coolify y el servidor. Todo funciona en el plan gratis de
Cloudflare.

## 1. Cloudflare → SSL/TLS

- **Modo de cifrado: Full (strict).**
- **Edge Certificates:** Always Use HTTPS = ON · Minimum TLS Version = 1.2 ·
  TLS 1.3 = ON.

## 2. Cloudflare → Security → WAF → Custom rules (5 gratis)

Crear en este orden (Acción entre corchetes):

1. **Bloquear escáneres** [Block]
   ```
   (http.request.uri.path contains "/wp-") or (http.request.uri.path contains ".php") or
   (http.request.uri.path contains "/.env") or (http.request.uri.path contains "/.git") or
   (http.request.uri.path contains "/phpmyadmin")
   ```
2. **Optimizador de imágenes: sin SVG ni AVIF** [Block]
   ```
   (http.request.uri.path eq "/_next/image" and (lower(http.request.uri.query) contains ".svg" or lower(http.request.uri.query) contains ".avif"))
   ```
3. **Panel admin sólo desde Chile** [Managed Challenge]
   ```
   (starts_with(http.request.uri.path, "/admin") and ip.geoip.country ne "CL")
   ```
   Si viajas, pausa esta regla mientras estés fuera.

## 3. Cloudflare → Security → WAF → Rate limiting rules (1 gratis)

- **Login:** si `http.host eq "api.uzeed.cl" and http.request.uri.path eq "/auth/login"`,
  más de **5 solicitudes en 10 segundos por IP** → Block 10 segundos.
  (La API además limita 10 intentos por IP y 8 por cuenta cada 15 minutos.)

## 4. Cloudflare → Security → Settings

- Security Level: **Medium**. Browser Integrity Check: **ON**.
- **NO activar "Bot Fight Mode"**: en el plan gratis no se puede excluir
  `/webhooks/*`, y bloquearía los avisos de pago de Flow y de WhatsApp.
- **"Under Attack Mode" sólo durante un ataque y sólo para `uzeed.cl`**:
  pide un desafío de JavaScript y rompería las llamadas de la app a
  `api.uzeed.cl`.

## 5. Servidor (Coolify / VPS)

- **Firewall del servidor:** puertos 80 y 443 abiertos **sólo a las IPs de
  Cloudflare** (https://www.cloudflare.com/ips/). Así nadie puede saltarse
  Cloudflare entrando directo a la IP.
- **SSH:** sólo con llave (sin contraseña), sin login de root, puerto 22
  cerrado salvo tu IP.
- **Panel de Coolify (puerto 8000):** que no quede abierto a internet:
  ciérralo en el firewall y entra por un túnel (Tailscale o un túnel SSH).
- **Postgres:** que no publique su puerto (5432) hacia afuera; sólo la red
  interna de Docker.
- **Respaldos automáticos de la base** a un lugar fuera del servidor (Coolify →
  Database → Backups → S3). Sin esto, un ataque o un disco dañado se lleva
  todo.

## 6. Correo (DNS en Cloudflare)

Hoy DMARC está en `p=none`: cualquiera puede mandar correos falsos como
@uzeed.cl. Cambiar el registro TXT `_dmarc.uzeed.cl` a:

```
v=DMARC1; p=quarantine; adkim=r; aspf=r
```

(SPF y DKIM de Resend y Hostinger ya están: los correos reales siguen
llegando.)

## 7. Cuentas

Doble factor y contraseñas distintas en: Cloudflare, Coolify, GitHub,
Hostinger, Flow, Google (Search Console) y el correo del administrador.

## 8. Pendiente en el código: librerías de la API

Necesitan regenerar `pnpm-lock.yaml`, que pide descargar una dependencia de
WhatsApp desde GitHub (bloqueado en el entorno donde se preparó esto). En un
computador con el repositorio:

```
pnpm --filter @uzeed/api up multer@^2 @modelcontextprotocol/sdk@latest compression@latest sharp@latest
```

Luego `pnpm --filter @uzeed/api build`, probar subir fotos y el login, y
subir el `pnpm-lock.yaml` actualizado.
