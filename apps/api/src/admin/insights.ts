/**
 * Estadísticas del panel (/admin/estadisticas) y visitantes en vivo.
 *
 * Mismos criterios que el MCP (ver lib/statsFilters.ts y mcp/stats): sin
 * bots, sin el equipo y sin las páginas /admin; visitantes por `visitorId`;
 * contactos por WhatsApp/teléfono únicos por persona, perfil y día. Cada
 * número viene con el del periodo anterior del mismo largo para comparar.
 */
import { Router } from "express";
import { Prisma } from "@prisma/client";
import { prisma } from "../db";
import { requireAdmin } from "../auth/middleware";
import { asyncHandler } from "../lib/asyncHandler";
import { profilePageSql, realPageViewSql, realUserSql, staffIdsSql, visitorKeySql } from "../lib/statsFilters";
import { TZ, resolvePeriod } from "../mcp/helpers";
import { sourceSql } from "../mcp/stats/core";
import { createHash } from "crypto";
import { livePresence, recentPresence, MAP_WINDOW_MS } from "../lib/livePresence";

export const adminInsightsRouter = Router();
adminInsightsRouter.use("/insights", requireAdmin);

type Range = { from: Date; to: Date };

/**
 * Consulta con tope de 15 s: si algo se pone lento, se corta en vez de
 * ocupar la base de datos (y frenar todo el sitio) hasta terminar.
 */
function timed<T>(strings: TemplateStringsArray, ...values: unknown[]): Promise<T> {
  const sql = Prisma.sql(strings, ...(values as any[]));
  return prisma
    .$transaction([prisma.$executeRaw`SET LOCAL statement_timeout = '15s'`, prisma.$queryRaw<T>(sql)])
    .then((r) => r[1] as T);
}
const CONTACT_ACTIONS = ["whatsapp_click", "phone_click"];

/** Hora de Chile de una columna guardada en UTC. */
const local = (col: string) => Prisma.raw(`((${col} AT TIME ZONE 'UTC') AT TIME ZONE '${TZ}')`);

/* ── En vivo ──────────────────────────────────────────────────────────── */

/** Una sección legible para la página que está viendo cada visitante. */
function sectionOf(path: string): string {
  if (/^\/(escort|masajista|profesional)\//.test(path)) return "Viendo un perfil";
  if (path === "/") return "Inicio";
  if (path.startsWith("/escorts") || path.startsWith("/masajistas") || path.startsWith("/hombres")) return "Listado de escorts";
  if (path.startsWith("/videos") || path.startsWith("/fotos") || /^\/(porno|xxx|packs|chilenas)/.test(path)) return "UZEED Hot";
  if (path.startsWith("/chat")) return "Chat";
  if (path.startsWith("/cerca")) return "Mapa";
  if (path.startsWith("/register") || path.startsWith("/publicate") || path.startsWith("/login")) return "Registro / ingreso";
  if (path.startsWith("/dashboard") || path.startsWith("/cuenta")) return "Su panel";
  if (path.startsWith("/moteles") || path.startsWith("/motel")) return "Moteles";
  if (path.startsWith("/foro")) return "Foro";
  if (path.startsWith("/umate") || path.startsWith("/contenido")) return "Contenido";
  return "Otras páginas";
}

/**
 * Visitantes en vivo: personas con una página vista en los últimos 5
 * minutos (la web manda una por página). Se consulta cada ~15 s desde el panel.
 */
adminInsightsRouter.get(
  "/insights/live",
  asyncHandler(async (_req, res) => {
    const since = new Date(Date.now() - 5 * 60 * 1000);
    const rows = await timed<{ vkey: string; path: string; device: string | null; logged: boolean }[]>`
      SELECT DISTINCT ON (${visitorKeySql("pv")}) ${visitorKeySql("pv")} AS vkey, pv."path", pv."device",
        (pv."userId" IS NOT NULL) AS logged
      FROM "PageView" pv
      WHERE pv."createdAt" >= ${since} AND ${realPageViewSql("pv")}
      ORDER BY ${visitorKeySql("pv")}, pv."createdAt" DESC`;
    // Se juntan las páginas vistas de los últimos 5 min con las señales de
    // presencia (quien sigue en la misma página: un video, una ficha, el chat).
    const merged = new Map<string, { path: string; device: string | null; logged: boolean }>();
    for (const r of rows) merged.set(r.vkey, { path: r.path, device: r.device, logged: r.logged });
    for (const [k, p] of livePresence()) merged.set(k, { path: p.path, device: p.device, logged: p.logged || Boolean(merged.get(k)?.logged) });

    const sections = new Map<string, number>();
    let mobile = 0;
    let logged = 0;
    for (const r of merged.values()) {
      const s = sectionOf(r.path);
      sections.set(s, (sections.get(s) || 0) + 1);
      if (r.device === "mobile" || r.device === "tablet") mobile++;
      if (r.logged) logged++;
    }
    res.setHeader("Cache-Control", "no-store");
    res.json({
      now: merged.size,
      mobile,
      logged,
      sections: [...sections.entries()].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count),
      at: new Date().toISOString(),
    });
  }),
);

