import { Router, type Request } from "express";
import multer from "multer";
import path from "node:path";
import fsp from "node:fs/promises";
import crypto from "node:crypto";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import type { Prisma } from "@prisma/client";

import { prisma } from "../db";
import { config } from "../config";
import { requireAdmin } from "../auth/middleware";
import { asyncHandler } from "../lib/asyncHandler";
import { looksLikePlainVideo, safeUploadFilename } from "../lib/uploadFilename";
import { TUBE_CATEGORIES, findCategory } from "./categories";
import { featuredAlbums, getAlbum, getPhoto, listAlbums } from "./albums";
import { upstreamPauseStatus } from "./upstreamGuard";
import { getExternalById, isAllowedTitle, isExternalId, isSpanishTitle, searchExternal, type TubeItem, type TubeSort } from "./providers";
import {
  TUBE_VIDEO_FOLDER,
  absUploadPath,
  enqueueTubeProcessing,
  publicUploadUrl,
  relPathFromUrl,
  resumeTubeProcessing,
  saveThumbnailBuffer,
} from "./processing";

export const tubeRouter = Router();

setTimeout(() => void resumeTubeProcessing(), 15_000);

const PAGE_SIZE = 36;
/** Cuántos videos de UZEED se intercalan por página del listado mixto. */
const LOCAL_PER_PAGE = 9;
const MAX_UPLOAD_MB = Math.max(50, Number(process.env.TUBE_MAX_UPLOAD_MB || 1024));
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ANON_COOKIE = "uzeed_anon_id";
const VIEW_DEDUP_HOURS = 6;

// ── Helpers ─────────────────────────────────────────────────────────────────

function parseSort(v: unknown): TubeSort {
  return v === "populares" || v === "mejor-valorados" ? v : "recientes";
}

function parsePage(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(1, Math.min(200, Math.floor(n))) : 1;
}

function cleanQuery(v: unknown): string {
  return typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, 80) : "";
}

const uploaderSelect = {
  username: true,
  displayName: true,
  avatarUrl: true,
  isVerified: true,
} satisfies Prisma.UserSelect;

const localSelect = {
  id: true,
  title: true,
  description: true,
  tags: true,
  category: true,
  videoUrl: true,
  thumbnailUrl: true,
  durationSec: true,
  width: true,
  height: true,
  viewCount: true,
  likeCount: true,
  dislikeCount: true,
  createdAt: true,
  updatedAt: true,
  owner: { select: uploaderSelect },
} satisfies Prisma.TubeVideoSelect;

type LocalRow = Prisma.TubeVideoGetPayload<{ select: typeof localSelect }>;

function ratingOf(likes: number, dislikes: number): number | null {
  const total = likes + dislikes;
  return total ? Math.round((likes / total) * 100) : null;
}

function localToItem(v: LocalRow): TubeItem {
  return {
    id: v.id,
    source: "uzeed",
    provider: "uzeed",
    title: v.title,
    thumbnailUrl: v.thumbnailUrl,
    previewThumbs: [],
    durationSec: v.durationSec,
    views: v.viewCount,
    rating: ratingOf(v.likeCount, v.dislikeCount),
    publishedAt: v.createdAt.toISOString(),
    tags: v.tags,
    uploader: v.owner
      ? {
          username: v.owner.username,
          displayName: v.owner.displayName,
          avatarUrl: v.owner.avatarUrl,
          isVerified: v.owner.isVerified,
        }
      : null,
  };
}

function localWhere(q: string, categorySlug: string | null): Prisma.TubeVideoWhereInput {
  const where: Prisma.TubeVideoWhereInput = { status: "PUBLISHED" };
  if (categorySlug) where.category = categorySlug;
  if (q) {
    const words = q.toLowerCase().split(" ").filter(Boolean).slice(0, 5);
    where.AND = words.map((w) => ({
      OR: [
        { title: { contains: w, mode: "insensitive" } },
        { tags: { has: w } },
        { owner: { username: { contains: w, mode: "insensitive" } } },
      ],
    }));
  }
  return where;
}

function localOrder(sort: TubeSort): Prisma.TubeVideoOrderByWithRelationInput[] {
  if (sort === "populares") return [{ viewCount: "desc" }, { createdAt: "desc" }];
  if (sort === "mejor-valorados") return [{ likeCount: "desc" }, { viewCount: "desc" }];
  return [{ createdAt: "desc" }];
}

