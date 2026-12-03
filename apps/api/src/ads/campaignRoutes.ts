import { Router, type Request } from "express";
import rateLimit from "express-rate-limit";
import multer from "multer";
import sharp from "sharp";
import fs from "fs/promises";
import { createHash } from "crypto";
import { prisma } from "../db";
import { config } from "../config";
import { asyncHandler } from "../lib/asyncHandler";
import { requireAdmin } from "../auth/middleware";
import { createFlowPayment } from "../khipu/client";
import { LocalStorageProvider } from "../storage/localStorageProvider";
import { safeUploadFilename } from "../lib/uploadFilename";
import { isUUID } from "../lib/validators";
import { BOT_UA_PATTERN } from "../lib/statsFilters";
import { sendAdCampaignEmail } from "../lib/notificationEmail";
import {
  BANNER_RULES,
  CTR_RANGE,
  DIRECT_SLOTS,
  ZONE_RE,
  checkCapacity,
  chileDay,
  comunaPrice,
  estimate,
  getInventory,
  getPlans,
  occupyingWhere,
  quote,
  savePlanPrices,
  takenComunas,
  unitDays,
  usedSlots,
  type PlanCode,
} from "./campaigns";

/**
 * Publicidad directa (banners de comercios y páginas).
 *
 * Flujo: el anunciante crea la campaña y sube su banner → el equipo la revisa
 * (aprobar o rechazar con motivo) → aprobada, el anunciante paga con Flow (o
 * el equipo la marca pagada si fue por transferencia) → sale al aire por los
 * días comprados, con prioridad sobre ExoClick en sus espacios.
 */

export const adCampaignRouter = Router();

const storage = new LocalStorageProvider({
  baseDir: config.storageDir,
  publicPathPrefix: `${config.apiUrl.replace(/\/$/, "")}/uploads`,
});

const upload = multer({
  storage: multer.diskStorage({
    destination: async (_req, _file, cb) => {
      await storage.ensureBaseDir();
      cb(null, config.storageDir);
    },
    filename: (_req, file, cb) => cb(null, safeUploadFilename(file)),
  }),
  limits: { fileSize: BANNER_RULES.maxBytes },
  fileFilter: (_req, file, cb) => {
    if (!BANNER_RULES.mimes.includes((file.mimetype || "").toLowerCase())) return cb(new Error("BANNER_TYPE"));
    cb(null, true);
  },
});

const writeLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 20,
  message: { error: "TOO_MANY_REQUESTS", message: "Demasiados intentos. Espera un momento." },
  standardHeaders: true,
  legacyHeaders: false,
});

const BOT_RE = new RegExp(BOT_UA_PATTERN, "i");
const isBot = (req: Request) => BOT_RE.test(String(req.headers["user-agent"] || ""));

function userOf(req: Request): { id: string; role?: string; email?: string } | null {
  return ((req as any).user as any) || null;
}

const STATUS_LABEL: Record<string, string> = {
  PENDING_REVIEW: "En revisión",
  AWAITING_PAYMENT: "Aprobada, falta pagar",
  ACTIVE: "Activa",
  PAUSED: "Pausada",
  REJECTED: "Rechazada",
  CANCELLED: "Cancelada",
  ENDED: "Terminada",
};

/** Estado que se muestra: una activa con la fecha vencida está "terminada". */
function displayStatus(c: { status: string; endsAt: Date | null }) {
  if ((c.status === "ACTIVE" || c.status === "PAUSED") && c.endsAt && c.endsAt.getTime() <= Date.now()) return "ENDED";
  return c.status;
}

function serialize(c: any) {
  const status = displayStatus(c);
  return {
    id: c.id,
    businessName: c.businessName,
    contactPhone: c.contactPhone,
    planCode: c.planCode,
    slots: c.slots,
    zones: c.zones,
    imageUrl: c.imageUrl,
    linkUrl: c.linkUrl,
    altText: c.altText,
    durationUnits: c.durationUnits,
    durationDays: c.durationDays,
    priceClp: c.priceClp,
    status,
    statusLabel: STATUS_LABEL[status] || status,
    rejectReason: c.rejectReason,
    paidAt: c.paidAt?.toISOString() ?? null,
    paidWith: c.paidWith,
    startsAt: c.startsAt?.toISOString() ?? null,
    endsAt: c.endsAt?.toISOString() ?? null,
    impressions: c.impressions,
    clicks: c.clicks,
    ctr: c.impressions ? Math.round((c.clicks / c.impressions) * 10000) / 100 : 0,
    createdAt: c.createdAt.toISOString(),
    advertiser: c.advertiser
      ? { id: c.advertiser.id, username: c.advertiser.username, displayName: c.advertiser.displayName, email: c.advertiser.email }
      : undefined,
  };
}

