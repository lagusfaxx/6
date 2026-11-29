# Variables de Entorno para Coolify - UZEED

Esta es la lista completa de variables de entorno que necesitas configurar en Coolify para la API de UZEED.

## 📋 Variables REQUERIDAS

### Core - Base del Sistema
```bash
NODE_ENV=production
DATABASE_URL=postgresql://USER:PASSWORD@HOST:5432/uzeed?schema=public
SESSION_SECRET=<genera-un-string-largo-aleatorio-seguro>
SESSION_COOKIE_NAME=uzeed_session
COOKIE_DOMAIN=.uzeed.cl
```

### URLs y CORS
```bash
APP_URL=https://uzeed.cl
API_URL=https://api.uzeed.cl
CORS_ORIGIN=https://uzeed.cl,https://www.uzeed.cl
WEB_ORIGIN=https://uzeed.cl
API_BASE_URL=https://api.uzeed.cl
```

### Storage
```bash
UPLOADS_DIR=uploads
```

#### Copia en Amazon S3 (opcional)
```bash
STORAGE_DRIVER=local          # local (por defecto, sin S3) | mirror
S3_BUCKET=uzeed-media-prod
AWS_REGION=sa-east-1          # São Paulo: la región donde se creó el bucket
AWS_ACCESS_KEY_ID=<clave del usuario IAM uzeed-api>
AWS_SECRET_ACCESS_KEY=<secreto del usuario IAM uzeed-api>
# S3_MIRROR_INTERVAL_SECONDS=120   # cada cuánto busca archivos nuevos (mín. 30)
# S3_MIRROR_CONCURRENCY=3          # subidas en paralelo
```

Con `STORAGE_DRIVER=mirror` el disco sigue siendo la fuente de verdad y la API
copia a S3 todo lo que haya en `UPLOADS_DIR` (prefijo `uploads/`) y en el
almacenamiento privado de U-Mate (prefijo `umate-private/`). La primera vez sube
todo lo existente; después, sólo lo nuevo o modificado. Nunca borra nada en S3.
Si un archivo falta en disco, `/uploads/...` y los medios privados se leen desde
S3, así que las URLs guardadas en la base siguen funcionando.

Estado del espejo (admin): `GET /admin/storage/s3-status`.

### Admin
```bash
ADMIN_EMAIL=admin@uzeed.cl
ADMIN_PASSWORD=<CAMBIA-ESTO-POR-UNA-CLAVE-SEGURA>
```

## 💳 Khipu - Sistema de Pagos (REQUERIDO)

```bash
# API Key de Khipu (Receiver ID: 511091)
KHIPU_API_KEY=<tu KHIPU_API_KEY>

# Base URL de la API de Khipu
KHIPU_BASE_URL=https://payment-api.khipu.com

# URLs de Webhooks (deben ser accesibles públicamente vía HTTPS)
KHIPU_SUBSCRIPTION_NOTIFY_URL=https://api.uzeed.cl/webhooks/khipu/subscription
KHIPU_CHARGE_NOTIFY_URL=https://api.uzeed.cl/webhooks/khipu/charge

# URLs de retorno después del pago
KHIPU_RETURN_URL=https://uzeed.cl/dashboard
KHIPU_CANCEL_URL=https://uzeed.cl/dashboard

# Secret para webhooks (opcional, déjalo vacío si Khipu no lo provee)
KHIPU_WEBHOOK_SECRET=
```

## 📆 Suscripciones - Sistema Nuevo (REQUERIDO)

```bash
# Precio mensual para todos los perfiles de negocio (PROFESSIONAL, ESTABLISHMENT, SHOP)
MEMBERSHIP_PRICE_CLP=4990
SHOP_MONTHLY_PRICE_CLP=4990

# Periodo de prueba gratis (días)
FREE_TRIAL_DAYS=7

# Duración de cada periodo de pago (días)
MEMBERSHIP_DAYS=30
```

### ⚠️ Importante sobre las suscripciones:
- Todos los perfiles de negocio pagan **4990 CLP/mes**
- Obtienen **7 días de prueba gratis** al registrarse
- Después del periodo de prueba, deben pagar para seguir usando la app
- Los perfiles CLIENT, VIEWER y CREATOR NO pagan