/** Intercala los videos de UZEED cada ~4 posiciones para que se vean "uno más". */
function interleave(local: TubeItem[], external: TubeItem[]): TubeItem[] {
  if (!local.length) return external;
  if (!external.length) return local;
  const out: TubeItem[] = [];
  const step = Math.max(2, Math.floor((local.length + external.length) / local.length));
  let li = 0;
  let ei = 0;
  for (let pos = 0; li < local.length || ei < external.length; pos++) {
    if (li < local.length && (pos % step === 0 || ei >= external.length)) out.push(local[li++]);
    else if (ei < external.length) out.push(external[ei++]);
  }
  return out;
}

function visitorKey(req: Request): string | null {
  const user = (req as any).user;
  if (user?.id) return `u:${user.id}`;
  const anon = (req as any).cookies?.[ANON_COOKIE];
  if (typeof anon === "string" && anon.length >= 8) return `a:${anon.slice(0, 64)}`;
  const body = typeof req.body?.visitorId === "string" ? req.body.visitorId.slice(0, 64) : "";
  if (body.length >= 8) return `v:${body}`;
  // Último recurso: hash de IP + UA (no se guarda la IP en claro).
  const raw = `${req.ip}|${req.headers["user-agent"] || ""}`;
  return `h:${crypto.createHash("sha256").update(raw).digest("hex").slice(0, 32)}`;
}

const viewLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "RATE_LIMIT" },
});

const uploadLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 15,
  keyGenerator: (req) => (req as any).user?.id || req.ip,
  message: { error: "RATE_LIMIT", message: "Subiste muchos videos seguidos. Intenta en una hora." },
});

// ── Público: categorías, listado, detalle ───────────────────────────────────

tubeRouter.get("/tube/categories", (_req, res) => {
  res.setHeader("Cache-Control", "public, max-age=3600");
  res.json({ categories: TUBE_CATEGORIES.map(({ slug, name }) => ({ slug, name })) });
});

/**
 * Listado mixto. Query: q, category (slug), sort (recientes|populares|
 * mejor-valorados), page, source (all|uzeed).
 */
tubeRouter.get(
  "/tube/videos",
  asyncHandler(async (req, res) => {
    const q = cleanQuery(req.query.q);
    const category = findCategory(req.query.category);
    const sort = parseSort(req.query.sort);
    const page = parsePage(req.query.page);
    const onlyLocal = req.query.source === "uzeed";

    const localTake = onlyLocal ? PAGE_SIZE : LOCAL_PER_PAGE;
    const where = localWhere(q, category?.slug || null);

    const [localRows, localTotal, external] = await Promise.all([
      prisma.tubeVideo
        .findMany({ where, orderBy: localOrder(sort), skip: (page - 1) * localTake, take: localTake, select: localSelect })
        .catch(() => [] as LocalRow[]),
      prisma.tubeVideo.count({ where }).catch(() => 0),
      onlyLocal
        ? Promise.resolve([] as TubeItem[])
        : searchExternal({ q, category, sort, page, perPage: PAGE_SIZE - LOCAL_PER_PAGE }),
    ]);

    const local = localRows.map(localToItem);
    const videos = interleave(local, external);
    const hasMore = onlyLocal ? page * localTake < localTotal : external.length > 0 || page * localTake < localTotal;

    res.setHeader("Cache-Control", "public, max-age=120, stale-while-revalidate=600");
    res.json({
      videos,
      page,
      hasMore,
      uzeedTotal: localTotal,
      category: category ? { slug: category.slug, name: category.name } : null,
    });
  }),
);