/** Avisa al anunciante por la campana de la app y por correo. */
async function notifyAdvertiser(campaignId: string, title: string, body: string) {
  try {
    const c = await prisma.adCampaign.findUnique({
      where: { id: campaignId },
      select: { advertiser: { select: { id: true, email: true, displayName: true, username: true } } },
    });
    if (!c) return;
    const url = "/publicidad/panel";
    await prisma.notification
      .create({ data: { userId: c.advertiser.id, type: "ADMIN_MESSAGE", data: { title, body, url } } })
      .catch(() => {});
    if (c.advertiser.email) {
      await sendAdCampaignEmail(c.advertiser.email, c.advertiser.displayName || c.advertiser.username, title, body, url).catch(
        (err) => console.error("[ads] correo al anunciante falló", err?.message || err),
      );
    }
  } catch (err: any) {
    console.error("[ads] aviso al anunciante falló", err?.message || err);
  }
}

/** Avisa al equipo de que hay una campaña nueva por revisar. */
async function notifyAdmins(businessName: string) {
  try {
    const admins = await prisma.user.findMany({ where: { role: "ADMIN" }, select: { id: true } });
    if (!admins.length) return;
    await prisma.notification.createMany({
      data: admins.map((a) => ({
        userId: a.id,
        type: "ADMIN_MESSAGE" as const,
        data: { title: "Publicidad por revisar", body: `${businessName} envió un banner para revisión.`, url: "/admin/publicidad" },
      })),
    });
  } catch (err: any) {
    console.error("[ads] aviso al equipo falló", err?.message || err);
  }
}

/** La campaña queda al aire desde ahora por los días comprados. */
export async function activateCampaign(id: string, paidWith: "FLOW" | "MANUAL", paymentIntentId?: string | null) {
  const c = await prisma.adCampaign.findUnique({ where: { id } });
  if (!c || c.status === "ACTIVE") return c;
  const now = new Date();
  const updated = await prisma.adCampaign.update({
    where: { id },
    data: {
      status: "ACTIVE",
      paidAt: now,
      paidWith,
      paymentIntentId: paymentIntentId ?? c.paymentIntentId,
      startsAt: now,
      endsAt: new Date(now.getTime() + c.durationDays * 24 * 60 * 60 * 1000),
    },
  });
  invalidateDirectCache();
  await notifyAdvertiser(
    id,
    "Tu publicidad está al aire",
    `Recibimos el pago y tu banner de ${c.businessName} ya se está mostrando en UZEED hasta el ` +
      `${updated.endsAt!.toLocaleDateString("es-CL", { day: "numeric", month: "long", year: "numeric" })}. ` +
      "En tu panel ves las vistas y los clicks día a día.",
  );
  return updated;
}

/* ── Público: planes, simulación y anuncios vigentes ───────────────────── */

