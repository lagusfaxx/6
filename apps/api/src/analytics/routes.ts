import { Router } from "express";
import rateLimit from "express-rate-limit";
import { prisma } from "../db";
import { asyncHandler } from "../lib/asyncHandler";
import { broadcast } from "../realtime/sse";
import { chileStartOfToday } from "../lib/chileTime";
import { recordAccountSignal } from "../risk/accountRisk";
import { cleanLatLng, decodeCfCity, ipGeoFromHeaders, notePresence } from "../lib/livePresence";

export const analyticsRouter = Router();

/** Ids que genera el navegador (UUID): se aceptan sólo si tienen esa forma. */
function clientId(value: unknown): string | null {
  return typeof value === "string" && /^[A-Za-z0-9-]{8,64}$/.test(value) ? value : null;
}

function shortText(value: unknown, max = 100): string | null {
  if (typeof value !== "string") return null;
  const t = value.trim().replace(/[\u0000-\u001f]/g, "");
  return t ? t.slice(0, max) : null;
}

/** "mobile" | "tablet" | "desktop" a partir del user agent. */
export function deviceFromUserAgent(ua: string | null | undefined): string | null {
  if (!ua) return null;
  if (/iPad|Tablet|PlayBook|Silk|(Android(?!.*Mobile))/i.test(ua)) return "tablet";
  if (/Mobi|Android|iPhone|iPod|Windows Phone|Opera Mini|IEMobile/i.test(ua)) return "mobile";
  return "desktop";
}

const analyticsLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 60,
  message: { error: "TOO_MANY_REQUESTS" },
  standardHeaders: true,
  legacyHeaders: false,
});

/* ─── Track page view (called from frontend) ─── */

analyticsRouter.post(
  "/analytics/pageview",
  analyticsLimiter,
  asyncHandler(async (req, res) => {
    const { path, referrer, sessionId, visitorId, utm, standalone, geo } = req.body;
    if (!path || typeof path !== "string") {
      return res.status(400).json({ error: "path required" });
    }

    const userId = req.session?.userId || null;
    const userAgent = req.headers["user-agent"] || null;
    const forwarded = req.headers["x-forwarded-for"];
    const ip = typeof forwarded === "string" ? forwarded.split(",")[0]?.trim() : req.ip;

    // Basic city/country from Cloudflare or similar headers
    const city = decodeCfCity(req.headers["cf-ipcity"]) || (req.headers["x-vercel-ip-city"] as string) || null;
    const country = (req.headers["cf-ipcountry"] as string) || (req.headers["x-vercel-ip-country"] as string) || null;

    await prisma.pageView.create({
      data: {
        path: path.slice(0, 500),
        userId,
        sessionId: clientId(sessionId),
        visitorId: clientId(visitorId),
        utmSource: shortText(utm?.source),
        utmMedium: shortText(utm?.medium),
        utmCampaign: shortText(utm?.campaign),
        device: deviceFromUserAgent(typeof userAgent === "string" ? userAgent : null),
        displayMode: standalone === true ? "pwa" : "browser",
        referrer: referrer ? String(referrer).slice(0, 500) : null,
        userAgent: userAgent ? String(userAgent).slice(0, 500) : null,
        city,
        country,
      },
    });

    // Presencia en vivo (memoria): el visitante está aquí ahora.
    const device = deviceFromUserAgent(typeof userAgent === "string" ? userAgent : null);
    void notePresence({
      key: clientId(visitorId) || clientId(sessionId),
      path,
      device,
      userId,
      userAgent: typeof userAgent === "string" ? userAgent : null,
      gps: Array.isArray(geo) ? cleanLatLng(geo[0], geo[1]) : null,
      ipGeo: ipGeoFromHeaders(req.headers),
    });

    // Aparato + conexión de la cuenta, para detectar perfiles en serie.
    if (userId) void recordAccountSignal(req, userId, "visit", { visitorId: clientId(visitorId) });

    res.json({ ok: true });
  }),
);

/* ─── Señal de presencia (cada ~60 s con la pestaña visible) ───
   Sólo alimenta el contador "en vivo" del panel; no se guarda en la base. */

const heartbeatLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 12,
  message: { error: "TOO_MANY_REQUESTS" },
  standardHeaders: true,
  legacyHeaders: false,
});