/** Detalle + relacionados. */
tubeRouter.get(
  "/tube/videos/:id",
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const userId: string | undefined = (req as any).user?.id;

    if (UUID_RE.test(id)) {
      const row = await prisma.tubeVideo.findUnique({ where: { id }, select: { ...localSelect, status: true, ownerId: true } });
      const isOwner = row && userId === row.ownerId;
      if (!row || (row.status !== "PUBLISHED" && !isOwner)) return res.status(404).json({ error: "NOT_FOUND" });

      const [myReaction, relatedRows, moreFromOwner] = await Promise.all([
        userId
          ? prisma.tubeReaction.findUnique({ where: { videoId_userId: { videoId: id, userId } }, select: { value: true } })
          : null,
        prisma.tubeVideo.findMany({
          where: {
            status: "PUBLISHED",
            id: { not: id },
            OR: [{ category: row.category || undefined }, { tags: { hasSome: row.tags.slice(0, 5) } }],
          },
          orderBy: { viewCount: "desc" },
          take: 8,
          select: localSelect,
        }),
        prisma.tubeVideo.count({ where: { ownerId: row.ownerId, status: "PUBLISHED" } }),
      ]);
      const category = findCategory(row.category);
      const external = await searchExternal({
        bias: [row.tags[0], category?.bias || "español"].filter(Boolean).join(" "),
        category,
        sort: "populares",
        page: 1,
        perPage: 16,
      });

      return res.json({
        video: {
          ...localToItem(row),
          status: row.status,
          description: row.description,
          videoUrl: row.videoUrl,
          embedUrl: null,
          width: row.width,
          height: row.height,
          likeCount: row.likeCount,
          dislikeCount: row.dislikeCount,
          category: category ? { slug: category.slug, name: category.name } : null,
          updatedAt: row.updatedAt.toISOString(),
          myReaction: myReaction?.value ?? 0,
          isOwner: Boolean(isOwner),
          uploaderVideoCount: moreFromOwner,
        },
        related: interleave(relatedRows.map(localToItem), external).slice(0, 20),
      });
    }

    if (!isExternalId(id)) return res.status(404).json({ error: "NOT_FOUND" });
    const video = await getExternalById(id);
    if (!video || !isAllowedTitle(video.title, [...video.tags, ...video.categories])) return res.status(404).json({ error: "NOT_FOUND" });

    const [localRelated, externalRelated] = await Promise.all([
      prisma.tubeVideo
        .findMany({ where: { status: "PUBLISHED" }, orderBy: { viewCount: "desc" }, take: 4, select: localSelect })
        .catch(() => [] as LocalRow[]),
      searchExternal({
        // Relacionados por la primera etiqueta, sesgados a títulos en castellano.
        bias: [isSpanishTitle(video.title) ? video.tags[0] : "", "español"].filter(Boolean).join(" "),
        category: null,
        sort: "populares",
        page: 1,
        perPage: 18,
      }),
    ]);

    res.setHeader("Cache-Control", "public, max-age=600");
    return res.json({
      video: {
        ...video,
        description: null,
        videoUrl: null,
        likeCount: null,
        dislikeCount: null,
        category: null,
        myReaction: 0,
        isOwner: false,
      },
      related: interleave(localRelated.map(localToItem), externalRelated.filter((v) => v.id !== id)).slice(0, 20),
    });
  }),
);

/** Cuenta una reproducción (sólo videos de UZEED; deduplicada por visitante). */
tubeRouter.post(
  "/tube/videos/:id/view",
  viewLimiter,
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!UUID_RE.test(id)) return res.json({ counted: false });
    const video = await prisma.tubeVideo.findUnique({ where: { id }, select: { id: true, status: true, ownerId: true } });
    if (!video || video.status !== "PUBLISHED") return res.json({ counted: false });

    const viewer = (req as any).user?.id as string | undefined;
    if (viewer && viewer === video.ownerId) return res.json({ counted: false });

    const key = visitorKey(req);
    const since = new Date(Date.now() - VIEW_DEDUP_HOURS * 3600 * 1000);
    const recent = await prisma.tubeView.findFirst({ where: { videoId: id, visitorId: key, createdAt: { gt: since } }, select: { id: true } });
    if (recent) return res.json({ counted: false });

    const country = typeof req.headers["cf-ipcountry"] === "string" ? req.headers["cf-ipcountry"].slice(0, 2) : null;
    await prisma.$transaction([
      prisma.tubeView.create({ data: { videoId: id, viewerId: viewer || null, visitorId: key, country } }),
      prisma.tubeVideo.update({ where: { id }, data: { viewCount: { increment: 1 } } }),
    ]);
    return res.json({ counted: true });
  }),
);