adCampaignRouter.get(
  "/ads/plans",
  asyncHandler(async (_req, res) => {
    const [{ plans, tiers }, inv, taken, used] = await Promise.all([getPlans(), getInventory(), takenComunas(), usedSlots()]);
    res.setHeader("Cache-Control", "public, max-age=300");
    return res.json({
      plans: plans.map((p) => {
        const unitDaysN = unitDays(p.unit);
        return {
          ...p,
          freeSlots: p.needsZone ? null : Math.max(0, p.maxConcurrent - (used[p.code] || 0)),
          /** Simulación de una unidad (semana o mes) siendo el único anunciante del espacio. */
          estimate: p.needsZone ? null : estimate(p, inv, unitDaysN),
        };
      }),
      comunas: Object.entries(inv.comunas)
        .filter(([slug]) => ZONE_RE.test(slug))
        .map(([slug, views]) => {
          const plan = plans.find((x) => x.code === "COMUNA")!;
          return {
            slug,
            views,
            priceClp: comunaPrice(inv.comunasPrecio[slug] || 0, tiers),
            taken: taken.includes(slug),
            estimate: estimate(plan, inv, 30, [slug]),
          };
        })
        .sort((a, b) => b.views - a.views),
      audience: { listados: inv.listados, fichas: inv.fichas, home: inv.home, personas: inv.personas, contactos: inv.contactos, movilPct: inv.movilPct, updatedAt: inv.updatedAt },
      ctrRange: CTR_RANGE,
      rules: {
        minWidth: BANNER_RULES.minWidth,
        minHeight: BANNER_RULES.minHeight,
        ratio: "6:5",
        recommended: `${BANNER_RULES.outWidth}×${BANNER_RULES.outHeight}`,
        maxMb: BANNER_RULES.maxBytes / 1024 / 1024,
        formats: ["JPG", "PNG", "WebP"],
      },
    });
  }),
);

/* Campañas al aire, para que la web elija qué banner mostrar. Caché corto. */
type DirectAd = { id: string; imageUrl: string; linkUrl: string; altText: string | null; businessName: string; slots: string[]; zones: string[] };
let directCache: { at: number; ads: DirectAd[] } | null = null;
function invalidateDirectCache() {
  directCache = null;
}
async function liveCampaigns(): Promise<DirectAd[]> {
  if (directCache && Date.now() - directCache.at < 30_000) return directCache.ads;
  const now = new Date();
  const rows = await prisma.adCampaign.findMany({
    where: { status: "ACTIVE", startsAt: { lte: now }, endsAt: { gt: now } },
    select: { id: true, imageUrl: true, linkUrl: true, altText: true, businessName: true, slots: true, zones: true },
  });
  directCache = { at: Date.now(), ads: rows };
  return rows;
}

adCampaignRouter.get(
  "/ads/direct",
  asyncHandler(async (_req, res) => {
    const ads = await liveCampaigns();
    res.setHeader("Cache-Control", "public, max-age=60");
    return res.json({
      ads: ads.map((a) => ({ id: a.id, imageUrl: a.imageUrl, altText: a.altText || a.businessName, slots: a.slots, zones: a.zones })),
    });
  }),
);

/* Conteo de vistas y clicks. Se descartan bots y repeticiones seguidas de la
   misma persona (recargar la página no infla los números del anunciante). */
const seen = new Map<string, number>();
const VIEW_REPEAT_MS = 5 * 60 * 1000;
const CLICK_REPEAT_MS = 60 * 60 * 1000;
setInterval(() => {
  const now = Date.now();
  for (const [k, until] of seen) if (until < now) seen.delete(k);
}, 10 * 60 * 1000).unref();

function viewerKey(req: Request, vid?: unknown) {
  const v = typeof vid === "string" && /^[A-Za-z0-9_-]{8,80}$/.test(vid) ? vid : "";
  if (v) return v;
  const ip = String(req.headers["cf-connecting-ip"] || req.headers["x-forwarded-for"] || req.ip || "").split(",")[0].trim();
  return createHash("sha256").update(`${ip}|${req.headers["user-agent"] || ""}`).digest("hex").slice(0, 24);
}

function firstTime(key: string, ttl: number) {
  const now = Date.now();
  const until = seen.get(key);
  if (until && until > now) return false;
  seen.set(key, now + ttl);
  return true;
}

async function count(id: string, kind: "impressions" | "clicks") {
  const day = chileDay();
  await prisma.$transaction([
    prisma.adCampaign.update({ where: { id }, data: { [kind]: { increment: 1 } } }),
    kind === "impressions"
      ? prisma.$executeRaw`INSERT INTO "AdCampaignDay" ("campaignId", "day", "impressions", "clicks") VALUES (${id}::uuid, ${day}::date, 1, 0)
          ON CONFLICT ("campaignId", "day") DO UPDATE SET "impressions" = "AdCampaignDay"."impressions" + 1`
      : prisma.$executeRaw`INSERT INTO "AdCampaignDay" ("campaignId", "day", "impressions", "clicks") VALUES (${id}::uuid, ${day}::date, 0, 1)
          ON CONFLICT ("campaignId", "day") DO UPDATE SET "clicks" = "AdCampaignDay"."clicks" + 1`,
  ]);
}