/* ── Mapa en vivo ────────────────────────────────────────────────────── */

type MapUser = { profileType: string; username: string; displayName: string | null; lat: number | null; lng: number | null; city: string | null };
const mapUserCache = new Map<string, { at: number; u: MapUser | null }>();

/** Datos de las cuentas conectadas (tipo, nombre y ubicación del perfil), con caché de 5 min. */
async function mapUsers(ids: string[]): Promise<Map<string, MapUser | null>> {
  const now = Date.now();
  const out = new Map<string, MapUser | null>();
  const missing: string[] = [];
  for (const id of ids) {
    const c = mapUserCache.get(id);
    if (c && now - c.at < 5 * 60_000) out.set(id, c.u);
    else missing.push(id);
  }
  if (missing.length) {
    const rows = await prisma.user.findMany({
      where: { id: { in: missing } },
      select: { id: true, profileType: true, username: true, displayName: true, latitude: true, longitude: true, city: true },
    });
    const byId = new Map(rows.map((r) => [r.id, r]));
    for (const id of missing) {
      const r = byId.get(id);
      const u: MapUser | null = r
        ? { profileType: r.profileType, username: r.username, displayName: r.displayName, lat: r.latitude, lng: r.longitude, city: r.city }
        : null;
      mapUserCache.set(id, { at: now, u });
      out.set(id, u);
    }
  }
  if (mapUserCache.size > 20_000) mapUserCache.clear();
  return out;
}

/**
 * Desplazamiento chico y fijo por visitante (hasta ~1,5 km) para los puntos
 * ubicados por IP: Cloudflare da el centro de la ciudad y sin esto todos los
 * de una misma ciudad quedarían apilados en un solo punto.
 */
function spread(key: string, lat: number, lng: number): [number, number] {
  const h = createHash("sha1").update(key).digest();
  const a = (h[0] / 255) * Math.PI * 2;
  const r = (h[1] / 255) * 0.014;
  return [Math.round((lat + Math.sin(a) * r) * 1000) / 1000, Math.round((lng + Math.cos(a) * r * 1.2) * 1000) / 1000];
}

/**
 * Conexiones de los últimos 10 minutos con su ubicación aproximada, para el
 * mapa del panel. Nada de esto se guarda: sale de la presencia en memoria.
 * Prioridad de ubicación: GPS compartido > dirección del perfil (profesional
 * o local) > ciudad de la conexión (Cloudflare).
 */
adminInsightsRouter.get(
  "/insights/live-map",
  asyncHandler(async (_req, res) => {
    const now = Date.now();
    const entries = [...recentPresence().entries()];
    const users = await mapUsers([...new Set(entries.map(([, p]) => p.userId).filter((x): x is string => Boolean(x)))]);
    const counts = { profesional: 0, comercio: 0, cliente: 0, visitante: 0 };
    const located = { profesional: 0, comercio: 0, cliente: 0, visitante: 0 };
    const bySource = { gps: 0, perfil: 0, ip: 0 };
    const points = [];
    for (const [key, p] of entries) {
      const u = p.userId ? users.get(p.userId) ?? null : null;
      const kind: keyof typeof counts = !p.userId
        ? "visitante"
        : u?.profileType === "PROFESSIONAL"
          ? "profesional"
          : u?.profileType === "ESTABLISHMENT" || u?.profileType === "SHOP"
            ? "comercio"
            : "cliente";
      counts[kind]++;
      let lat = p.lat;
      let lng = p.lng;
      let source = p.geoSource;
      if (source !== "gps" && (kind === "profesional" || kind === "comercio") && u?.lat != null && u?.lng != null) {
        lat = Math.round(u.lat * 1000) / 1000;
        lng = Math.round(u.lng * 1000) / 1000;
        source = "perfil";
      }
      if (lat == null || lng == null || !source) continue;
      if (source === "ip") [lat, lng] = spread(key, lat, lng);
      located[kind]++;
      bySource[source]++;
      points.push({
        id: createHash("sha1").update(key).digest("hex").slice(0, 12),
        kind,
        lat,
        lng,
        source,
        section: sectionOf(p.path),
        path: p.path,
        device: p.device,
        agoSec: Math.round((now - p.at) / 1000),
        live: now - p.at <= 150_000,
        city: p.city || (source === "perfil" ? u?.city ?? null : null),
        user: u ? { username: u.username, displayName: u.displayName } : null,
      });
    }
    res.setHeader("Cache-Control", "no-store");
    res.json({
      windowMin: MAP_WINDOW_MS / 60_000,
      total: entries.length,
      counts,
      located,
      bySource,
      points,
      at: new Date().toISOString(),
    });
  }),
);