/** Me gusta / no me gusta. value: 1 | -1 | 0 (quitar). */
tubeRouter.post(
  "/tube/videos/:id/react",
  asyncHandler(async (req, res) => {
    const userId = (req as any).user?.id as string | undefined;
    if (!userId) return res.status(401).json({ error: "UNAUTHENTICATED" });
    const id = String(req.params.id);
    if (!UUID_RE.test(id)) return res.status(400).json({ error: "EXTERNAL_VIDEO" });
    const value = Number(req.body?.value);
    if (![1, -1, 0].includes(value)) return res.status(400).json({ error: "INVALID_VALUE" });

    const result = await prisma.$transaction(async (tx) => {
      const video = await tx.tubeVideo.findUnique({ where: { id }, select: { status: true } });
      if (!video || video.status !== "PUBLISHED") return null;
      const prev = await tx.tubeReaction.findUnique({ where: { videoId_userId: { videoId: id, userId } } });
      const prevValue = prev?.value ?? 0;
      if (prevValue === value) return { value };
      if (value === 0) await tx.tubeReaction.delete({ where: { id: prev!.id } });
      else await tx.tubeReaction.upsert({
        where: { videoId_userId: { videoId: id, userId } },
        create: { videoId: id, userId, value },
        update: { value },
      });
      const likeDelta = (value === 1 ? 1 : 0) - (prevValue === 1 ? 1 : 0);
      const dislikeDelta = (value === -1 ? 1 : 0) - (prevValue === -1 ? 1 : 0);
      const updated = await tx.tubeVideo.update({
        where: { id },
        data: { likeCount: { increment: likeDelta }, dislikeCount: { increment: dislikeDelta } },
        select: { likeCount: true, dislikeCount: true },
      });
      return { value, ...updated };
    });
    if (!result) return res.status(404).json({ error: "NOT_FOUND" });
    return res.json(result);
  }),
);

/** Canal público de un usuario: sus videos subidos. */
tubeRouter.get(
  "/tube/channel/:username",
  asyncHandler(async (req, res) => {
    const username = String(req.params.username).slice(0, 60);
    const owner = await prisma.user.findFirst({
      where: { username: { equals: username, mode: "insensitive" } },
      select: { id: true, ...uploaderSelect, bio: true, coverUrl: true },
    });
    if (!owner) return res.status(404).json({ error: "NOT_FOUND" });
    const page = parsePage(req.query.page);
    const sort = parseSort(req.query.sort);
    const where: Prisma.TubeVideoWhereInput = { ownerId: owner.id, status: "PUBLISHED" };
    const [rows, total, agg] = await Promise.all([
      prisma.tubeVideo.findMany({ where, orderBy: localOrder(sort), skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE, select: localSelect }),
      prisma.tubeVideo.count({ where }),
      prisma.tubeVideo.aggregate({ where, _sum: { viewCount: true } }),
    ]);
    if (!total) return res.status(404).json({ error: "NO_VIDEOS" });
    res.json({
      channel: {
        username: owner.username,
        displayName: owner.displayName,
        avatarUrl: owner.avatarUrl,
        coverUrl: owner.coverUrl,
        bio: owner.bio,
        isVerified: owner.isVerified,
        videoCount: total,
        totalViews: agg._sum.viewCount || 0,
      },
      videos: rows.map(localToItem),
      page,
      hasMore: page * PAGE_SIZE < total,
    });
  }),
);

/** Para el sitemap del sitio: sólo videos propios publicados. */
tubeRouter.get(
  "/tube/sitemap",
  asyncHandler(async (_req, res) => {
    const rows = await prisma.tubeVideo
      .findMany({
        where: { status: "PUBLISHED" },
        orderBy: { createdAt: "desc" },
        take: 5000,
        select: {
          id: true, title: true, description: true, updatedAt: true, createdAt: true, thumbnailUrl: true,
          videoUrl: true, durationSec: true, viewCount: true, tags: true, owner: { select: { username: true } },
        },
      })
      .catch(() => []);
    res.setHeader("Cache-Control", "public, max-age=900");
    res.json({
      videos: rows.map((r) => ({
        id: r.id,
        title: r.title,
        description: r.description,
        updatedAt: r.updatedAt.toISOString(),
        publishedAt: r.createdAt.toISOString(),
        thumbnailUrl: r.thumbnailUrl,
        videoUrl: r.videoUrl,
        durationSec: r.durationSec,
        views: r.viewCount,
        tags: r.tags,
      })),
      channels: Array.from(new Set(rows.map((r) => r.owner.username))),
    });
  }),
);

// ── Álbumes de fotos (Pornhub) ──────────────────────────────────────────────
// Bloque independiente: la web los puede mostrar en cualquier sección.

tubeRouter.get(
  "/tube/albums",
  asyncHandler(async (req, res) => {
    const page = parsePage(req.query.page);
    const albums = await listAlbums({
      q: cleanQuery(req.query.q),
      category: findCategory(req.query.category),
      sort: parseSort(req.query.sort),
      page,
    });
    res.setHeader("Cache-Control", "public, max-age=600, stale-while-revalidate=1200");
    res.json({ albums, page, hasMore: albums.length >= 30 });
  }),
);