const trackLimiter = rateLimit({ windowMs: 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false });

adCampaignRouter.post(
  "/ads/track",
  trackLimiter,
  asyncHandler(async (req, res) => {
    const id = String(req.body?.id || "");
    if (!isUUID(id) || isBot(req)) return res.status(204).end();
    const live = await liveCampaigns();
    if (!live.some((a) => a.id === id)) return res.status(204).end();
    if (firstTime(`v:${id}:${viewerKey(req, req.body?.vid)}`, VIEW_REPEAT_MS)) await count(id, "impressions");
    return res.status(204).end();
  }),
);

/* Click: cuenta y redirige al sitio del anunciante. Funciona sin JavaScript. */
adCampaignRouter.get(
  "/ads/c/:id",
  trackLimiter,
  asyncHandler(async (req, res) => {
    const id = String(req.params.id || "");
    if (!isUUID(id)) return res.redirect(302, config.appUrl);
    const live = await liveCampaigns();
    const ad = live.find((a) => a.id === id);
    if (!ad) {
      // Campaña terminada: igual se lleva al anunciante, sin contar.
      const old = await prisma.adCampaign.findUnique({ where: { id }, select: { linkUrl: true } });
      return res.redirect(302, old?.linkUrl || config.appUrl);
    }
    if (!isBot(req) && firstTime(`c:${id}:${viewerKey(req, req.query.v)}`, CLICK_REPEAT_MS)) {
      await count(id, "clicks").catch((err) => console.error("[ads] click no contado", err?.message || err));
    }
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "origin");
    return res.redirect(302, ad.linkUrl);
  }),
);

/* ── Anunciante ─────────────────────────────────────────────────────────── */

adCampaignRouter.post(
  "/ads/campaigns/upload",
  writeLimiter,
  (req, res, next) => {
    upload.single("file")(req, res, (err: any) => {
      if (!err) return next();
      if (err?.code === "LIMIT_FILE_SIZE") {
        return res.status(400).json({ error: "BANNER_TOO_BIG", message: `El banner pesa más de ${BANNER_RULES.maxBytes / 1024 / 1024} MB.` });
      }
      return res.status(400).json({ error: "BANNER_TYPE", message: "El banner debe ser JPG, PNG o WebP (sin GIF animado)." });
    });
  },
  asyncHandler(async (req, res) => {
    if (!userOf(req)) return res.status(401).json({ error: "UNAUTHENTICATED" });
    const file = req.file;
    if (!file) return res.status(400).json({ error: "VALIDATION", message: "Sube la imagen del banner." });
    const remove = () => fs.unlink(file.path).catch(() => {});
    let meta: sharp.Metadata;
    try {
      meta = await sharp(file.path).metadata();
    } catch {
      await remove();
      return res.status(400).json({ error: "BANNER_INVALID", message: "No pudimos leer la imagen. Prueba con otro archivo." });
    }
    const w = meta.width || 0;
    const h = meta.height || 0;
    if (w < BANNER_RULES.minWidth || h < BANNER_RULES.minHeight) {
      await remove();
      return res.status(400).json({
        error: "BANNER_TOO_SMALL",
        message: `El banner mide ${w}×${h} px. El mínimo es ${BANNER_RULES.minWidth}×${BANNER_RULES.minHeight} px (recomendado ${BANNER_RULES.outWidth}×${BANNER_RULES.outHeight}).`,
      });
    }
    const ratio = w / h;
    if (Math.abs(ratio - BANNER_RULES.ratio) / BANNER_RULES.ratio > BANNER_RULES.ratioTolerance) {
      await remove();
      return res.status(400).json({
        error: "BANNER_RATIO",
        message: `El banner debe tener proporción 6:5 (por ejemplo ${BANNER_RULES.outWidth}×${BANNER_RULES.outHeight} px). El tuyo mide ${w}×${h} px.`,
      });
    }
    // Se guarda en WebP al tamaño final: liviano para que no frene la página.
    const outName = file.filename.replace(/\.[^.]+$/, "") + "-ad.webp";
    const outPath = `${config.storageDir.replace(/\/$/, "")}/${outName}`;
    const info = await sharp(file.path, { failOn: "none" })
      .rotate()
      .resize(BANNER_RULES.outWidth, BANNER_RULES.outHeight, { fit: "cover", position: "centre" })
      .webp({ quality: 82 })
      .toFile(outPath);
    await remove();
    return res.json({ url: storage.publicUrl(outName), width: info.width, height: info.height, bytes: info.size });
  }),
);

