import { unlink } from "node:fs/promises";
import { Router } from "express";
import multer from "multer";
import rateLimit from "express-rate-limit";
import { prisma } from "../db";
import { requireAdmin } from "../auth/middleware";
import { requireFresh2FA } from "../auth/twoFactor";
import { asyncHandler } from "../lib/asyncHandler";
import { isUUID } from "../lib/validators";
import { config } from "../config";
import { LocalStorageProvider } from "../storage/localStorageProvider";
import { optimizeUploadedImage } from "../lib/imageOptimizer";
import { safeUploadFilename } from "../lib/uploadFilename";
import { ACCOUNT_HOLD_ERROR, isAccountHeld } from "../risk/accountRisk";
import { PlacesError, photoUri, placesConfigured, searchPlaces, type GooglePhoto } from "./places";
import { COMUNA_RE, cardView, detailView, googleFields, syncCafe, uniqueSlug, uzeedRatings } from "./service";

/* ═══════════════ Público ═══════════════ */

export const cafesRouter = Router();

/** Todos los cafés publicados (la web filtra por comuna en el servidor). */
cafesRouter.get("/cafes/directory", asyncHandler(async (_req, res) => {
  const cafes = await prisma.cafe.findMany({
    where: { isPublished: true },
    orderBy: [{ googleRatingCount: { sort: "desc", nulls: "last" } }, { name: "asc" }],
    take: 1000,
  });
  const ratings = await uzeedRatings(cafes.map((c) => c.id));
  res.setHeader("Cache-Control", "public, max-age=120, s-maxage=300");
  return res.json({ cafes: cafes.map((c) => cardView(c, ratings.get(c.id) || { avg: null, count: 0 })) });
}));

/** Foto de Google: redirige a la URL vigente (no se copia la imagen). */
cafesRouter.get("/cafes/photo/:id/:index", asyncHandler(async (req, res) => {
  const { id } = req.params;
  const index = Number(req.params.index);
  if (!isUUID(id) || !Number.isInteger(index) || index < 0 || index > 20) return res.status(404).end();
  const w = Math.min(1600, Math.max(200, Number(req.query.w) || 800));
  const cafe = await prisma.cafe.findUnique({ where: { id }, select: { googlePhotos: true, isPublished: true } });
  const photo = ((cafe?.googlePhotos as unknown as GooglePhoto[] | null) || [])[index];
  if (!photo) return res.status(404).end();
  try {
    const uri = await photoUri(photo.name, w);
    res.setHeader("Cache-Control", "public, max-age=3600, s-maxage=21600");
    return res.redirect(302, uri);
  } catch (err: any) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(err instanceof PlacesError && err.status === 400 ? 404 : 502).end();
  }
}));

/** Ficha pública (igual para todos: se puede cachear). */
cafesRouter.get("/cafes/:slug", asyncHandler(async (req, res) => {
  const slug = String(req.params.slug || "");
  if (!/^[a-z0-9-]{1,90}$/.test(slug)) return res.status(404).json({ error: "NOT_FOUND" });
  const cafe = await prisma.cafe.findUnique({ where: { slug } });
  if (!cafe || !cafe.isPublished) return res.status(404).json({ error: "NOT_FOUND" });
  const [reviews, agg] = await Promise.all([
    prisma.cafeReview.findMany({
      where: { cafeId: cafe.id },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: { id: true, stars: true, comment: true, createdAt: true, user: { select: { displayName: true, username: true } } },
    }),
    prisma.cafeReview.aggregate({ where: { cafeId: cafe.id }, _avg: { stars: true }, _count: { _all: true } }),
  ]);
  res.setHeader("Cache-Control", "public, max-age=60, s-maxage=300");
  return res.json({
    cafe: detailView(cafe),
    rating: agg._avg.stars ? Math.round(agg._avg.stars * 10) / 10 : null,
    ratingCount: agg._count._all,
    reviews: reviews.map((r) => ({
      id: r.id,
      stars: r.stars,
      comment: r.comment,
      createdAt: r.createdAt,
      author: r.user.displayName || r.user.username || "Usuario",
    })),
  });
}));