/* ── Periodo ──────────────────────────────────────────────────────────── */

async function visitsBlock({ from, to }: Range, byHour: boolean) {
  const bucket = byHour ? "hour" : "day";
  const [totals, series, sources, devices, pages] = await Promise.all([
    timed<{ visitantes: number; visitas: number; sesiones: number; fichas: number }[]>`
      SELECT COUNT(DISTINCT ${visitorKeySql("pv")})::int AS visitantes, COUNT(*)::int AS visitas,
        COUNT(DISTINCT COALESCE(pv."sessionId", pv."id"::text))::int AS sesiones,
        COUNT(*) FILTER (WHERE ${profilePageSql("pv")})::int AS fichas
      FROM "PageView" pv WHERE pv."createdAt" >= ${from} AND pv."createdAt" < ${to} AND ${realPageViewSql("pv")}`,
    timed<{ t: Date; visitantes: number }[]>`
      SELECT date_trunc(${bucket}, ${local('pv."createdAt"')}) AS t, COUNT(DISTINCT ${visitorKeySql("pv")})::int AS visitantes
      FROM "PageView" pv WHERE pv."createdAt" >= ${from} AND pv."createdAt" < ${to} AND ${realPageViewSql("pv")}
      GROUP BY 1 ORDER BY 1`,
    // Fuente: la de la primera página de cada sesión.
    timed<{ fuente: string; sesiones: number }[]>`
      WITH f AS (
        SELECT DISTINCT ON (COALESCE(pv."sessionId", pv."id"::text))
          pv."referrer", pv."utmSource", pv."utmMedium", pv."utmCampaign"
        FROM "PageView" pv WHERE pv."createdAt" >= ${from} AND pv."createdAt" < ${to} AND ${realPageViewSql("pv")}
        ORDER BY COALESCE(pv."sessionId", pv."id"::text), pv."createdAt"
      ) SELECT ${sourceSql("f")} AS fuente, COUNT(*)::int AS sesiones FROM f GROUP BY 1 ORDER BY 2 DESC`,
    timed<{ device: string; visitantes: number }[]>`
      SELECT COALESCE(pv."device", 'desktop') AS device, COUNT(DISTINCT ${visitorKeySql("pv")})::int AS visitantes
      FROM "PageView" pv WHERE pv."createdAt" >= ${from} AND pv."createdAt" < ${to} AND ${realPageViewSql("pv")}
      GROUP BY 1`,
    timed<{ path: string; visitas: number }[]>`
      SELECT pv."path", COUNT(*)::int AS visitas
      FROM "PageView" pv WHERE pv."createdAt" >= ${from} AND pv."createdAt" < ${to} AND ${realPageViewSql("pv")}
        AND NOT ${profilePageSql("pv")}
      GROUP BY 1 ORDER BY 2 DESC LIMIT 8`,
  ]);
  return { ...totals[0], series, sources, devices, pages };
}