/** Valida los datos de una campaña (crear o editar). */
async function readCampaignBody(body: any) {
  const businessName = String(body?.businessName || "").trim().slice(0, 80);
  const contactPhone = String(body?.contactPhone || "").replace(/[^\d+ ]/g, "").trim().slice(0, 20) || null;
  const planCode = String(body?.planCode || "") as PlanCode;
  const units = Number(body?.durationUnits);
  const zones = Array.isArray(body?.zones) ? [...new Set(body.zones.map((z: unknown) => String(z).toLowerCase()))].filter((z) => ZONE_RE.test(z as string)) as string[] : [];
  const imageUrl = String(body?.imageUrl || "");
  const altText = String(body?.altText || "").trim().slice(0, 120) || null;
  let linkUrl = String(body?.linkUrl || "").trim();

  if (businessName.length < 2) return { error: "Escribe el nombre de tu negocio." };
  if (!/^https?:\/\//i.test(linkUrl)) linkUrl = `https://${linkUrl}`;
  let parsed: URL;
  try {
    parsed = new URL(linkUrl);
  } catch {
    return { error: "El enlace no es válido." };
  }
  if (!/^https?:$/.test(parsed.protocol) || !parsed.hostname.includes(".")) return { error: "El enlace no es válido." };
  const uploadsBase = `${config.apiUrl.replace(/\/$/, "")}/uploads/`;
  if (!imageUrl.startsWith(uploadsBase) || !imageUrl.endsWith("-ad.webp")) return { error: "Sube el banner antes de enviar." };

  const q = await quote(planCode, units, zones);
  if ("error" in q) return { error: q.error };
  return {
    data: {
      businessName,
      contactPhone,
      planCode,
      slots: q.plan.slots as string[],
      zones: q.plan.needsZone ? zones : [],
      imageUrl,
      imageWidth: BANNER_RULES.outWidth,
      imageHeight: BANNER_RULES.outHeight,
      linkUrl: parsed.toString(),
      altText,
      durationUnits: units,
      durationDays: q.days,
      priceClp: q.priceClp,
    },
    plan: q.plan,
  };
}

adCampaignRouter.post(
  "/ads/quote",
  asyncHandler(async (req, res) => {
    const zones = Array.isArray(req.body?.zones) ? req.body.zones.map(String) : [];
    const q = await quote(String(req.body?.planCode || ""), Number(req.body?.durationUnits), zones);
    if ("error" in q) return res.status(400).json({ error: "VALIDATION", message: q.error });
    const inv = await getInventory();
    const full = await checkCapacity(q.plan, zones);
    return res.json({ priceClp: q.priceClp, days: q.days, estimate: estimate(q.plan, inv, q.days, zones), available: !full, reason: full });
  }),
);

adCampaignRouter.post(
  "/ads/campaigns",
  writeLimiter,
  asyncHandler(async (req, res) => {
    const user = userOf(req);
    if (!user) return res.status(401).json({ error: "UNAUTHENTICATED" });
    if (req.body?.acceptRules !== true) {
      return res.status(400).json({ error: "VALIDATION", message: "Debes aceptar las normas de publicidad." });
    }
    const pending = await prisma.adCampaign.count({ where: { advertiserId: user.id, status: "PENDING_REVIEW" } });
    if (pending >= 5) return res.status(429).json({ error: "TOO_MANY", message: "Ya tienes 5 campañas en revisión. Espera a que las revisemos." });
    const r = await readCampaignBody(req.body);
    if ("error" in r) return res.status(400).json({ error: "VALIDATION", message: r.error });
    const full = await checkCapacity(r.plan, r.data.zones);
    if (full) return res.status(409).json({ error: "NO_CAPACITY", message: full });
    const c = await prisma.adCampaign.create({ data: { ...r.data, advertiserId: user.id } });
    console.log("[ads] campaña enviada a revisión", { id: c.id, by: user.id, plan: c.planCode, price: c.priceClp });
    await notifyAdmins(c.businessName);
    return res.json({ campaign: serialize(c) });
  }),
);

adCampaignRouter.get(
  "/ads/campaigns/mine",
  asyncHandler(async (req, res) => {
    const user = userOf(req);
    if (!user) return res.status(401).json({ error: "UNAUTHENTICATED" });
    const rows = await prisma.adCampaign.findMany({ where: { advertiserId: user.id }, orderBy: { createdAt: "desc" } });
    return res.json({ campaigns: rows.map(serialize) });
  }),
);

async function ownCampaign(req: Request) {
  const user = userOf(req);
  const id = String(req.params.id || "");
  if (!user || !isUUID(id)) return null;
  const c = await prisma.adCampaign.findUnique({ where: { id } });
  if (!c) return null;
  const isStaff = user.role === "ADMIN" || user.role === "MODERATOR";
  if (c.advertiserId !== user.id && !isStaff) return null;
  return c;
}

adCampaignRouter.get(
  "/ads/campaigns/:id/stats",
  asyncHandler(async (req, res) => {
    const c = await ownCampaign(req);
    if (!c) return res.status(404).json({ error: "NOT_FOUND" });
    const days = await prisma.adCampaignDay.findMany({ where: { campaignId: c.id }, orderBy: { day: "asc" } });
    return res.json({
      campaign: serialize(c),
      days: days.map((d) => ({ day: d.day.toISOString().slice(0, 10), impressions: d.impressions, clicks: d.clicks })),
    });
  }),
);

/* Editar: sólo en revisión o rechazada; vuelve a revisión. */
adCampaignRouter.put(
  "/ads/campaigns/:id",
  writeLimiter,
  asyncHandler(async (req, res) => {
    const c = await ownCampaign(req);
    if (!c) return res.status(404).json({ error: "NOT_FOUND" });
    if (!["PENDING_REVIEW", "REJECTED"].includes(c.status)) {
      return res.status(409).json({ error: "NOT_EDITABLE", message: "Esta campaña ya no se puede editar." });
    }
    const r = await readCampaignBody(req.body);
    if ("error" in r) return res.status(400).json({ error: "VALIDATION", message: r.error });
    const updated = await prisma.adCampaign.update({
      where: { id: c.id },
      data: { ...r.data, status: "PENDING_REVIEW", rejectReason: null, reviewedAt: null, reviewedBy: null },
    });
    if (c.status === "REJECTED") await notifyAdmins(updated.businessName);
    return res.json({ campaign: serialize(updated) });
  }),
);

adCampaignRouter.post(
  "/ads/campaigns/:id/cancel",
  asyncHandler(async (req, res) => {
    const c = await ownCampaign(req);
    if (!c) return res.status(404).json({ error: "NOT_FOUND" });
    if (!["PENDING_REVIEW", "AWAITING_PAYMENT", "REJECTED"].includes(c.status)) {
      return res.status(409).json({ error: "NOT_CANCELLABLE", message: "Una campaña pagada no se puede cancelar desde aquí. Escríbenos." });
    }
    const updated = await prisma.adCampaign.update({ where: { id: c.id }, data: { status: "CANCELLED" } });
    return res.json({ campaign: serialize(updated) });
  }),
);

adCampaignRouter.post(
  "/ads/campaigns/:id/pay",
  writeLimiter,
  asyncHandler(async (req, res) => {
    const c = await ownCampaign(req);
    if (!c) return res.status(404).json({ error: "NOT_FOUND" });
    if (c.status !== "AWAITING_PAYMENT") {
      return res.status(409).json({ error: "NOT_PAYABLE", message: "Esta campaña no está esperando pago." });
    }
    if (!config.flowApiKey) {
      return res.status(503).json({ error: "PAYMENT_UNAVAILABLE", message: "El pago en línea no está disponible. Escríbenos para pagar por transferencia." });
    }
    const user = await prisma.user.findUnique({ where: { id: c.advertiserId }, select: { email: true } });
    const email = (user?.email || "").trim().toLowerCase();
    if (!email) return res.status(400).json({ error: "EMAIL_REQUIRED", message: "Tu cuenta necesita un correo para pagar." });

    const intent = await prisma.paymentIntent.create({
      data: {
        subscriberId: c.advertiserId,
        purpose: "AD_CAMPAIGN",
        method: "FLOW",
        status: "PENDING",
        amount: c.priceClp,
        notes: JSON.stringify({ campaignId: c.id, plan: c.planCode }),
      },
    });
    const appUrl = config.appUrl.replace(/\/$/, "");
    const apiUrl = config.apiUrl.replace(/\/$/, "");
    const payment = await createFlowPayment({
      commerceOrder: intent.id,
      subject: `UZEED Publicidad — ${c.businessName}`.slice(0, 100),
      currency: "CLP",
      amount: c.priceClp,
      email,
      urlConfirmation: `${apiUrl}/webhooks/flow/payment`,
      urlReturn: `${appUrl}/pago/exitoso?ref=${intent.id}&next=/publicidad/panel`,
    });
    await prisma.paymentIntent.update({ where: { id: intent.id }, data: { paymentUrl: payment.url, providerPaymentId: payment.token } });
    await prisma.adCampaign.update({ where: { id: c.id }, data: { paymentIntentId: intent.id } });
    return res.json({ url: `${payment.url}?token=${payment.token}` });
  }),
);

/* ── Admin ──────────────────────────────────────────────────────────────── */

adCampaignRouter.get(
  "/admin/ads/campaigns",
  requireAdmin,
  asyncHandler(async (req, res) => {
    const status = String(req.query.status || "");
    const now = new Date();
    const where =
      status === "live"
        ? { status: { in: ["ACTIVE", "PAUSED"] as any }, endsAt: { gt: now } }
        : status === "ended"
          ? { status: { in: ["ACTIVE", "PAUSED"] as any }, endsAt: { lte: now } }
          : status
            ? { status: status as any }
            : {};
    const rows = await prisma.adCampaign.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 200,
      include: { advertiser: { select: { id: true, username: true, displayName: true, email: true } } },
    });
    const counts = await prisma.adCampaign.groupBy({ by: ["status"], _count: { _all: true } });
    const live = await prisma.adCampaign.count({ where: { status: "ACTIVE", endsAt: { gt: now } } });
    const revenue = await prisma.adCampaign.aggregate({ where: { paidAt: { not: null } }, _sum: { priceClp: true } });
    return res.json({
      campaigns: rows.map(serialize),
      counts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])),
      live,
      revenueClp: revenue._sum.priceClp || 0,
    });
  }),
);