/** La opinión propia (privada, nunca en caché). */
cafesRouter.get("/cafes/:slug/mine", asyncHandler(async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  const me = req.session?.userId;
  if (!me) return res.json({ mine: null });
  const cafe = await prisma.cafe.findUnique({ where: { slug: String(req.params.slug || "") }, select: { id: true } });
  if (!cafe) return res.status(404).json({ error: "NOT_FOUND" });
  const mine = await prisma.cafeReview.findUnique({ where: { cafeId_userId: { cafeId: cafe.id, userId: me } }, select: { stars: true, comment: true } });
  return res.json({ mine });
}));

const reviewLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 20,
  message: { error: "TOO_MANY_REQUESTS", message: "Espera un rato antes de opinar de nuevo." },
  standardHeaders: true,
  legacyHeaders: false,
});

/** Opinión de un usuario (una por café; si ya opinó, la reemplaza). */
cafesRouter.post("/cafes/:slug/review", reviewLimiter, asyncHandler(async (req, res) => {
  const me = req.session?.userId;
  if (!me) return res.status(401).json({ error: "UNAUTHENTICATED", message: "Inicia sesión para opinar." });
  if (await isAccountHeld(me)) return res.status(403).json(ACCOUNT_HOLD_ERROR);
  const cafe = await prisma.cafe.findUnique({ where: { slug: String(req.params.slug || "") }, select: { id: true, isPublished: true } });
  if (!cafe || !cafe.isPublished) return res.status(404).json({ error: "NOT_FOUND" });
  const stars = Number(req.body?.stars);
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) return res.status(400).json({ error: "INVALID_STARS", message: "Elige de 1 a 5 estrellas." });
  const comment = String(req.body?.comment || "").replace(/\s+/g, " ").trim().slice(0, 600) || null;
  const review = await prisma.cafeReview.upsert({
    where: { cafeId_userId: { cafeId: cafe.id, userId: me } },
    create: { cafeId: cafe.id, userId: me, stars, comment },
    update: { stars, comment, createdAt: new Date() },
    select: { stars: true, comment: true },
  });
  res.setHeader("Cache-Control", "private, no-store");
  return res.json({ ok: true, mine: review });
}));

/* ═══════════════ Admin ═══════════════ */

export const cafesAdminRouter = Router();
cafesAdminRouter.use("/cafes", requireAdmin);

const storageProvider = new LocalStorageProvider({
  baseDir: config.storageDir,
  publicPathPrefix: `${config.apiUrl.replace(/\/$/, "")}/uploads`,
});
const photoUpload = multer({
  storage: multer.diskStorage({
    destination: async (_req, _file, cb) => {
      await storageProvider.ensureBaseDir();
      cb(null, config.storageDir);
    },
    filename: (_req, file, cb) => cb(null, safeUploadFilename(file, "cafe-")),
  }),
  limits: { fileSize: 15 * 1024 * 1024, files: 10 },
  fileFilter: (_req, file, cb) => cb(null, (file.mimetype || "").toLowerCase().startsWith("image/")),
});

function placesFail(res: any, err: any) {
  if (err instanceof PlacesError) return res.status(err.status).json({ error: err.code, message: err.message });
  throw err;
}

cafesAdminRouter.get("/cafes", asyncHandler(async (_req, res) => {
  const cafes = await prisma.cafe.findMany({ orderBy: { createdAt: "desc" }, take: 2000 });
  const ratings = await uzeedRatings(cafes.map((c) => c.id));
  return res.json({
    placesConfigured: placesConfigured(),
    cafes: cafes.map((c) => ({
      ...detailView(c),
      isPublished: c.isPublished,
      ownPhotos: c.photos,
      rating: ratings.get(c.id)?.avg ?? null,
      ratingCount: ratings.get(c.id)?.count ?? 0,
    })),
  });
}));