async function contactsBlock({ from, to }: Range, byHour: boolean) {
  const bucket = byHour ? "hour" : "day";
  // Contacto único: persona + perfil + día. Perfiles del equipo/prueba fuera.
  const contactCte = Prisma.sql`
    WITH c AS (
      SELECT DISTINCT ON (k) k, ua."targetId", ua."createdAt" FROM (
        SELECT ua.*, (COALESCE(ua."userId"::text, ua."visitorId", ua."sessionId", ua."id"::text) || ':' ||
          COALESCE(ua."targetId"::text, '') || ':' || to_char(${local('ua."createdAt"')}, 'YYYY-MM-DD')) AS k
        FROM "UserAction" ua
        WHERE ua."action" IN (${Prisma.join(CONTACT_ACTIONS)}) AND ua."createdAt" >= ${from} AND ua."createdAt" < ${to}
          AND (ua."userId" IS NULL OR ua."userId" NOT IN ${staffIdsSql()})
      ) ua ORDER BY k, ua."createdAt"
    )`;
  const [totals, series, topProfiles, topCities, conversations] = await Promise.all([
    timed<{ contactos: number; perfiles: number }[]>`
      ${contactCte} SELECT COUNT(*)::int AS contactos, COUNT(DISTINCT c."targetId")::int AS perfiles FROM c`,
    timed<{ t: Date; contactos: number }[]>`
      ${contactCte} SELECT date_trunc(${bucket}, ${local('c."createdAt"')}) AS t, COUNT(*)::int AS contactos FROM c GROUP BY 1 ORDER BY 1`,
    timed<{ id: string; username: string; displayName: string | null; avatarUrl: string | null; city: string | null; contactos: number }[]>`
      ${contactCte}
      SELECT u."id", u."username", u."displayName", u."avatarUrl", u."city", COUNT(*)::int AS contactos
      FROM c JOIN "User" u ON u."id"::text = c."targetId"::text
      GROUP BY 1, 2, 3, 4, 5 ORDER BY contactos DESC LIMIT 8`,
    timed<{ city: string; contactos: number }[]>`
      ${contactCte}
      SELECT COALESCE(NULLIF(btrim(u."city"), ''), 'Sin comuna') AS city, COUNT(*)::int AS contactos
      FROM c JOIN "User" u ON u."id"::text = c."targetId"::text
      GROUP BY 1 ORDER BY 2 DESC LIMIT 8`,
    // Conversaciones nuevas en el chat de UZEED (pares que se escriben por primera vez).
    timed<{ nuevas: number }[]>`
      WITH m AS (
        SELECT DISTINCT LEAST("fromId", "toId") AS a, GREATEST("fromId", "toId") AS b FROM "Message"
        WHERE "createdAt" >= ${from} AND "createdAt" < ${to}
          AND "fromId" NOT IN ${staffIdsSql()} AND "toId" NOT IN ${staffIdsSql()}
      )
      SELECT COUNT(*)::int AS nuevas FROM m WHERE NOT EXISTS (
        SELECT 1 FROM "Message" o WHERE o."createdAt" < ${from}
          AND ((o."fromId" = m.a AND o."toId" = m.b) OR (o."fromId" = m.b AND o."toId" = m.a)))`,
  ]);
  return { ...totals[0], chatsNuevos: conversations[0]?.nuevas ?? 0, series, topProfiles, topCities };
}

async function signupsBlock({ from, to }: Range, byHour: boolean) {
  const bucket = byHour ? "hour" : "day";
  const [totals, series] = await Promise.all([
    timed<{ profesionales: number; publicadas: number; clientes: number; otros: number }[]>`
      SELECT
        COUNT(*) FILTER (WHERE u."profileType" = 'PROFESSIONAL')::int AS profesionales,
        COUNT(*) FILTER (WHERE u."profileType" = 'PROFESSIONAL' AND u."isActive" AND u."isVerified" AND u."riskHoldAt" IS NULL)::int AS publicadas,
        COUNT(*) FILTER (WHERE u."profileType" IN ('CLIENT', 'VIEWER'))::int AS clientes,
        COUNT(*) FILTER (WHERE u."profileType" NOT IN ('PROFESSIONAL', 'CLIENT', 'VIEWER'))::int AS otros
      FROM "User" u
      WHERE u."createdAt" >= ${from} AND u."createdAt" < ${to} AND u."deletedAt" IS NULL AND NOT u."adminManaged" AND ${realUserSql("u")}`,
    timed<{ t: Date; profesionales: number; clientes: number }[]>`
      SELECT date_trunc(${bucket}, ${local('u."createdAt"')}) AS t,
        COUNT(*) FILTER (WHERE u."profileType" = 'PROFESSIONAL')::int AS profesionales,
        COUNT(*) FILTER (WHERE u."profileType" IN ('CLIENT', 'VIEWER'))::int AS clientes
      FROM "User" u
      WHERE u."createdAt" >= ${from} AND u."createdAt" < ${to} AND u."deletedAt" IS NULL AND NOT u."adminManaged" AND ${realUserSql("u")}
      GROUP BY 1 ORDER BY 1`,
  ]);
  return { ...totals[0], series };
}