adCampaignRouter.post(
  "/admin/ads/campaigns/:id/review",
  requireAdmin,
  asyncHandler(async (req, res) => {
    const id = String(req.params.id || "");
    if (!isUUID(id)) return res.status(404).json({ error: "NOT_FOUND" });
    const c = await prisma.adCampaign.findUnique({ where: { id } });
    if (!c) return res.status(404).json({ error: "NOT_FOUND" });
    if (c.status !== "PENDING_REVIEW") return res.status(409).json({ error: "NOT_PENDING", message: "Esta campaña ya fue revisada." });
    const action = String(req.body?.action || "");
    const by = userOf(req)?.email || "admin";

    if (action === "approve") {
      const { plans } = await getPlans();
      const plan = plans.find((p) => p.code === c.planCode);
      const full = plan ? await checkCapacity(plan, c.zones, c.id) : "Plan no válido.";
      if (full) return res.status(409).json({ error: "NO_CAPACITY", message: full });
      const updated = await prisma.adCampaign.update({
        where: { id },
        data: { status: "AWAITING_PAYMENT", reviewedAt: new Date(), reviewedBy: by, rejectReason: null },
      });
      await notifyAdvertiser(
        id,
        "Tu banner fue aprobado",
        `Revisamos el banner de ${c.businessName} y está aprobado. Paga desde tu panel y sale al aire de inmediato por ` +
          `${c.durationDays} días ($${c.priceClp.toLocaleString("es-CL")}).`,
      );
      return res.json({ campaign: serialize(updated) });
    }
    if (action === "reject") {
      const reason = String(req.body?.reason || "").trim().slice(0, 500);
      if (reason.length < 3) return res.status(400).json({ error: "VALIDATION", message: "Escribe el motivo del rechazo." });
      const updated = await prisma.adCampaign.update({
        where: { id },
        data: { status: "REJECTED", reviewedAt: new Date(), reviewedBy: by, rejectReason: reason },
      });
      await notifyAdvertiser(
        id,
        "Tu banner necesita cambios",
        `Revisamos el banner de ${c.businessName} y no lo pudimos aprobar: ${reason}\nPuedes corregirlo y volver a enviarlo desde tu panel.`,
      );
      return res.json({ campaign: serialize(updated) });
    }
    return res.status(400).json({ error: "VALIDATION", message: "Acción no válida." });
  }),
);