## 📧 SMTP - Email (OPCIONAL)

```bash
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=tu-email@gmail.com
SMTP_PASS=tu-contraseña-de-aplicacion
SMTP_FROM=no-reply@uzeed.cl
```

## 🔔 Web Push Notifications (OPCIONAL)

Genera las claves VAPID con:
```bash
npx web-push generate-vapid-keys
```

Luego configura:
```bash
VAPID_SUBJECT=mailto:soporte@uzeed.cl
VAPID_PUBLIC_KEY=<tu-clave-publica-vapid>
VAPID_PRIVATE_KEY=<tu-clave-privada-vapid>
```

## 🤖 Servidor MCP para Claude (OPCIONAL)

Conecta Claude al panel para pedirle estadísticas, informes y acciones. Está
apagado salvo `MCP_ENABLED=true`. La conexión es por OAuth: un administrador
con 2FA la aprueba desde su navegador. Guía completa en [MCP.md](./MCP.md).

```bash
MCP_ENABLED=true
# Clave del usuario sólo-lectura que la API crea sola para consulta_sql
# (16+ caracteres: openssl rand -hex 32). Si no se configura, consulta_sql no existe.
MCP_SQL_PASSWORD=<clave-aleatoria>
# Opcionales
MCP_ALLOWED_IPS=               # IPs/CIDR permitidas para /mcp, separadas por coma
MCP_OAUTH_ALLOW_LOOPBACK=true  # false = sólo claude.ai/claude.com (sin Claude Code)
MCP_OAUTH_REDIRECT_URIS=       # redirecciones extra permitidas, exactas
# Google Search Console (herramientas de SEO para Claude; ver MCP.md)
GSC_SERVICE_ACCOUNT_JSON=      # JSON de la cuenta de servicio, tal cual o en base64
GSC_SITE_URL=sc-domain:uzeed.cl
```

## 💋 Acompañantes IA (OPCIONAL)

Sección `/acompanantes-ia`: personajes ficticios con chat, memoria e imágenes.
El catálogo y los precios se administran en `/admin/acompanantes-ia`. Sin estas
variables la sección se ve, pero el chat y las imágenes responden "no
disponible". Ambos proveedores se hablan con la API compatible con OpenAI
(`POST /chat/completions` y `POST /images/generations`), así que se cambia de
proveedor sólo cambiando la URL. Detalle en [ACOMPANANTES_IA.md](./ACOMPANANTES_IA.md).

Proveedor elegido: **SpicyAPI** (`https://api.spicyapi.com/v1`, saldo prepagado,
mínimo US$50). Las claves se crean en su dashboard y empiezan con `sk-spicy-`.

```bash
# Chat
AI_CHAT_API_URL=https://api.spicyapi.com/v1
AI_CHAT_API_KEY=sk-spicy-...
AI_CHAT_MODEL=spicy-companion-1-flash      # Gratis y Premium (US$0,10 / 0,80 por 1M tokens)
AI_CHAT_MODEL_VIP=spicy-companion-1        # VIP, mejor calidad (US$1,00 / 2,80 por 1M)
AI_CHAT_UTILITY_MODEL=spicy-companion-1-flash  # resúmenes, memoria y prompts de imagen
AI_CHAT_EXTRA_JSON={"safety_mode":"companion"} # aviso de IA y recursos de crisis
AI_CHAT_ALLOW_EXPLICIT=true                # SpicyAPI lo permite entre adultos
AI_CHAT_TIMEOUT_MS=60000

# Imágenes
AI_IMAGE_API_URL=https://api.spicyapi.com/v1
AI_IMAGE_API_KEY=sk-spicy-...
AI_IMAGE_MODEL=spicy-image-1               # US$0,06 c/u (spicy-image-1-pro: US$0,09)
AI_IMAGE_SIZE=832*1216                     # SpicyAPI usa "*", no "x"
AI_IMAGE_EXTRA_JSON={"style":"photorealistic"}
AI_IMAGE_ALLOW_EXPLICIT=true
AI_IMAGE_TIMEOUT_MS=180000
# AI_IMAGE_RESPONSE_FORMAT=b64_json        # sólo para proveedores que lo pidan; SpicyAPI no
```