/** Álbumes destacados con portada en alta (promoción de Hot). set=home|listing */
tubeRouter.get(
  "/tube/albums/featured",
  asyncHandler(async (req, res) => {
    const set = req.query.set === "listing" ? "listing" : "home";
    const albums = await featuredAlbums(set, findCategory);
    res.setHeader("Cache-Control", "public, max-age=900, stale-while-revalidate=1800");
    res.json({ albums });
  }),
);

tubeRouter.get(
  "/tube/albums/:id",
  asyncHandler(async (req, res) => {
    const album = await getAlbum(String(req.params.id));
    if (!album) return res.status(404).json({ error: "NOT_FOUND" });
    const related = (await listAlbums({ q: album.tags[0] || "", sort: "populares", page: 1 }))
      .filter((a) => a.id !== album.id)
      .slice(0, 12);
    res.setHeader("Cache-Control", "public, max-age=1800");
    res.json({ album, related });
  }),
);

/** Foto en tamaño completo: se pide cuando alguien la abre en la galería. */
tubeRouter.get(
  "/tube/photos/:id",
  asyncHandler(async (req, res) => {
    const photo = await getPhoto(String(req.params.id));
    if (!photo) return res.status(404).json({ error: "NOT_FOUND" });
    res.setHeader("Cache-Control", "public, max-age=21600");
    res.json({ photo });
  }),
);

// ── Subida ──────────────────────────────────────────────────────────────────

const uploadDir = () => path.join(path.resolve(config.storageDir), TUBE_VIDEO_FOLDER);

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      fsp.mkdir(uploadDir(), { recursive: true }).then(() => cb(null, uploadDir()), (err) => cb(err, ""));
    },
    filename: (_req, file, cb) => cb(null, safeUploadFilename(file, "tube-")),
  }),
  limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024, files: 2 },
  fileFilter: (_req, file, cb) => {
    const mime = (file.mimetype || "").toLowerCase();
    if (file.fieldname === "file" && (mime.startsWith("video/") || mime === "application/octet-stream")) return cb(null, true);
    if (file.fieldname === "poster" && mime.startsWith("image/")) return cb(null, true);
    return cb(new Error("INVALID_FILE_TYPE"));
  },
});

function uploadFields(req: any, res: any, next: any) {
  upload.fields([{ name: "file", maxCount: 1 }, { name: "poster", maxCount: 1 }])(req, res, (err: any) => {
    if (!err) return next();
    if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE") {
      return res.status(413).json({ error: "FILE_TOO_LARGE", message: `El video pesa más de ${MAX_UPLOAD_MB} MB.` });
    }
    if (err?.message === "INVALID_FILE_TYPE") {
      return res.status(400).json({ error: "INVALID_FILE_TYPE", message: "Sube un video MP4, MOV o WebM." });
    }
    return res.status(400).json({ error: "UPLOAD_FAILED", message: "No se pudo leer el archivo. Intenta de nuevo." });
  });
}

const ALLOWED_VIDEO_MIMES = new Set(["video/mp4", "video/quicktime", "video/webm", "video/x-matroska", "video/x-m4v"]);

const metaSchema = z.object({
  title: z.string().trim().min(4, "El título debe tener al menos 4 caracteres.").max(120),
  description: z.string().trim().max(3000).optional().default(""),
  tags: z.string().optional().default(""),
  category: z.string().optional().default(""),
  acceptTerms: z.enum(["true", "1", "on"], { errorMap: () => ({ message: "Debes confirmar que tienes los derechos y que todas las personas son mayores de 18 años." }) }),
});

async function readHead(filePath: string): Promise<Buffer> {
  const fh = await fsp.open(filePath, "r");
  try {
    const buf = Buffer.alloc(512);
    const { bytesRead } = await fh.read(buf, 0, 512, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    await fh.close();
  }
}

function parseTags(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[,#]/)
        .map((t) => t.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 30))
        .filter((t) => t.length >= 2),
    ),
  ).slice(0, 15);
}