/* Pago por transferencia u otro medio: el equipo la deja al aire a mano. */
adCampaignRouter.post(
  "/admin/ads/campaigns/:id/mark-paid",
  requireAdmin,
  asyncHandler(async (req, res) => {
    const id = String(req.params.id || "");
    if (!isUUID(id)) return res.status(404).json({ error: "NOT_FOUND" });
    const c = await prisma.adCampaign.findUnique({ where: { id } });
    if (!c) return res.status(404).json({ error: "NOT_FOUND" });
    if (c.status !== "AWAITING_PAYMENT") return res.status(409).json({ error: "NOT_PAYABLE", message: "Sólo se marca pagada una campaña aprobada que espera pago." });
    const updated = await activateCampaign(id, "MANUAL");
    console.log("[ads] campaña marcada pagada a mano", { id, by: userOf(req)?.email });
    return res.json({ campaign: serialize(updated) });
  }),
);

adCampaignRouter.post(
  "/admin/ads/campaigns/:id/:action(pause|resume)",
  requireAdmin,
  asyncHandler(async (req, res) => {
    const id = String(req.params.id || "");
    if (!isUUID(id)) return res.status(404).json({ error: "NOT_FOUND" });
    const c = await prisma.adCampaign.findUnique({ where: { id } });
    if (!c) return res.status(404).json({ error: "NOT_FOUND" });
    const pause = req.params.action === "pause";
    if (pause ? c.status !== "ACTIVE" : c.status !== "PAUSED") return res.status(409).json({ error: "INVALID_STATE" });
    const updated = await prisma.adCampaign.update({ where: { id }, data: { status: pause ? "PAUSED" : "ACTIVE" } });
    invalidateDirectCache();
    return res.json({ campaign: serialize(updated) });
  }),
);