cafesAdminRouter.get("/cafes/google-search", asyncHandler(async (req, res) => {
  const q = String(req.query.q || "").trim().slice(0, 120);
  if (q.length < 3) return res.status(400).json({ error: "QUERY_TOO_SHORT", message: "Escribe al menos 3 letras." });
  try {
    const results = await searchPlaces(q);
    const imported = await prisma.cafe.findMany({
      where: { googlePlaceId: { in: results.map((r) => r.placeId) } },
      select: { googlePlaceId: true, id: true, slug: true },
    });
    const byPlace = new Map(imported.map((i) => [i.googlePlaceId, i]));
    return res.json({ results: results.map((r) => ({ ...r, imported: byPlace.get(r.placeId) || null })) });
  } catch (err) {
    return placesFail(res, err);
  }
}));

/** Vista previa de un lugar (para sugerir la comuna antes de importar). */
cafesAdminRouter.get("/cafes/google-place/:placeId", asyncHandler(async (req, res) => {
  try {
    const { details } = await googleFields(String(req.params.placeId));
    return res.json({ place: details });
  } catch (err) {
    return placesFail(res, err);
  }
}));

cafesAdminRouter.post("/cafes/import", asyncHandler(async (req, res) => {
  const placeId = String(req.body?.placeId || "");
  const comuna = String(req.body?.comuna || "");
  if (!COMUNA_RE.test(comuna)) return res.status(400).json({ error: "INVALID_COMUNA", message: "Elige la comuna." });
  const exists = await prisma.cafe.findUnique({ where: { googlePlaceId: placeId }, select: { id: true, slug: true } });
  if (exists) return res.status(409).json({ error: "ALREADY_IMPORTED", message: "Ese local ya está importado.", cafe: exists });
  try {
    const { details, data } = await googleFields(placeId);
    const cafe = await prisma.cafe.create({
      data: {
        ...data,
        slug: await uniqueSlug(details.name, comuna),
        name: details.name.slice(0, 120),
        comuna,
        address: details.address.replace(/, Chile$/, ""),
        phone: details.phone,
        websiteUrl: details.websiteUri,
        latitude: details.latitude,
        longitude: details.longitude,
        isPublished: req.body?.publish !== false,
      },
    });
    return res.json({ cafe: detailView(cafe) });
  } catch (err) {
    return placesFail(res, err);
  }
}));

/** Alta manual (sin Google). */
cafesAdminRouter.post("/cafes", asyncHandler(async (req, res) => {
  const name = String(req.body?.name || "").trim().slice(0, 120);
  const comuna = String(req.body?.comuna || "");
  const address = String(req.body?.address || "").trim().slice(0, 200);
  if (!name || !address) return res.status(400).json({ error: "VALIDATION", message: "Nombre y dirección son obligatorios." });
  if (!COMUNA_RE.test(comuna)) return res.status(400).json({ error: "INVALID_COMUNA", message: "Elige la comuna." });
  const lat = req.body?.latitude != null && req.body.latitude !== "" ? Number(req.body.latitude) : null;
  const lng = req.body?.longitude != null && req.body.longitude !== "" ? Number(req.body.longitude) : null;
  const cafe = await prisma.cafe.create({
    data: {
      slug: await uniqueSlug(name, comuna),
      name,
      comuna,
      address,
      latitude: Number.isFinite(lat) ? lat : null,
      longitude: Number.isFinite(lng) ? lng : null,
      isPublished: false,
    },
  });
  return res.json({ cafe: detailView(cafe) });
}));