tubeRouter.post(
  "/tube/upload",
  uploadLimiter,
  uploadFields,
  asyncHandler(async (req, res) => {
    const userId = (req as any).user?.id as string;
    const files = (req.files || {}) as Record<string, Express.Multer.File[]>;
    const file = files.file?.[0];
    const poster = files.poster?.[0];
    const cleanup = async () => {
      for (const f of [file, poster]) if (f) await fsp.rm(f.path, { force: true }).catch(() => undefined);
    };

    if (!file) return res.status(400).json({ error: "NO_FILE", message: "Selecciona un video." });

    const parsed = metaSchema.safeParse(req.body);
    if (!parsed.success) {
      await cleanup();
      return res.status(400).json({ error: "VALIDATION", message: parsed.error.issues[0]?.message, details: parsed.error.flatten() });
    }

    const { fileTypeFromFile } = await import("file-type");
    const detected = await fileTypeFromFile(file.path);
    const head = await readHead(file.path);
    if (!detected || !ALLOWED_VIDEO_MIMES.has(detected.mime) || !looksLikePlainVideo(head)) {
      await cleanup();
      return res.status(400).json({ error: "INVALID_FILE_TYPE", message: "El archivo no es un video válido (MP4, MOV o WebM)." });
    }

    let thumbnailUrl: string | null = null;
    if (poster) {
      thumbnailUrl = await saveThumbnailBuffer(await fsp.readFile(poster.path));
      await fsp.rm(poster.path, { force: true }).catch(() => undefined);
    }

    const category = findCategory(parsed.data.category);
    const rel = `${TUBE_VIDEO_FOLDER}/${path.basename(file.path)}`;
    const video = await prisma.tubeVideo.create({
      data: {
        ownerId: userId,
        title: parsed.data.title,
        description: parsed.data.description || null,
        tags: parseTags(parsed.data.tags),
        category: category?.slug || null,
        videoUrl: publicUploadUrl(rel),
        thumbnailUrl,
        sizeBytes: BigInt(file.size),
        status: "PROCESSING",
      },
      select: { id: true, status: true },
    });
    enqueueTubeProcessing(video.id);
    return res.status(201).json({ video });
  }),
);

// ── Panel del creador ───────────────────────────────────────────────────────

tubeRouter.get(
  "/tube/me/videos",
  asyncHandler(async (req, res) => {
    const userId = (req as any).user.id as string;
    const rows = await prisma.tubeVideo.findMany({
      where: { ownerId: userId },
      orderBy: { createdAt: "desc" },
      take: 500,
      select: { ...localSelect, status: true, sizeBytes: true },
    });
    res.json({
      videos: rows.map((r) => ({
        ...localToItem(r),
        status: r.status,
        description: r.description,
        category: r.category,
        likeCount: r.likeCount,
        dislikeCount: r.dislikeCount,
        sizeBytes: Number(r.sizeBytes),
      })),
    });
  }),
);

const editSchema = z.object({
  title: z.string().trim().min(4).max(120).optional(),
  description: z.string().trim().max(3000).optional(),
  tags: z.union([z.string(), z.array(z.string())]).optional(),
  category: z.string().optional(),
  status: z.enum(["PUBLISHED", "HIDDEN"]).optional(),
});

tubeRouter.patch(
  "/tube/me/videos/:id",
  asyncHandler(async (req, res) => {
    const userId = (req as any).user.id as string;
    const id = String(req.params.id);
    if (!UUID_RE.test(id)) return res.status(404).json({ error: "NOT_FOUND" });
    const parsed = editSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "VALIDATION", details: parsed.error.flatten() });
    const video = await prisma.tubeVideo.findFirst({ where: { id, ownerId: userId }, select: { status: true } });
    if (!video) return res.status(404).json({ error: "NOT_FOUND" });
    // Un video rechazado o en proceso no se puede publicar a mano.
    if (parsed.data.status && !["PUBLISHED", "HIDDEN"].includes(video.status)) {
      return res.status(409).json({ error: "STATUS_LOCKED" });
    }
    const d = parsed.data;
    const updated = await prisma.tubeVideo.update({
      where: { id },
      data: {
        ...(d.title !== undefined ? { title: d.title } : {}),
        ...(d.description !== undefined ? { description: d.description || null } : {}),
        ...(d.tags !== undefined ? { tags: parseTags(Array.isArray(d.tags) ? d.tags.join(",") : d.tags) } : {}),
        ...(d.category !== undefined ? { category: findCategory(d.category)?.slug || null } : {}),
        ...(d.status ? { status: d.status } : {}),
      },
      select: { id: true, status: true, title: true },
    });
    res.json({ video: updated });
  }),
);