Para probar sin gastar, SpicyAPI entrega claves sandbox gratuitas que
devuelven resultados de ejemplo.

## 🚀 Despliegue en Coolify

### Paso 1: Crear la aplicación API
1. En Coolify → **Resources** → **New** → **Application**
2. Conecta tu repositorio de GitHub
3. Configura:
   - Build Pack: **Dockerfile**
   - Base Directory: `/`
   - Dockerfile Path: `apps/api/Dockerfile`
   - Port: `3001`
   - Domain: `https://api.uzeed.cl`

### Paso 2: Agregar las variables de entorno
1. En la aplicación creada → **Environment Variables**
2. Copia y pega las variables de arriba
3. **IMPORTANTE:** Reemplaza los valores de ejemplo por los reales:
   - `DATABASE_URL` → obtén de tu servicio PostgreSQL en Coolify
   - `SESSION_SECRET` → genera uno aleatorio largo y seguro
   - `ADMIN_PASSWORD` → cambia la contraseña por defecto
   - URLs → ajusta según tu dominio

### Paso 3: Ejecutar migraciones
Después del primer deploy, conecta al contenedor y ejecuta:
```bash
cd /app && npx prisma migrate deploy --schema=prisma/schema.prisma
```

O desde tu máquina local:
```bash
pnpm --filter @uzeed/prisma migrate:deploy
```

## ✅ Verificación

Después del deploy, verifica:
1. **Health check:** `GET https://api.uzeed.cl/health` → debe retornar `{ ok: true }`
2. **Autenticación:** Inicia sesión con las credenciales de admin
3. **Estado de suscripción:** `GET https://api.uzeed.cl/billing/subscription/status` (requiere auth)
4. **Webhooks:** Verifica que Khipu pueda alcanzar tus URLs de webhook

## 🔒 Seguridad

- ✅ Usa HTTPS en todos los dominios
- ✅ Configura Cloudflare en modo "Full (Strict)"
- ✅ Cambia `ADMIN_PASSWORD` de la contraseña por defecto
- ✅ Genera un `SESSION_SECRET` aleatorio y seguro
- ✅ No compartas tus credenciales de Khipu
- ✅ Verifica que los webhooks solo acepten llamadas de Khipu

## 📝 Notas Adicionales

### Sobre KHIPU_API_KEY
El API Key `<tu KHIPU_API_KEY>` corresponde al Receiver ID `511091`. Este es el cobrador configurado en Khipu para recibir los pagos.

### Sobre el precio unificado
Anteriormente SHOP tenía un precio diferente (10000 CLP). Ahora todos los perfiles de negocio pagan lo mismo: **4990 CLP/mes**.

### Sobre el periodo de prueba
El periodo de prueba se redujo de 30 días a **7 días** para todos los perfiles de negocio (PROFESSIONAL, ESTABLISHMENT, SHOP). Esto está configurado en `FREE_TRIAL_DAYS=7`.

### Base de datos
Asegúrate de tener PostgreSQL 17 configurado en Coolify con el nombre de base de datos `uzeed`.

## 🆘 Solución de Problemas

### Error: "SUBSCRIPTION_EXPIRED"
- El usuario agotó su periodo de prueba o suscripción
- Debe realizar un pago para continuar
- El sistema bloqueará el acceso a rutas protegidas

### Error: "Failed to fetch" desde el frontend
- Verifica que el certificado SSL de `api.uzeed.cl` sea válido
- Revisa CORS_ORIGIN incluya tu dominio web
- Confirma que API_URL esté correctamente configurado en el frontend

### Webhooks de Khipu no funcionan
- Verifica que las URLs sean accesibles públicamente vía HTTPS
- Revisa los logs del contenedor API para ver las llamadas
- Confirma que Khipu tenga las URLs correctas configuradas