cafesAdminRouter.put("/cafes/:id", asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!isUUID(id)) return res.status(400).json({ error: "INVALID_ID" });
  const cafe = await prisma.cafe.findUnique({ where: { id } });
  if (!cafe) return res.status(404).json({ error: "NOT_FOUND" });
  const b = req.body ?? {};
  const data: Record<string, unknown> = {};
  const str = (v: unknown, max: number) => (v == null ? null : String(v).trim().slice(0, max) || null);
  if (b.name !== undefined) data.name = str(b.name, 120) || cafe.name;
  if (b.address !== undefined) data.address = str(b.address, 200) || cafe.address;
  if (b.phone !== undefined) data.phone = str(b.phone, 40);
  if (b.description !== undefined) data.description = str(b.description, 3000);
  if (b.websiteUrl !== undefined) {
    const w = str(b.websiteUrl, 300);
    if (w && !/^https?:\/\//i.test(w)) return res.status(400).json({ error: "INVALID_URL", message: "El sitio debe empezar con https://" });
    data.websiteUrl = w;
  }
  if (b.isPublished !== undefined) data.isPublished = Boolean(b.isPublished);
  if (b.comuna !== undefined) {
    if (!COMUNA_RE.test(String(b.comuna))) return res.status(400).json({ error: "INVALID_COMUNA" });
    data.comuna = String(b.comuna);
  }
  if (b.slug !== undefined) {
    const s = String(b.slug).trim();
    if (!/^[a-z0-9-]{3,90}$/.test(s)) return res.status(400).json({ error: "INVALID_SLUG", message: "Sólo minúsculas, números y guiones." });
    const taken = await prisma.cafe.findUnique({ where: { slug: s }, select: { id: true } });
    if (taken && taken.id !== id) return res.status(409).json({ error: "SLUG_TAKEN", message: "Esa dirección ya la usa otro café." });
    data.slug = s;
  }
  for (const k of ["latitude", "longitude"] as const) {
    if (b[k] !== undefined) {
      const n = b[k] === null || b[k] === "" ? null : Number(b[k]);
      data[k] = n != null && Number.isFinite(n) ? n : null;
    }
  }
  const updated = await prisma.cafe.update({ where: { id }, data });
  return res.json({ cafe: { ...detailView(updated), isPublished: updated.isPublished, ownPhotos: updated.photos } });
}));

cafesAdminRouter.post("/cafes/:id/sync", asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!isUUID(id)) return res.status(400).json({ error: "INVALID_ID" });
  try {
    const updated = await syncCafe(id);
    if (!updated) return res.status(400).json({ error: "NO_GOOGLE", message: "Este café no está enlazado a Google." });
    return res.json({ cafe: { ...detailView(updated), isPublished: updated.isPublished, ownPhotos: updated.photos } });
  } catch (err) {
    return placesFail(res, err);
  }
}));

cafesAdminRouter.post("/cafes/:id/photos", photoUpload.array("files", 10), asyncHandler(async (req, res) => {
  const { id } = req.params;
  const files = (req.files as Express.Multer.File[]) || [];
  const cafe = isUUID(id) ? await prisma.cafe.findUnique({ where: { id }, select: { photos: true } }) : null;
  if (!cafe) {
    await Promise.all(files.map((f) => unlink(f.path).catch(() => {})));
    return res.status(404).json({ error: "NOT_FOUND" });
  }
  if (!files.length) return res.status(400).json({ error: "NO_FILE" });
  const urls: string[] = [];
  for (const f of files) urls.push(storageProvider.publicUrl(await optimizeUploadedImage(f, "gallery")));
  const updated = await prisma.cafe.update({ where: { id }, data: { photos: [...cafe.photos, ...urls] } });
  return res.json({ photos: updated.photos });
}));

cafesAdminRouter.delete("/cafes/:id/photos", asyncHandler(async (req, res) => {
  const { id } = req.params;
  const url = String(req.body?.url || "");
  const cafe = isUUID(id) ? await prisma.cafe.findUnique({ where: { id }, select: { photos: true } }) : null;
  if (!cafe) return res.status(404).json({ error: "NOT_FOUND" });
  const updated = await prisma.cafe.update({ where: { id }, data: { photos: cafe.photos.filter((u) => u !== url) } });
  return res.json({ photos: updated.photos });
}));

cafesAdminRouter.delete("/cafes/:id", requireFresh2FA, asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!isUUID(id)) return res.status(400).json({ error: "INVALID_ID" });
  await prisma.cafe.delete({ where: { id } }).catch(() => null);
  return res.json({ ok: true });
}));