analyticsRouter.post(
  "/analytics/heartbeat",
  heartbeatLimiter,
  asyncHandler(async (req, res) => {
    const { path, sessionId, visitorId, geo } = req.body ?? {};
    if (typeof path !== "string" || !path.startsWith("/")) return res.status(400).json({ error: "path required" });
    const userAgent = typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : null;
    await notePresence({
      key: clientId(visitorId) || clientId(sessionId),
      path,
      device: deviceFromUserAgent(userAgent),
      userId: req.session?.userId || null,
      userAgent,
      gps: Array.isArray(geo) ? cleanLatLng(geo[0], geo[1]) : null,
      ipGeo: ipGeoFromHeaders(req.headers),
    });
    res.status(204).end();
  }),
);

/* ─── Impresiones en listados (una llamada por página de resultados) ───
   Agregado por perfil y día: cuántas veces apareció y en qué posiciones.
   Con las vistas de la ficha da el CTR listado → perfil. */

analyticsRouter.post(
  "/analytics/impressions",
  analyticsLimiter,
  asyncHandler(async (req, res) => {
    const ids: unknown = req.body?.ids;
    const start = Number(req.body?.start) || 0;
    if (!Array.isArray(ids) || ids.length === 0) return res.status(400).json({ error: "ids required" });
    const clean = ids
      .slice(0, 120)
      .filter((v): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v));
    if (!clean.length) return res.json({ ok: true });
    const positions = clean.map((_, i) => start + i + 1);
    // Un solo upsert para toda la página. La fecha es la de Chile.
    await prisma.$executeRaw`
      INSERT INTO "ProfileDailyStats" ("profileId", "date", "impressions", "positionSum", "updatedAt")
      SELECT id, (now() AT TIME ZONE 'America/Santiago')::date, 1, pos, now()
      FROM unnest(${clean}::uuid[], ${positions}::int[]) AS t(id, pos)
      ON CONFLICT ("profileId", "date") DO UPDATE
        SET "impressions" = "ProfileDailyStats"."impressions" + 1,
            "positionSum" = "ProfileDailyStats"."positionSum" + EXCLUDED."positionSum",
            "updatedAt" = now()`;
    res.json({ ok: true });
  }),
);

/* ─── Track user action (called from frontend) ─── */

analyticsRouter.post(
  "/analytics/action",
  analyticsLimiter,
  asyncHandler(async (req, res) => {
    const { action, targetId, metadata, sessionId, visitorId } = req.body;
    if (!action || typeof action !== "string") {
      return res.status(400).json({ error: "action required" });
    }

    const userId = req.session?.userId || null;

    console.log("[analytics] action:", action, "target:", targetId, "user:", userId);

    await prisma.userAction.create({
      data: {
        action: action.slice(0, 100),
        userId,
        sessionId: clientId(sessionId),
        visitorId: clientId(visitorId),
        targetId: targetId || null,
        metadata: metadata || null,
      },
    });

    // Social proof broadcast on WhatsApp click
    if (action === "whatsapp_click" && metadata?.displayName) {
      broadcast("social_proof", {
        kind: "whatsapp",
        displayName: String(metadata.displayName),
        profileId: targetId || null,
        t: Date.now(),
      });
    }

    res.json({ ok: true });
  }),
);

/* ─── Admin: comprehensive analytics dashboard ─── */