/** Rellena la serie para que no falten días/horas sin datos (y la alinea con el periodo anterior). */
function fill<T extends { t: Date }>(rows: T[], range: Range, byHour: boolean, keys: (keyof T)[]) {
  const map = new Map(rows.map((r) => [new Date(r.t).toISOString().slice(0, byHour ? 13 : 10), r]));
  const out: Array<Record<string, number | string>> = [];
  // Recorre en hora de Chile, a partir del inicio del rango.
  const fmt = new Intl.DateTimeFormat("sv-SE", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hour12: false });
  const seen = new Set<string>();
  for (let t = range.from.getTime(); t < range.to.getTime(); t += 3600_000) {
    const p = Object.fromEntries(fmt.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    const hour = p.hour === "24" ? "00" : p.hour;
    const key = byHour ? `${p.year}-${p.month}-${p.day}T${hour}` : `${p.year}-${p.month}-${p.day}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const row = map.get(key);
    const item: Record<string, number | string> = { label: byHour ? `${hour}:00` : `${p.day}/${p.month}` };
    for (const k of keys) item[k as string] = row ? Number(row[k]) || 0 : 0;
    out.push(item);
  }
  return out;
}

const PERIODS = ["hoy", "7d", "30d", "90d"] as const;

/* Caché corta por periodo: abrir y volver a abrir la página no repite todas
   las consultas. "Hoy" se refresca cada minuto; el resto cada 5. */
const insightsCache = new Map<string, { at: number; body: unknown }>();
const CACHE_MS: Record<string, number> = { hoy: 60_000, "7d": 300_000, "30d": 300_000, "90d": 300_000 };

adminInsightsRouter.get(
  "/insights",
  asyncHandler(async (req, res) => {
    const key = String(req.query.period || "7d");
    const hit = insightsCache.get(key);
    if (hit && Date.now() - hit.at < (CACHE_MS[key] ?? 300_000) && req.query.fresh !== "1") {
      res.setHeader("Cache-Control", "no-store");
      return res.json(hit.body);
    }
    const periodo = (PERIODS as readonly string[]).includes(String(req.query.period)) ? (String(req.query.period) as (typeof PERIODS)[number]) : "7d";
    const p = resolvePeriod({ periodo });
    const cur = { from: p.from, to: p.to };
    const prev = { from: p.previous.from, to: p.previous.to };
    const byHour = periodo === "hoy";

    const [v, vp, c, cp, s, sp] = await Promise.all([
      visitsBlock(cur, byHour),
      visitsBlock(prev, byHour),
      contactsBlock(cur, byHour),
      contactsBlock(prev, byHour),
      signupsBlock(cur, byHour),
      signupsBlock(prev, byHour),
    ]);

    const vSeries = fill(v.series, cur, byHour, ["visitantes"]);
    const vPrev = fill(vp.series, prev, byHour, ["visitantes"]);
    const cSeries = fill(c.series, cur, byHour, ["contactos"]);
    const sSeries = fill(s.series, cur, byHour, ["profesionales", "clientes"]);

    const body = {
      period: { key: periodo, label: p.label, from: p.from, to: p.to, inProgress: p.inProgress, previousLabel: p.previous.label },
      visits: {
        visitors: v.visitantes,
        visitorsPrev: vp.visitantes,
        pageviews: v.visitas,
        pageviewsPrev: vp.visitas,
        sessions: v.sesiones,
        profileViews: v.fichas,
        profileViewsPrev: vp.fichas,
        series: vSeries.map((x, i) => ({ ...x, prev: vPrev[i]?.visitantes ?? null })),
        sources: v.sources,
        devices: v.devices,
        pages: v.pages,
      },
      contacts: {
        contacts: c.contactos,
        contactsPrev: cp.contactos,
        profiles: c.perfiles,
        chats: c.chatsNuevos,
        chatsPrev: cp.chatsNuevos,
        series: cSeries,
        topProfiles: c.topProfiles,
        topCities: c.topCities,
      },
      signups: {
        professionals: s.profesionales,
        professionalsPrev: sp.profesionales,
        published: s.publicadas,
        clients: s.clientes,
        clientsPrev: sp.clientes,
        series: sSeries,
      },
      notes: {
        criteria:
          "Sin bots, sin el equipo y sin /admin. Visitantes = navegadores distintos. Contactos = clics a WhatsApp o teléfono, uno por persona, perfil y día. Registros sin perfiles cargados por el equipo.",
      },
    };
    insightsCache.set(periodo, { at: Date.now(), body });
    res.setHeader("Cache-Control", "no-store");
    res.json(body);
  }),
);