tubeRouter.delete(
  "/tube/me/videos/:id",
  asyncHandler(async (req, res) => {
    const userId = (req as any).user.id as string;
    const id = String(req.params.id);
    if (!UUID_RE.test(id)) return res.status(404).json({ error: "NOT_FOUND" });
    const video = await prisma.tubeVideo.findFirst({ where: { id, ownerId: userId }, select: { videoUrl: true, thumbnailUrl: true } });
    if (!video) return res.status(404).json({ error: "NOT_FOUND" });
    await prisma.tubeVideo.delete({ where: { id } });
    for (const url of [video.videoUrl, video.thumbnailUrl]) {
      const rel = url ? relPathFromUrl(url) : null;
      if (rel) await fsp.rm(absUploadPath(rel), { force: true }).catch(() => undefined);
    }
    res.json({ ok: true });
  }),
);

/**
 * Estadísticas del creador: totales, serie diaria de vistas, top de videos e
 * ingresos. Los ingresos salen del libro TubeEarning; la regla que lo llena
 * (CPM, propinas, publicidad) se define más adelante — mientras tanto
 * `earnings.configured` va en false y el panel lo muestra como pendiente.
 */
tubeRouter.get(
  "/tube/me/stats",
  asyncHandler(async (req, res) => {
    const userId = (req as any).user.id as string;
    const days = Math.max(7, Math.min(365, Number(req.query.days) || 30));
    const since = new Date(Date.now() - days * 86400 * 1000);
    const prevSince = new Date(since.getTime() - days * 86400 * 1000);

    const [agg, videoCount, viewsInPeriod, viewsPrev, series, top, earningsTotal, earningsPeriod, earningsRecent, uniqueViewers] =
      await Promise.all([
        prisma.tubeVideo.aggregate({ where: { ownerId: userId }, _sum: { viewCount: true, likeCount: true, dislikeCount: true } }),
        prisma.tubeVideo.count({ where: { ownerId: userId, status: "PUBLISHED" } }),
        prisma.tubeView.count({ where: { video: { ownerId: userId }, createdAt: { gte: since } } }),
        prisma.tubeView.count({ where: { video: { ownerId: userId }, createdAt: { gte: prevSince, lt: since } } }),
        prisma.$queryRaw<Array<{ day: Date; views: bigint }>>`
          SELECT date_trunc('day', v."createdAt" AT TIME ZONE 'America/Santiago') AS day, COUNT(*)::bigint AS views
          FROM "TubeView" v JOIN "TubeVideo" t ON t.id = v."videoId"
          WHERE t."ownerId" = ${userId}::uuid AND v."createdAt" >= ${since}
          GROUP BY 1 ORDER BY 1`,
        prisma.tubeVideo.findMany({
          where: { ownerId: userId },
          orderBy: { viewCount: "desc" },
          take: 10,
          select: { id: true, title: true, thumbnailUrl: true, viewCount: true, likeCount: true, dislikeCount: true, status: true, createdAt: true },
        }),
        prisma.tubeEarning.aggregate({ where: { ownerId: userId }, _sum: { amountClp: true } }),
        prisma.tubeEarning.aggregate({ where: { ownerId: userId, createdAt: { gte: since } }, _sum: { amountClp: true } }),
        prisma.tubeEarning.findMany({
          where: { ownerId: userId },
          orderBy: { createdAt: "desc" },
          take: 20,
          select: { id: true, amountClp: true, source: true, note: true, createdAt: true, video: { select: { id: true, title: true } } },
        }),
        prisma.$queryRaw<Array<{ n: bigint }>>`
          SELECT COUNT(DISTINCT v."visitorId")::bigint AS n
          FROM "TubeView" v JOIN "TubeVideo" t ON t.id = v."videoId"
          WHERE t."ownerId" = ${userId}::uuid AND v."createdAt" >= ${since}`,
      ]);

    const byDay = new Map(series.map((r) => [new Date(r.day).toISOString().slice(0, 10), Number(r.views)]));
    const dailyViews: Array<{ date: string; views: number }> = [];
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400 * 1000).toLocaleDateString("en-CA", { timeZone: "America/Santiago" });
      dailyViews.push({ date: d, views: byDay.get(d) || 0 });
    }

    const likes = agg._sum.likeCount || 0;
    const dislikes = agg._sum.dislikeCount || 0;
    res.json({
      periodDays: days,
      totals: {
        publishedVideos: videoCount,
        totalViews: agg._sum.viewCount || 0,
        likes,
        dislikes,
        rating: ratingOf(likes, dislikes),
      },
      period: {
        views: viewsInPeriod,
        previousViews: viewsPrev,
        uniqueViewers: Number(uniqueViewers[0]?.n || 0),
      },
      dailyViews,
      topVideos: top.map((t) => ({ ...t, rating: ratingOf(t.likeCount, t.dislikeCount), createdAt: t.createdAt.toISOString() })),
      earnings: {
        configured: process.env.TUBE_EARNINGS_ENABLED === "true",
        currency: "CLP",
        totalClp: earningsTotal._sum.amountClp || 0,
        periodClp: earningsPeriod._sum.amountClp || 0,
        recent: earningsRecent.map((e) => ({ ...e, createdAt: e.createdAt.toISOString() })),
      },
    });
  }),
);