analyticsRouter.get(
  "/admin/analytics",
  asyncHandler(async (req, res) => {
    // Esta ruta no pasa por requireAdmin: valida el rol a mano. Las cuentas
    // de equipo (MODERATOR) también leen estadísticas, y sólo es un GET.
    if (!req.session?.userId) return res.status(401).json({ error: "UNAUTHENTICATED" });
    const user = await prisma.user.findUnique({
      where: { id: req.session.userId },
      select: { role: true },
    });
    if (user?.role !== "ADMIN" && user?.role !== "MODERATOR") {
      return res.status(403).json({ error: "FORBIDDEN" });
    }

    const now = new Date();
    // Día calendario de Chile (el servidor corre en UTC).
    const today = chileStartOfToday(now);
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    const period = String(req.query.period || "7d");
    // "24h" son las últimas 24 horas; antes partía en la medianoche de ayer y
    // sumaba hasta 48 horas.
    const last24h = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const periodStart = period === "30d" ? thirtyDaysAgo : period === "24h" ? last24h : sevenDaysAgo;

    const [
      // Visits
      totalPageViews,
      todayPageViews,
      uniqueVisitors,
      topPages,
      // User counts
      totalUsers,
      totalProfessionals,
      newUsersToday,
      activeUsersToday,
      // Actions
      topActions,
      // Locations
      topCities,
      topCountries,
      // Interactions
      totalMessages,
      totalVideocallBookings,
      totalServiceRequests,
      totalFavorites,
      // WhatsApp
      totalWhatsAppClicks,
      topWhatsAppProfiles,
      // Daily breakdown
      dailyViews,
      dailyNewUsers,
      // Profile stats
      profilesWithoutPhotos,
      inactiveProfiles,
      // Messaging rankings
      topMessagedProfessionals,
      topContactingClients,
    ] = await Promise.all([
      // Total page views in period
      prisma.pageView.count({ where: { createdAt: { gte: periodStart } } }),
      // Today's views
      prisma.pageView.count({ where: { createdAt: { gte: today } } }),
      // Unique visitors (by sessionId or userId)
      prisma.pageView.groupBy({
        by: ["sessionId"],
        where: { createdAt: { gte: periodStart }, sessionId: { not: null } },
      }).then((r) => r.length),
      // Top pages
      prisma.pageView.groupBy({
        by: ["path"],
        where: { createdAt: { gte: periodStart } },
        _count: { id: true },
        orderBy: { _count: { id: "desc" } },
        take: 15,
      }),
      // Total users
      prisma.user.count(),
      // Total professionals
      prisma.user.count({ where: { profileType: "PROFESSIONAL" } }),
      // New users today
      prisma.user.count({ where: { createdAt: { gte: today } } }),
      // Active users today
      prisma.user.count({
        where: { OR: [{ isOnline: true }, { lastSeen: { gte: today } }] },
      }),
      // Top user actions
      prisma.userAction.groupBy({
        by: ["action"],
        // Los eventos del embudo de registro (reg_*) tienen su propia pantalla.
        where: { createdAt: { gte: periodStart }, NOT: { action: { startsWith: "reg_" } } },
        _count: { id: true },
        orderBy: { _count: { id: "desc" } },
        take: 15,
      }),
      // Top cities
      prisma.pageView.groupBy({
        by: ["city"],
        where: { createdAt: { gte: periodStart }, city: { not: null } },
        _count: { id: true },
        orderBy: { _count: { id: "desc" } },
        take: 10,
      }),
      // Top countries
      prisma.pageView.groupBy({
        by: ["country"],
        where: { createdAt: { gte: periodStart }, country: { not: null } },
        _count: { id: true },
        orderBy: { _count: { id: "desc" } },
        take: 10,
      }),
      // Messages in period
      prisma.message.count({ where: { createdAt: { gte: periodStart } } }),
      // Videocall bookings in period
      prisma.videocallBooking.count({ where: { createdAt: { gte: periodStart } } }),
      // Service requests in period
      prisma.serviceRequest.count({ where: { createdAt: { gte: periodStart } } }),
      // Favorites in period
      prisma.favorite.count({ where: { createdAt: { gte: periodStart } } }),
      // WhatsApp clicks in period
      prisma.userAction.count({ where: { action: "whatsapp_click", createdAt: { gte: periodStart } } }),
      // Top profiles contacted via WhatsApp
      prisma.userAction.groupBy({
        by: ["targetId"],
        where: { action: "whatsapp_click", createdAt: { gte: periodStart }, targetId: { not: null } },
        _count: { id: true },
        orderBy: { _count: { id: "desc" } },
        take: 15,
      }),
      // Daily page views breakdown (last 7 or 30 days)
      prisma.$queryRawUnsafe<{ day: string; count: bigint }[]>(
        `SELECT DATE("createdAt") as day, COUNT(*)::bigint as count
         FROM "PageView"
         WHERE "createdAt" >= $1
         GROUP BY DATE("createdAt")
         ORDER BY day ASC`,
        periodStart,
      ),
      // Daily new users breakdown
      prisma.$queryRawUnsafe<{ day: string; count: bigint }[]>(
        `SELECT DATE("createdAt") as day, COUNT(*)::bigint as count
         FROM "User"
         WHERE "createdAt" >= $1
         GROUP BY DATE("createdAt")
         ORDER BY day ASC`,
        periodStart,
      ),
      // Professionals without photos
      prisma.user.count({
        where: {
          profileType: "PROFESSIONAL",
          avatarUrl: null,
          coverUrl: null,
        },
      }),
      // Inactive professionals (no login in 48h+)
      prisma.user.count({
        where: {
          profileType: "PROFESSIONAL",
          OR: [
            { lastSeen: { lt: new Date(now.getTime() - 48 * 60 * 60 * 1000) } },
            { lastSeen: null },
          ],
        },
      }),
      // Professionals ranked by messages received in period
      prisma.$queryRawUnsafe<{ id: string; messages: bigint; senders: bigint }[]>(
        `SELECT m."toId" AS id,
                COUNT(*)::bigint AS messages,
                COUNT(DISTINCT m."fromId")::bigint AS senders
         FROM "Message" m
         JOIN "User" u ON u.id = m."toId"
         WHERE m."createdAt" >= $1
           AND u."profileType" IN ('PROFESSIONAL', 'ESTABLISHMENT', 'SHOP')
         GROUP BY m."toId"
         ORDER BY messages DESC
         LIMIT 10`,
        periodStart,
      ),
      // Clients ranked by distinct professional profiles contacted in period
      prisma.$queryRawUnsafe<{ id: string; profiles: bigint; messages: bigint }[]>(
        `SELECT m."fromId" AS id,
                COUNT(DISTINCT m."toId")::bigint AS profiles,
                COUNT(*)::bigint AS messages
         FROM "Message" m
         JOIN "User" c ON c.id = m."fromId"
         JOIN "User" p ON p.id = m."toId"
         WHERE m."createdAt" >= $1
           AND c."profileType" IN ('CLIENT', 'VIEWER')
           AND p."profileType" IN ('PROFESSIONAL', 'ESTABLISHMENT', 'SHOP')
         GROUP BY m."fromId"
         ORDER BY profiles DESC, messages DESC
         LIMIT 10`,
        periodStart,
      ),
    ]);

    // Resolve display names for messaging rankings in one query
    const messagingUserIds = [
      ...topMessagedProfessionals.map((r) => r.id),
      ...topContactingClients.map((r) => r.id),
    ];
    const messagingUsers = messagingUserIds.length
      ? await prisma.user.findMany({
          where: { id: { in: messagingUserIds } },
          select: { id: true, displayName: true, username: true, city: true, profileType: true },
        })
      : [];
    const messagingUserMap = new Map(messagingUsers.map((u) => [u.id, u]));

    res.json({
      period,
      visits: {
        total: totalPageViews,
        today: todayPageViews,
        uniqueVisitors,
        topPages: topPages.map((p) => ({ path: p.path, count: p._count.id })),
        daily: dailyViews.map((d) => ({ day: String(d.day), count: Number(d.count) })),
      },
      users: {
        total: totalUsers,
        professionals: totalProfessionals,
        newToday: newUsersToday,
        activeToday: activeUsersToday,
        dailyNew: dailyNewUsers.map((d) => ({ day: String(d.day), count: Number(d.count) })),
        profilesWithoutPhotos,
        inactiveProfiles,
      },
      actions: {
        top: topActions.map((a) => ({ action: a.action, count: a._count.id })),
      },
      interactions: {
        messages: totalMessages,
        videocallBookings: totalVideocallBookings,
        serviceRequests: totalServiceRequests,
        favorites: totalFavorites,
        whatsappClicks: totalWhatsAppClicks,
      },
      whatsapp: {
        total: totalWhatsAppClicks,
        topProfiles: await (async () => {
          const profileIds = topWhatsAppProfiles.map((p) => p.targetId).filter(Boolean) as string[];
          if (!profileIds.length) return [];
          const users = await prisma.user.findMany({
            where: { id: { in: profileIds } },
            select: { id: true, displayName: true, username: true },
          });
          const nameMap = new Map(users.map((u) => [u.id, u.displayName || u.username || u.id]));
          return topWhatsAppProfiles.map((p) => ({
            profileId: p.targetId,
            displayName: nameMap.get(p.targetId!) || p.targetId,
            count: p._count.id,
          }));
        })(),
      },
      locations: {
        cities: topCities.map((c) => ({ city: c.city, count: c._count.id })),
        countries: topCountries.map((c) => ({ country: c.country, count: c._count.id })),
      },
      messaging: {
        topProfessionals: topMessagedProfessionals.map((r) => {
          const u = messagingUserMap.get(r.id);
          return {
            profileId: r.id,
            displayName: u?.displayName || u?.username || r.id,
            username: u?.username || null,
            city: u?.city || null,
            messages: Number(r.messages),
            uniqueSenders: Number(r.senders),
          };
        }),
        topClients: topContactingClients.map((r) => {
          const u = messagingUserMap.get(r.id);
          return {
            userId: r.id,
            displayName: u?.displayName || u?.username || r.id,
            username: u?.username || null,
            profilesContacted: Number(r.profiles),
            messages: Number(r.messages),
          };
        }),
      },
    });
  }),
);