adCampaignRouter.get(
  "/admin/ads/plans",
  requireAdmin,
  asyncHandler(async (_req, res) => {
    const { plans, tiers } = await getPlans();
    return res.json({ plans, tiers });
  }),
);

adCampaignRouter.put(
  "/admin/ads/plans",
  requireAdmin,
  asyncHandler(async (req, res) => {
    const pricesIn = (req.body?.prices || {}) as Record<string, unknown>;
    const prices: Partial<Record<PlanCode, number>> = {};
    for (const code of ["LISTADOS", "FICHAS", "HOME", "TODO"] as PlanCode[]) {
      const n = Number(pricesIn[code]);
      if (pricesIn[code] === undefined) continue;
      if (!Number.isInteger(n) || n < 1000 || n > 10_000_000) {
        return res.status(400).json({ error: "VALIDATION", message: `Precio no válido para ${code}.` });
      }
      prices[code] = n;
    }
    const t = req.body?.tiers || {};
    const tiers: Record<string, number> = {};
    for (const k of ["high", "mid", "low", "highFrom", "midFrom"]) {
      if (t[k] === undefined) continue;
      const n = Number(t[k]);
      if (!Number.isInteger(n) || n < 0 || n > 10_000_000) return res.status(400).json({ error: "VALIDATION", message: "Valores de comuna no válidos." });
      tiers[k] = n;
    }
    await savePlanPrices(prices, tiers);
    console.log("[ads] precios de publicidad actualizados", { by: userOf(req)?.email, prices, tiers });
    return res.json(await getPlans());
  }),
);

export { DIRECT_SLOTS, occupyingWhere };