// ── Administración ──────────────────────────────────────────────────────────

tubeRouter.get(
  "/admin/tube/videos",
  requireAdmin,
  asyncHandler(async (req, res) => {
    const status = typeof req.query.status === "string" ? req.query.status.toUpperCase() : "";
    const where: Prisma.TubeVideoWhereInput =
      ["PROCESSING", "PUBLISHED", "HIDDEN", "REJECTED"].includes(status) ? { status: status as any } : {};
    const rows = await prisma.tubeVideo.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 200,
      select: { ...localSelect, status: true, ownerId: true },
    });
    res.json({ videos: rows.map((r) => ({ ...localToItem(r), status: r.status, ownerId: r.ownerId, videoUrl: r.videoUrl })) });
  }),
);

tubeRouter.patch(
  "/admin/tube/videos/:id",
  requireAdmin,
  asyncHandler(async (req, res) => {
    const status = String(req.body?.status || "").toUpperCase();
    if (!["PUBLISHED", "HIDDEN", "REJECTED"].includes(status)) return res.status(400).json({ error: "INVALID_STATUS" });
    const id = String(req.params.id);
    if (!UUID_RE.test(id)) return res.status(404).json({ error: "NOT_FOUND" });
    const updated = await prisma.tubeVideo.update({ where: { id }, data: { status: status as any }, select: { id: true, status: true } });
    res.json({ video: updated });
  }),
);

/**
 * Diagnóstico de proveedores (sólo admin): qué responde cada uno desde ESTE
 * servidor. Sirve para saber si Pornhub bloquea al servidor (ubicación, IP,
 * desafío de Cloudflare) cuando los álbumes salen vacíos o los videos caen
 * al respaldo. Abrir https://api.uzeed.cl/admin/tube/health con sesión de admin.
 */
tubeRouter.get(
  "/admin/tube/health",
  requireAdmin,
  asyncHandler(async (_req, res) => {
    const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
    const probe = async (name: string, url: string, headers: Record<string, string> = {}) => {
      const t = Date.now();
      try {
        const r = await fetch(url, { headers: { "User-Agent": UA, ...headers }, signal: AbortSignal.timeout(10_000), redirect: "manual" });
        const body = (await r.text()).replace(/\s+/g, " ");
        const title = /<title>([^<]{0,120})/i.exec(body)?.[1] || null;
        return {
          name,
          status: r.status,
          ms: Date.now() - t,
          location: r.headers.get("location"),
          server: r.headers.get("server"),
          cfRay: r.headers.get("cf-ray"),
          title,
          bytes: body.length,
          sample: body.slice(0, 220),
        };
      } catch (err) {
        return { name, status: 0, ms: Date.now() - t, error: (err as Error).message };
      }
    };
    const results = await Promise.all([
      probe("pornhub_api_search", "https://www.pornhub.com/webmasters/search?search=latina&page=1"),
      probe("pornhub_albums_html", "https://es.pornhub.com/albums/female-straight?o=mv", { "Accept-Language": "es-CL,es;q=0.9", Accept: "text/html" }),
      probe("eporner_api", "https://www.eporner.com/api/v2/video/search/?query=latina&per_page=1&format=json"),
      probe("ip_del_servidor", "https://ipinfo.io/json"),
    ]);
    res.json({ at: new Date().toISOString(), pausados: upstreamPauseStatus(), results });
  }),
);

/** Abono manual de ingresos (hasta que se configure la regla automática). */
tubeRouter.post(
  "/admin/tube/earnings",
  requireAdmin,
  asyncHandler(async (req, res) => {
    const schema = z.object({
      ownerId: z.string().uuid(),
      videoId: z.string().uuid().optional(),
      amountClp: z.number().int().min(-10_000_000).max(10_000_000),
      source: z.string().trim().min(2).max(40).default("manual"),
      note: z.string().trim().max(300).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "VALIDATION", details: parsed.error.flatten() });
    const entry = await prisma.tubeEarning.create({ data: parsed.data });
    res.status(201).json({ entry });
  }),
);
