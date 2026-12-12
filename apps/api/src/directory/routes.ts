import { Router } from "express";
import rateLimit from "express-rate-limit";
import { prisma } from "../db";
import { nearestMetroStation, publicMetro } from "../lib/metroStations";
import { Prisma, type ProfessionalTier } from "@prisma/client";
import { asyncHandler } from "../lib/asyncHandler";
import { findCategoryByRef } from "../lib/categories";
import { obfuscateLocation } from "../lib/locationPrivacy";
import { extractCommuneFromAddress } from "../lib/mapboxFeature";
import { parseAndNormalizeTags } from "../lib/tags";
import {
  compareProfessionalLevelDesc,
  resolveProfessionalLevel,
} from "../lib/professionalLevel";
import { isUUID } from "../lib/validators";
import { expiredGreyWhere, userHasActivePlan, userInExpiredGrey, withActivePlan } from "../lib/billingSettings";
import { boostRank, getActiveBoostSets, spotlightEndsAt } from "../lib/promo";
import { CONTENT_CATEGORY, contentCreatorWhere, notContentOnlyWhere } from "../lib/serviceCategories";
import { sellableProductWhere } from "../market/review";
import { createHash } from "node:crypto";
import { BOT_UA_PATTERN } from "../lib/statsFilters";

function boostLabel(id: string, sets: { bump: Set<string>; spotlight: Set<string> }) {
  const r = boostRank(id, sets);
  return r === 0 ? ("SPOTLIGHT" as const) : r === 1 ? ("BUMP" as const) : null;
}

export const directoryRouter = Router();

function toRad(v: number) {
  return (v * Math.PI) / 180;
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number) {
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function isOnline(lastSeen: Date | null) {
  if (!lastSeen) return false;
  return Date.now() - lastSeen.getTime() <= 10 * 60 * 1000;
}

function normalizeCategoryText(value: string | null | undefined) {
  return (value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

/**
 * ¿El perfil es de la comuna elegida en el chip?
 *
 * La distancia se mide contra el centro de la comuna, así que un perfil de la
 * comuna vecina puede quedar más cerca de ese punto que uno del otro extremo
 * de la propia comuna. Al elegir "Las Condes" lo esperable es ver Las Condes
 * primero, y recién después el resto por cercanía real.
 *
 * La ciudad del perfil es texto libre ("Las Condes", "Las Condes, Santiago"),
 * por eso se compara normalizado y por contención en ambos sentidos.
 */
function matchesSelectedCity(
  profileCity: string | null | undefined,
  selectedCity: string,
): boolean {
  if (!selectedCity) return false;
  const a = normalizeCategoryText(profileCity);
  const b = normalizeCategoryText(selectedCity);
  if (!a || !b) return false;
  return a === b || a.includes(b) || b.includes(a);
}

const categoryAliases: Record<string, string[]> = {
  motel: ["moteles"],
  moteles: ["motel"],
  hotelesporhora: ["hoteles", "hotel", "hoteles por hora"],
  hoteles: ["hotel", "hoteles por hora"],
  spa: ["spas", "cafe", "cafes"],
  spas: ["spa", "cafe", "cafes"],
  cafe: ["cafes", "spa", "spas"],
  cafes: ["cafe", "spa", "spas"],
  acompanamiento: ["acompanantes", "acompanante", "acompañamiento"],
  acompanantes: ["acompanamiento", "acompanante", "acompañantes"],
  masaje: ["masajes", "masajes sensuales"],
  masajes: ["masaje", "masajes sensuales"],
  lenceria: ["lencería"],
  juguetes: ["juguetes intimos", "juguetes íntimos"],
};

function categoryVariants(value: string | null | undefined) {
  const normalized = normalizeCategoryText(value).replace(/\s+/g, "");
  if (!normalized) return [] as string[];
  const aliases = (categoryAliases[normalized] || []).map((a) =>
    normalizeCategoryText(a).replace(/\s+/g, ""),
  );
  return Array.from(new Set([normalized, ...aliases]));
}

function categoryMatches(
  categoryName: string | null | undefined,
  profileCategory: string | null | undefined,
  itemCategories: string[],
) {
  const targetVariants = categoryVariants(categoryName);
  if (!targetVariants.length) return false;

  const values = [profileCategory, ...itemCategories].map((v) =>
    categoryVariants(v),
  );

  return values.some((variants) =>
    variants.some((candidate) =>
      targetVariants.some(
        (target) =>
          candidate === target ||
          candidate.includes(target) ||
          target.includes(candidate),
      ),
    ),
  );
}

function calculateAge(birthdate: Date | null) {
  if (!birthdate) return null;
  const now = new Date();
  let age = now.getFullYear() - birthdate.getFullYear();
  const m = now.getMonth() - birthdate.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < birthdate.getDate())) {
    age -= 1;
  }
  return age >= 0 ? age : null;
}

function ageFromLegacyBio(bio?: string | null) {
  const m = (bio || "").match(/^\[edad:(\d{1,2})\]/i);
  if (!m) return null;
  const age = Number(m[1]);
  return Number.isFinite(age) ? age : null;
}

function resolveAge(birthdate: Date | null, bio?: string | null) {
  const fromBirthdate = calculateAge(birthdate);
  if (fromBirthdate != null) return fromBirthdate;
  return ageFromLegacyBio(bio);
}

function parseRangeKm(value: unknown, fallback: number) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(1, Math.min(200, parsed));
}

// ✅ Profesionales
directoryRouter.get(
  "/professionals",
  asyncHandler(async (req, res) => {
    const now = new Date();
    const categoryId =
      typeof req.query.categoryId === "string" ? req.query.categoryId : "";
    const categorySlug =
      typeof req.query.categorySlug === "string"
        ? req.query.categorySlug
        : typeof req.query.category === "string"
          ? req.query.category
          : "";
    const rangeKm = parseRangeKm(req.query.rangeKm, 15);
    const gender = typeof req.query.gender === "string" ? req.query.gender : "";
    const tier = typeof req.query.tier === "string" ? req.query.tier : "";
    const minRating = req.query.minRating ? Number(req.query.minRating) : null;

    const lat = req.query.lat ? Number(req.query.lat) : null;
    const lng = req.query.lng ? Number(req.query.lng) : null;

    const where: any = {
      profileType: "PROFESSIONAL",
      isActive: true,
      isVerified: true,
      // Las que sólo venden contenido no atienden: no salen en el directorio.
      AND: [notContentOnlyWhere()],
      // DEV: subscription filter removed during development
    };

    let categoryRef = null;
    if (categoryId || categorySlug) {
      try {
        categoryRef = await findCategoryByRef(prisma, {
          categoryId: categoryId || null,
          categorySlug: categorySlug || null,
          kind: "PROFESSIONAL",
        });
      } catch (error) {
        console.error("[directory/professionals] category lookup failed", {
          requestId: (req as any).requestId,
          route: req.originalUrl,
          categoryId,
          categorySlug,
          message: (error as Error)?.message,
        });
        return res.json({
          professionals: [],
          category: null,
          warning: "category_lookup_failed",
          message: "No se pudo resolver la categoría seleccionada.",
        });
      }
      if (!categoryRef) {
        return res.json({
          professionals: [],
          category: null,
          warning: "category_not_found",
          message: "La categoría seleccionada no existe.",
        });
      }
      where.services = { some: { categoryId: categoryRef.id, isActive: true } };
    }
    // Note: no services filter when no category is specified — this allows
    // professionals who haven't created ServiceItem records yet to appear.

    if (gender) where.gender = gender;
    if (tier) where.tier = tier;

    let users: Array<{
      id: string;
      username: string;
      displayName: string | null;
      avatarUrl: string | null;
      coverUrl: string | null;
      lastSeen: Date | null;
      lastEditedAt?: Date | null;
      isActive: boolean;
      tier: string | null;
      gender: string | null;
      bio: string | null;
      birthdate: Date | null;
      city: string | null;
      address: string | null;
      serviceCategory: string | null;
      serviceDescription: string | null;
      services: Array<{
        category: string | null;
        categoryId: string | null;
        latitude: number | null;
        longitude: number | null;
        locality?: string | null;
        approxAreaM?: number | null;
      }>;
      category: {
        id: string;
        name: string;
        displayName: string | null;
        slug: string;
        kind: string;
      } | null;
    }> = [];
    try {
      users = await prisma.user.findMany({
        where: withActivePlan(where),
        select: {
          id: true,
          username: true,
          displayName: true,
          avatarUrl: true,
          coverUrl: true,
          lastSeen: true,
          lastEditedAt: true,
          isActive: true,
          tier: true,
          gender: true,
          bio: true,
          birthdate: true,
          city: true,
          address: true,
          serviceCategory: true,
          serviceDescription: true,
          services: {
            where: { isActive: true },
            select: {
              category: true,
              categoryId: true,
              latitude: true,
              longitude: true,
            },
            take: 25,
            orderBy: { createdAt: "desc" },
          },
          category: {
            select: {
              id: true,
              name: true,
              displayName: true,
              slug: true,
              kind: true,
            },
          },
        },
        take: 250,
      });
    } catch (error) {
      if (
        (error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === "P2022") ||
        error instanceof Prisma.PrismaClientValidationError
      ) {
        // Sin la columna de tipos de servicio no se puede filtrar por ella.
        delete where.AND;
        users = await prisma.user.findMany({
          where: withActivePlan(where),
          select: {
            id: true,
            username: true,
            displayName: true,
            avatarUrl: true,
            coverUrl: true,
            lastSeen: true,
            isActive: true,
            tier: true,
            gender: true,
            bio: true,
            birthdate: true,
            city: true,
            address: true,
            serviceCategory: true,
            serviceDescription: true,
            services: {
              where: { isActive: true },
              select: {
                category: true,
                categoryId: true,
                latitude: true,
                longitude: true,
              },
              take: 25,
              orderBy: { createdAt: "desc" },
            },
            category: {
              select: {
                id: true,
                name: true,
                displayName: true,
                slug: true,
                kind: true,
              },
            },
          },
          take: 250,
        });
      } else {
        throw error;
      }
    }

    // rating promedio por professional via aggregation (no carga todas las reviews en memoria)
    const ratingByProfessional = new Map<string, number>();
    const counts = new Map<string, number>();
    const reviewAggs = await prisma.$queryRawUnsafe<{ professionalId: string; avg: number; cnt: number }[]>(
      `SELECT sr."professionalId", AVG(pr."hearts")::float AS avg, COUNT(*)::int AS cnt
       FROM "ProfessionalReview" pr
       JOIN "ServiceRequest" sr ON sr."id" = pr."serviceRequestId"
       GROUP BY sr."professionalId"`
    );
    for (const r of reviewAggs) {
      ratingByProfessional.set(r.professionalId, r.avg * r.cnt);
      counts.set(r.professionalId, r.cnt);
    }

    const mapped = users.map((u) => {
      const activeService = u.services[0];
      const avg = counts.get(u.id)
        ? ratingByProfessional.get(u.id)! / counts.get(u.id)!
        : null;
      const distance =
        lat != null &&
        lng != null &&
        activeService?.latitude != null &&
        activeService?.longitude != null
          ? haversineKm(
              lat,
              lng,
              activeService.latitude,
              activeService.longitude,
            )
          : null;
      const areaRadius = 600;
      const obfuscated = obfuscateLocation(
        activeService?.latitude,
        activeService?.longitude,
        `professional:${u.id}`,
        areaRadius,
      );

      const locality =
        (u.city && u.city.trim()) ||
        extractCommuneFromAddress(u.address) ||
        null;
      return {
        id: u.id,
        name: u.displayName || u.username,
        avatarUrl: u.avatarUrl,
        rating: avg ? Number(avg.toFixed(2)) : null,
        distance,
        latitude: obfuscated.latitude,
        longitude: obfuscated.longitude,
        locality,
        approxAreaM: areaRadius,
        isActive: u.isActive,
        tier: u.tier,
        gender: u.gender,
        age: resolveAge(u.birthdate, u.bio),
        serviceSummary: u.serviceDescription || u.serviceCategory || null,
        primaryPhoto: u.avatarUrl,
        profile: {
          id: u.id,
          username: u.username,
          displayName: u.displayName,
          avatarUrl: u.avatarUrl,
          coverUrl: u.coverUrl || null,
        },
        category: u.category,
        serviceCategory: u.serviceCategory,
        serviceItemCategories: u.services.map((sv) => sv.category || ""),
        serviceItemCategoryIds: u.services
          .map((sv) => sv.categoryId || "")
          .filter(Boolean),
        isOnline: isOnline(u.lastSeen),
        lastSeen: u.lastSeen ? u.lastSeen.toISOString() : null,
        // Última edición real de la ficha (no cambia al conectarse): la usa el
        // sitemap como <lastmod>.
        lastEditedAt: u.lastEditedAt ? u.lastEditedAt.toISOString() : null,
      };
    });

    const boostSets = await getActiveBoostSets();
    const filtered = mapped
      .filter((u) => {
        if (!categoryId && !categorySlug) return true;
        if (categoryRef?.id && u.category?.id === categoryRef.id) return true;
        if (
          categoryRef?.id &&
          u.serviceItemCategoryIds.includes(categoryRef.id)
        )
          return true;
        if (!categoryRef?.displayName && !categoryRef?.name) return false;
        return categoryMatches(
          categoryRef.displayName || categoryRef.name,
          u.serviceCategory,
          u.serviceItemCategories || [],
        );
      })
      .filter((u) =>
        lat != null && lng != null && u.distance != null
          ? u.distance <= rangeKm
          : true,
      )
      .filter((u) =>
        minRating != null && u.rating != null ? u.rating >= minRating : true,
      )
      .sort(
        (a, b) =>
          boostRank(a.id, boostSets) - boostRank(b.id, boostSets) ||
          (a.distance ?? 1e9) - (b.distance ?? 1e9),
      )
      .map((u) => ({ ...u, boost: boostLabel(u.id, boostSets), boostEndsAt: spotlightEndsAt(u.id, boostSets) }));

    return res.json({
      professionals: filtered,
      category: categoryRef
        ? {
            id: categoryRef.id,
            name: categoryRef.name,
            displayName: categoryRef.displayName,
            slug: categoryRef.slug,
          }
        : null,
    });
  }),
);

// Resuelve un profesional por username para las URLs limpias públicas
// (/escort/{username}, /masajista/{username}). A diferencia de /profiles/:username
// (perfiles de suscripción), NO aplica candado de plan/membresía: cualquier
// profesional público debe ser resoluble, igual que /professionals/:id.
directoryRouter.get(
  "/professionals/by-username/:username",
  asyncHandler(async (req, res) => {
    const username = String(req.params.username || "").trim();
    if (!username) return res.status(404).json({ error: "not_found" });
    const u = await prisma.user.findUnique({
      where: { username },
      select: {
        id: true,
        username: true,
        displayName: true,
        city: true,
        address: true,
        serviceCategory: true,
        serviceDescription: true,
        bio: true,
        avatarUrl: true,
        heightCm: true,
        hairColor: true,
        serviceTags: true,
        profileType: true,
        isVerified: true,
        isActive: true,
        riskHoldAt: true,
      },
    });
    // Mismo criterio de visibilidad que /professionals/:id: profesional
    // verificada y publicada (una ficha apagada no se abre ni por enlace).
    // (El filtro por suscripción/plan sigue desactivado en el directorio — ver
    // "DEV: subscription filter removed during development" en este archivo.)
    // Retenida por actividad sospechosa: la web muestra una advertencia.
    if (u && u.profileType === "PROFESSIONAL" && u.riskHoldAt) {
      return res.status(404).json({
        error: "not_found",
        reason: "ACCOUNT_HOLD",
        locked: { id: u.id, username: u.username, displayName: u.displayName || u.username, avatarUrl: u.avatarUrl, city: u.city ?? null },
      });
    }
    if (!u || u.profileType !== "PROFESSIONAL" || !u.isVerified || !u.isActive) {
      return res.status(404).json({ error: "not_found" });
    }
    return res.json({
      professional: {
        id: u.id,
        username: u.username,
        name: u.displayName || u.username,
        displayName: u.displayName,
        city:
          (u.city && String(u.city).trim()) ||
          extractCommuneFromAddress(u.address) ||
          null,
        serviceCategory: u.serviceCategory,
        bio: u.bio,
        description: u.bio,
        serviceDescription: u.serviceDescription,
        avatarUrl: u.avatarUrl,
        heightCm: u.heightCm,
        hairColor: u.hairColor,
        serviceTags: u.serviceTags,
      },
    });
  }),
);

/* Hasta 6 fotos públicas por perfil, para pasar fotos dentro de la tarjeta
   del inicio. Una sola consulta para todos los ids de la página. */
async function galleryByOwner(ids: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (!ids.length) return out;
  const rows = await prisma.profileMedia.findMany({
    where: { ownerId: { in: ids }, type: "IMAGE", isLocked: false },
    orderBy: { createdAt: "asc" },
    select: { ownerId: true, url: true },
  });
  for (const r of rows) {
    const list = out.get(r.ownerId) ?? [];
    if (list.length < 6) list.push(r.url);
    out.set(r.ownerId, list);
  }
  return out;
}

/* ────────────────────────────────────────────────────────────
   GET /directory/creators — vitrina de creadoras de contenido (/contenido).
   Sin mapa ni distancia: lo que vende acá es la foto. Trae la galería
   pública, los datos físicos y lo que tiene a la venta en su tienda, para
   que el cliente elija a la que más le gusta y vaya directo a comprar.
     tags   : etiquetas del perfil, separadas por coma (rubia,tetona…): todas
     gender : 'FEMALE' (por defecto, incluye sin género) | 'MALE' | 'OTHER'
     sort   : 'popular' (por defecto) | 'new'
     limit / offset
   ──────────────────────────────────────────────────────────── */
directoryRouter.get(
  "/directory/creators",
  asyncHandler(async (req, res) => {
    const now = Date.now();
    const limit = Math.min(Math.max(Number(req.query.limit) || 24, 1), 60);
    const offset = Math.max(0, Math.min(Number(req.query.offset) || 0, 600));
    const sort = req.query.sort === "new" ? "new" : "popular";
    const genderParam = typeof req.query.gender === "string" ? req.query.gender.toUpperCase() : "FEMALE";
    const tags = (typeof req.query.tags === "string" ? req.query.tags : "")
      .split(",")
      .map((t) => t.toLowerCase().trim().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/-/g, " "))
      .filter(Boolean)
      .slice(0, 6);

    const genderCond: Prisma.UserWhereInput =
      genderParam === "MALE" || genderParam === "OTHER"
        ? { gender: genderParam as "MALE" | "OTHER" }
        : { OR: [{ gender: "FEMALE" }, { gender: null }] };

    const users = await prisma.user.findMany({
      where: withActivePlan<Prisma.UserWhereInput>({
        profileType: "PROFESSIONAL",
        isActive: true,
        isVerified: true,
        avatarUrl: { not: null },
        ...contentCreatorWhere(),
        ...(tags.length ? { profileTags: { hasEvery: tags } } : {}),
        AND: [genderCond],
      }),
      take: 400,
      orderBy: { createdAt: "desc" },
      select: {
        id: true, username: true, displayName: true, avatarUrl: true, coverUrl: true,
        birthdate: true, bio: true, city: true, lastSeen: true, createdAt: true,
        heightCm: true, measurements: true, hairColor: true, skinTone: true,
        profileTags: true, serviceCategories: true, profileViews: true,
        adminQualityScore: true, undisclosedFields: true,
      },
    });
    const ids = users.map((u) => u.id);

    /* Tienda: cantidad de artículos a la venta y el más barato. */
    const [gallery, productStats, sellers] = await Promise.all([
      galleryByOwner(ids).catch(() => new Map<string, string[]>()),
      prisma.marketProduct
        .groupBy({
          by: ["userId"],
          where: { userId: { in: ids }, ...sellableProductWhere() },
          _count: { _all: true },
          _min: { priceClp: true },
          _sum: { salesCount: true },
        })
        .catch(() => []),
      prisma.marketSeller
        .findMany({
          where: { userId: { in: ids }, isActive: true, isBanned: false },
          select: { userId: true },
        })
        .catch(() => []),
    ]);
    const activeSellers = new Set(sellers.map((s) => s.userId));
    const statsByUser = new Map(productStats.map((p) => [p.userId, p]));

    const creators = users.map((u) => {
      const stats = activeSellers.has(u.id) ? statsByUser.get(u.id) : undefined;
      const hidden = new Set(u.undisclosedFields ?? []);
      const photos = gallery.get(u.id) ?? [];
      return {
        id: u.id,
        username: u.username,
        displayName: u.displayName || u.username,
        age: resolveAge(u.birthdate, u.bio),
        city: u.city,
        avatarUrl: u.avatarUrl,
        coverUrl: u.coverUrl,
        photos: photos.length ? photos : [u.avatarUrl].filter(Boolean),
        heightCm: hidden.has("heightCm") ? null : u.heightCm,
        measurements: hidden.has("measurements") ? null : u.measurements,
        hairColor: hidden.has("hairColor") ? null : u.hairColor,
        profileTags: u.profileTags ?? [],
        alsoEscort: (u.serviceCategories ?? []).some((c) => c !== CONTENT_CATEGORY),
        availableNow: u.lastSeen ? now - u.lastSeen.getTime() <= 5 * 60 * 1000 : false,
        isNew: now - u.createdAt.getTime() <= 15 * 24 * 60 * 60 * 1000,
        shop: stats
          ? {
              productCount: stats._count._all,
              minPriceClp: stats._min.priceClp,
              sales: stats._sum.salesCount ?? 0,
            }
          : null,
        _score:
          (stats ? 1_000_000 + (stats._sum.salesCount ?? 0) * 1000 : 0) +
          (u.adminQualityScore ?? 0) * 100 +
          (u.profileViews ?? 0) +
          photos.length * 50,
        _created: u.createdAt.getTime(),
      };
    });

    creators.sort((a, b) => (sort === "new" ? b._created - a._created : b._score - a._score));
    const page = creators.slice(offset, offset + limit).map(({ _score, _created, ...c }) => c);
    return res.json({ creators: page, total: creators.length, hasMore: offset + page.length < creators.length });
  }),
);

directoryRouter.get(
  "/professionals/recent",
  asyncHandler(async (req, res) => {
    const now = new Date();
    /* El límite es POR RANGO, no total: antes se cortaba en 12 la lista
       mezclada de Diamond y Gold y, como el orden manda la distancia,
       un puñado de Gold cercanas se llevaba todos los cupos y las
       Diamond no llegaban a la fila de arriba del inicio. */
    const limit = Math.max(1, Math.min(48, Number(req.query.limit || 6)));
    const lat = req.query.lat ? Number(req.query.lat) : null;
    const lng = req.query.lng ? Number(req.query.lng) : null;
    const genderParam =
      typeof req.query.gender === "string" ? req.query.gender.toUpperCase() : "";
    const genderFilter =
      genderParam === "MALE" || genderParam === "FEMALE" || genderParam === "OTHER"
        ? (genderParam as "MALE" | "FEMALE" | "OTHER")
        : null;
    /* Comuna del chip: ordena, no filtra (ver matchesSelectedCity). */
    const selectedCity =
      typeof req.query.city === "string" ? req.query.city.trim().slice(0, 80) : "";

    const baseWhere: Prisma.UserWhereInput = {
      profileType: "PROFESSIONAL",
      avatarUrl: { not: null },
      isVerified: true,
      // El inicio es de escorts: las que sólo venden contenido van a /contenido.
      AND: [notContentOnlyWhere()],
      ...(genderFilter === "FEMALE"
        ? { OR: [{ gender: "FEMALE" }, { gender: null }] }
        : genderFilter
          ? { gender: genderFilter }
          : {}),
      // DEV: subscription filter removed during development
    };

    const recentSelect = {
      id: true,
      username: true,
      displayName: true,
      avatarUrl: true,
      bio: true,
      birthdate: true,
      latitude: true,
      longitude: true,
      city: true,
      createdAt: true,
      isActive: true,
      lastSeen: true,
      completedServices: true,
      profileViews: true,
      baseRate: true,
      tier: true,
      coverUrl: true,
      profileTags: true,
      serviceTags: true,
      serviceCategory: true,
      primaryCategory: true,
      services: {
        where: { isActive: true },
        select: { latitude: true, longitude: true },
        take: 1,
        orderBy: { createdAt: "desc" },
      },
    } satisfies Prisma.UserSelect;

    /* Dos consultas en vez de una: el pool de recientes se corta, y ese corte
       era ciego (no había orderBy, así que Postgres devolvía lo que quisiera).
       Una Diamond que no cayera dentro del corte no aparecía nunca en el
       inicio, aunque sí más abajo en "Cerca de ti", que consulta aparte.
       Los perfiles con rango puesto desde el admin se traen completos y por
       separado, para que ninguno dependa de ese corte. */
    const [tieredUsers, recentUsers] = await Promise.all([
      prisma.user.findMany({
        where: withActivePlan({ ...baseWhere, tier: { in: ["GOLD", "PREMIUM"] as ProfessionalTier[] } }),
        take: 500,
        orderBy: { createdAt: "desc" },
        select: recentSelect,
      }),
      prisma.user.findMany({
        where: withActivePlan(baseWhere),
        take: 200,
        orderBy: { createdAt: "desc" },
        select: recentSelect,
      }),
    ]);

    const byId = new Map<string, (typeof tieredUsers)[number]>();
    for (const u of [...tieredUsers, ...recentUsers]) byId.set(u.id, u);
    const users = [...byId.values()];

    const ranked = users
      .map((u) => {
        const serviceLocation = u.services[0];
        const profLat = serviceLocation?.latitude ?? u.latitude;
        const profLng = serviceLocation?.longitude ?? u.longitude;
        const distance =
          lat != null && lng != null && profLat != null && profLng != null
            ? haversineKm(lat, lng, profLat, profLng)
            : null;
        const userLevel = resolveProfessionalLevel({
          baseRate: u.baseRate,
          profileViews: u.profileViews,
          lastSeen: u.lastSeen,
          completedServices: u.completedServices,
          adminTier: u.tier,
        });
        return {
          id: u.id,
          name: u.displayName || u.username,
          avatarUrl: u.avatarUrl,
          city: u.city,
          distance,
          age: resolveAge(u.birthdate, u.bio),
          createdAt: u.createdAt.toISOString(),
          isActive: u.isActive,
          profileViews: u.profileViews,
          completedServices: u.completedServices,
          userLevel,
          lastSeen: u.lastSeen ? u.lastSeen.toISOString() : null,
          /* Datos de la tarjeta del inicio. */
          coverUrl: u.coverUrl,
          availableNow: u.lastSeen
            ? now.getTime() - u.lastSeen.getTime() <= 5 * 60 * 1000
            : false,
          profileTags: u.profileTags ?? [],
          serviceTags: u.serviceTags ?? [],
          serviceCategory: u.serviceCategory,
          primaryCategory: u.primaryCategory,
          nearestMetro: publicMetro(nearestMetroStation(profLat, profLng)),
        };
      })
      .filter((u) => ["GOLD", "DIAMOND"].includes(u.userLevel))
      .sort((a, b) => {
        // Con comuna elegida, la comuna manda sobre la distancia: el centro de
        // la comuna deja perfiles vecinos más cerca que los de la propia.
        if (selectedCity) {
          const cityCmp =
            Number(!matchesSelectedCity(a.city, selectedCity)) -
            Number(!matchesSelectedCity(b.city, selectedCity));
          if (cityCmp !== 0) return cityCmp;
        }
        // Distance first — closest profiles always on top
        const distCmp = (a.distance ?? 1e9) - (b.distance ?? 1e9);
        if (Math.abs(distCmp) > 0.5) return distCmp;
        // Tie-break by tier level
        const levelCmp = compareProfessionalLevelDesc(a.userLevel, b.userLevel);
        if (levelCmp !== 0) return levelCmp;
        if (a.isActive !== b.isActive)
          return Number(b.isActive) - Number(a.isActive);
        return (b.profileViews || 0) - (a.profileViews || 0);
      });

    /* Cada rango se lleva sus propios cupos: el inicio muestra Diamond y Gold
       en secciones distintas, así que competir por una misma lista corta sólo
       dejaba fuera al rango con menos perfiles cerca. Dentro de cada rango
       manda el mismo orden de siempre (comuna, distancia, actividad). */
    const highlighted = [
      ...ranked.filter((u) => u.userLevel === "DIAMOND").slice(0, limit),
      ...ranked.filter((u) => u.userLevel === "GOLD").slice(0, limit),
    ];

    const [gallery, recentBoosts] = await Promise.all([
      galleryByOwner(highlighted.map((u) => u.id)).catch(() => new Map<string, string[]>()),
      getActiveBoostSets(),
    ]);
    return res.json({
      professionals: highlighted.map((u) => ({
        ...u,
        galleryUrls: gallery.get(u.id) ?? [],
        boost: boostLabel(u.id, recentBoosts),
        boostEndsAt: spotlightEndsAt(u.id, recentBoosts),
      })),
    });
  }),
);

directoryRouter.get(
  "/professionals/:id",
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!isUUID(id)) return res.status(404).json({ error: "not_found" });
    const nowTs = Date.now();
    const viewWindowMs = 60 * 60 * 1000;
    const tracker = req.session.profileViewTracker || {};
    const lastViewTs = Number(tracker[id] || 0);

    if (!Number.isFinite(lastViewTs) || nowTs - lastViewTs >= viewWindowMs) {
      await prisma.user.updateMany({
        where: { id, profileType: "PROFESSIONAL", isVerified: true },
        data: { profileViews: { increment: 1 } },
      });
      req.session.profileViewTracker = { ...tracker, [id]: nowTs };
    }

    const baseDetailSelect = {
        id: true,
        username: true,
        displayName: true,
        avatarUrl: true,
        coverUrl: true,
        coverPositionX: true,
        coverPositionY: true,
        isActive: true,
        riskHoldAt: true,
        lastSeen: true,
        bio: true,
        gender: true,
        birthdate: true,
        serviceDescription: true,
        heightCm: true,
        weightKg: true,
        measurements: true,
        hairColor: true,
        skinTone: true,
        languages: true,
        serviceStyleTags: true,
        profileTags: true,
        serviceTags: true,
        availabilityNote: true,
        baseRate: true,
        minDurationMinutes: true,
        acceptsIncalls: true,
        acceptsOutcalls: true,
        city: true,
        address: true,
        latitude: true,
        longitude: true,
        phone: true,
        serviceCategory: true,
        completedServices: true,
        profileViews: true,
        tier: true,
        reviewTagsSummary: true,
        adminQualityScore: true,
        category: {
          select: { id: true, name: true, displayName: true, kind: true },
        },
        profileMedia: {
          where: { type: "IMAGE" },
          orderBy: { createdAt: "desc" },
          take: 12,
          select: { id: true, url: true, type: true },
        },
        stories: {
          orderBy: { createdAt: "desc" },
          take: 12,
          select: { id: true, mediaUrl: true, mediaType: true },
        },
    };

    // Un perfil pendiente no es público, pero el admin tiene que poder abrirlo
    // para revisarlo: sin esta excepción "Ver perfil completo" respondía 404 y
    // la página mostraba "Perfil no disponible".
    let isAdminViewer = false;
    if (req.session.userId) {
      const viewer = await prisma.user.findUnique({
        where: { id: req.session.userId },
        select: { role: true },
      });
      isAdminViewer = viewer?.role === "ADMIN";
    }
    const detailWhere = isAdminViewer
      ? { id, profileType: "PROFESSIONAL" as const }
      : { id, profileType: "PROFESSIONAL" as const, isVerified: true };

    let u: any;
    try {
      u = await prisma.user.findUnique({
        where: detailWhere,
        select: { ...baseDetailSelect, avgResponseMinutes: true },
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError ||
        err instanceof Prisma.PrismaClientValidationError
      ) {
        u = await prisma.user.findUnique({
          where: detailWhere,
          select: baseDetailSelect,
        });
      } else {
        throw err;
      }
    }
    if (!u) return res.status(404).json({ error: "not_found" });
    // Retenida por actividad sospechosa: el cliente que llega por un enlace
    // ve una advertencia (nombre y foto, sin contacto), no la ficha.
    if (u.riskHoldAt && !isAdminViewer && req.session.userId !== id) {
      return res.status(404).json({
        error: "not_found",
        reason: "ACCOUNT_HOLD",
        locked: { id: u.id, username: u.username, displayName: u.displayName || u.username, avatarUrl: u.avatarUrl, coverUrl: u.coverUrl, city: u.city ?? null },
      });
    }
    // Apagada (por ella, por el equipo o retenida por riesgo): no se abre ni
    // por enlace directo. Ella y el equipo sí la ven.
    if (!u.isActive && !isAdminViewer && req.session.userId !== id) {
      return res.status(404).json({ error: "not_found", reason: "INACTIVE" });
    }
    // Con el cobro activo, un perfil sin plan vigente no se muestra (salvo a
    // su dueña y al equipo, para que pueda ver su ficha y pagar).
    if (!isAdminViewer && req.session.userId !== id && !(await userHasActivePlan(id))) {
      // Pasados sus 30 días en gris ya no aparece: "no disponible" a secas.
      if (!(await userInExpiredGrey(id))) {
        return res.status(404).json({ error: "not_found", reason: "PLAN_INACTIVE" });
      }
      // Ficha bloqueada: sólo lo justo para la pantalla de "no disponible"
      // (nombre y foto, en gris). El intento de abrirla lo registra la web con
      // POST /professionals/:id/locked-view: aquí no, porque este GET también
      // lo hace el servidor de Next al armar la página y contaría de más.
      return res.status(404).json({
        error: "not_found",
        reason: "PLAN_INACTIVE",
        locked: {
          id: u.id,
          username: u.username,
          displayName: u.displayName || u.username,
          avatarUrl: u.avatarUrl,
          coverUrl: u.coverUrl,
          city: u.city,
        },
      });
    }

    const [reviews, forumThread, umateCreator] = await Promise.all([
      prisma.professionalReview.findMany({
        where: { serviceRequest: { professionalId: id } },
        select: {
          id: true,
          hearts: true,
          comment: true,
          createdAt: true,
          serviceRequest: {
            select: {
              client: {
                select: { displayName: true, username: true },
              },
            },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 20,
      }),
      prisma.forumThread.findFirst({
        where: { authorId: id },
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          category: { select: { slug: true, name: true } },
          posts: {
            where: {
              NOT: {
                authorId: id,
              },
            },
            orderBy: { createdAt: "desc" },
            take: 5,
            select: {
              id: true,
              content: true,
              createdAt: true,
              author: {
                select: {
                  displayName: true,
                  username: true,
                },
              },
            },
          },
        },
      }),
      prisma.umateCreator.findUnique({
        where: { userId: id },
        select: { status: true, displayName: true },
      }),
    ]);
    const rating = reviews.length
      ? reviews.reduce((a, r) => a + r.hearts, 0) / reviews.length
      : null;

    const recentReviews = reviews.map((r) => ({
      id: r.id,
      rating: r.hearts,
      comment: r.comment,
      createdAt: r.createdAt.toISOString(),
      author: r.serviceRequest?.client
        ? {
            displayName: r.serviceRequest.client.displayName,
            username: r.serviceRequest.client.username,
          }
        : null,
    }));

    const profileForumComments = (forumThread?.posts || []).map((post) => ({
      id: post.id,
      content: post.content,
      createdAt: post.createdAt.toISOString(),
      author: post.author
        ? {
            displayName: post.author.displayName,
            username: post.author.username,
          }
        : null,
    }));

    const detailBoosts = await getActiveBoostSets();
    return res.json({
      professional: {
        id: u.id,
        name: u.displayName || u.username,
        /* Destacada: la ficha muestra el sello con el contador. */
        boostEndsAt: spotlightEndsAt(u.id, detailBoosts),
        // Expuesto para que el front construya la URL limpia por username
        // (/escort/{username}) y redirija las URLs antiguas /profesional/{id}.
        username: u.username,
        serviceCategory: u.serviceCategory,
        avatarUrl: u.avatarUrl,
        coverUrl: u.coverUrl,
        coverPositionX: u.coverPositionX ?? 50,
        coverPositionY: u.coverPositionY ?? 50,
        category: u.category?.displayName || u.category?.name || null,
        isActive: u.isActive,
        rating: rating ? Number(rating.toFixed(2)) : null,
        reviewCount: reviews.length,
        recentReviews,
        description: u.bio,
        age: resolveAge(u.birthdate, u.bio),
        gender: u.gender,
        serviceSummary: u.serviceDescription || u.serviceCategory || null,
        city:
          (u.city && String(u.city).trim()) ||
          extractCommuneFromAddress(u.address) ||
          null,
        /* Estación de metro más cercana. Se calcula del punto real pero sólo
           se publica el nombre: en Santiago "el metro Tobalaba" es la
           referencia que usa todo el mundo, y sin la distancia no hay forma de
           acercarse a la dirección. Las coordenadas del mapa siguen
           desplazadas como hasta ahora. */
        nearestMetro: publicMetro(nearestMetroStation(u.latitude, u.longitude)),
        heightCm: u.heightCm,
        weightKg: u.weightKg,
        measurements: u.measurements,
        hairColor: u.hairColor,
        skinTone: u.skinTone,
        languages: u.languages,
        serviceStyleTags: u.serviceStyleTags,
        profileTags: (u as any).profileTags ?? [],
        serviceTags: (u as any).serviceTags ?? [],
        normalizedTags: parseAndNormalizeTags(u.serviceStyleTags),
        availabilityNote: u.availabilityNote,
        baseRate: u.baseRate,
        minDurationMinutes: u.minDurationMinutes,
        acceptsIncalls: u.acceptsIncalls,
        acceptsOutcalls: u.acceptsOutcalls,
        phone: u.phone || null,
        isOnline: isOnline(u.lastSeen),
        lastSeen: u.lastSeen ? u.lastSeen.toISOString() : null,
        gallery: u.profileMedia,
        stories: (u.stories ?? []).map((s: any) => ({
          id: s.id,
          url: s.mediaUrl,
          type: s.mediaType,
        })),
        completedServices: u.completedServices,
        profileViews: u.profileViews,
        userLevel: resolveProfessionalLevel({
          baseRate: u.baseRate,
          profileViews: u.profileViews,
          lastSeen: u.lastSeen,
          completedServices: u.completedServices,
          adminTier: u.tier,
        }),
        reviewTagsSummary: u.reviewTagsSummary,
        adminQualityScore: (u as any).adminQualityScore ?? null,
        avgResponseMinutes: (u as any).avgResponseMinutes ?? null,
        forumThread: forumThread
          ? {
              id: forumThread.id,
              categorySlug: forumThread.category.slug,
              categoryName: forumThread.category.name,
              url: `/foro/thread/${forumThread.id}`,
              comments: profileForumComments,
            }
          : null,
        umateActive: umateCreator?.status === "ACTIVE",
        umateName: umateCreator?.status === "ACTIVE" ? umateCreator.displayName : null,
      },
    });
  }),
);

// ✅ Establecimientos
directoryRouter.get(
  "/establishments",
  asyncHandler(async (req, res) => {
    const now = new Date();
    const categoryId =
      typeof req.query.categoryId === "string" ? req.query.categoryId : "";
    const categorySlug =
      typeof req.query.categorySlug === "string"
        ? req.query.categorySlug
        : typeof req.query.category === "string"
          ? req.query.category
          : "";
    const rangeKm = Math.max(1, Math.min(200, Number(req.query.rangeKm || 20)));
    const minRating = req.query.minRating ? Number(req.query.minRating) : null;

    const lat = req.query.lat ? Number(req.query.lat) : null;
    const lng = req.query.lng ? Number(req.query.lng) : null;

    const where: any = {
      profileType: "ESTABLISHMENT",
      isActive: true,
      isVerified: true,
      businessPublished: true,
      // DEV: subscription filter removed during development
    };
    const categoryRef = await findCategoryByRef(prisma, {
      categoryId: categoryId || null,
      categorySlug: categorySlug || null,
      kind: "ESTABLISHMENT",
    });

    const users = await prisma.user.findMany({
      where: withActivePlan(where),
      select: {
        id: true,
        username: true,
        displayName: true,
        city: true,
        address: true,
        phone: true,
        bio: true,
        latitude: true,
        longitude: true,
        businessOpen: true,
        profileMedia: {
          where: { type: "IMAGE" },
          orderBy: { createdAt: "desc" },
          take: 6,
          select: { url: true },
        },
        serviceCategory: true,
        services: {
          select: { category: true, categoryId: true },
          take: 25,
          orderBy: { createdAt: "desc" },
        },
        category: {
          select: { id: true, name: true, displayName: true, slug: true },
        },
      },
      take: 250,
    });

    const estReviewAggs = await prisma.$queryRawUnsafe<{ establishmentId: string; total: number; cnt: number }[]>(
      `SELECT "establishmentId", SUM("stars")::float AS total, COUNT(*)::int AS cnt
       FROM "EstablishmentReview"
       GROUP BY "establishmentId"`
    );

    const sum = new Map<string, number>();
    const cnt = new Map<string, number>();
    for (const r of estReviewAggs) {
      sum.set(r.establishmentId, r.total);
      cnt.set(r.establishmentId, r.cnt);
    }

    const mapped = users.map((u) => {
      const rating = cnt.get(u.id) ? sum.get(u.id)! / cnt.get(u.id)! : null;
      const distance =
        lat != null && lng != null && u.latitude != null && u.longitude != null
          ? haversineKm(lat, lng, u.latitude, u.longitude)
          : null;

      return {
        id: u.id,
        name: u.displayName || u.username,
        city: u.city,
        address: u.address,
        phone: u.phone,
        description: u.bio,
        isOpen: u.businessOpen,
        rating: rating ? Number(rating.toFixed(2)) : null,
        distance,
        latitude: u.latitude,
        longitude: u.longitude,
        gallery: u.profileMedia.map((m) => m.url),
        category: u.category,
        serviceCategory: u.serviceCategory,
        serviceItemCategories: u.services.map((sv) => sv.category || ""),
        serviceItemCategoryIds: u.services
          .map((sv) => sv.categoryId || "")
          .filter(Boolean),
      };
    });

    const filtered = mapped
      .filter((u) => {
        if (!categoryId && !categorySlug) return true;
        if (categoryRef?.id && u.category?.id === categoryRef.id) return true;
        if (
          categoryRef?.id &&
          u.serviceItemCategoryIds.includes(categoryRef.id)
        )
          return true;
        if (!categoryRef?.displayName && !categoryRef?.name) return false;
        return categoryMatches(
          categoryRef.displayName || categoryRef.name,
          u.serviceCategory,
          u.serviceItemCategories || [],
        );
      })
      .filter((u) =>
        lat != null && lng != null && u.distance != null
          ? u.distance <= rangeKm
          : true,
      )
      .filter((u) =>
        minRating != null && u.rating != null ? u.rating >= minRating : true,
      )
      .sort((a, b) => (a.distance ?? 1e9) - (b.distance ?? 1e9));

    /* ── Quick listings (externalOnly) from Establishment table ── */
    const qlWhere: any = { externalOnly: true };
    if (categoryRef?.id) qlWhere.categoryId = categoryRef.id;

    const quickListings = await prisma.establishment.findMany({
      where: qlWhere,
      include: { category: { select: { id: true, name: true, displayName: true, slug: true } } },
      take: 250,
    });

    const quickMapped = quickListings.map((ql) => {
      const rating = cnt.get(ql.id) ? sum.get(ql.id)! / cnt.get(ql.id)! : null;
      const distance =
        lat != null && lng != null && ql.latitude != null && ql.longitude != null
          ? haversineKm(lat, lng, ql.latitude, ql.longitude)
          : null;
      return {
        id: ql.id,
        name: ql.name,
        city: ql.city,
        address: ql.address,
        phone: ql.phone,
        description: ql.description,
        rating: rating ? Number(rating.toFixed(2)) : null,
        distance,
        latitude: ql.latitude,
        longitude: ql.longitude,
        gallery: ql.galleryUrls || [],
        category: ql.category,
        websiteUrl: ql.websiteUrl,
        externalOnly: true,
      };
    })
      .filter((ql) =>
        lat != null && lng != null && ql.distance != null
          ? ql.distance <= rangeKm
          : true,
      )
      .filter((ql) =>
        minRating != null && ql.rating != null ? ql.rating >= minRating : true,
      );

    const all = [...filtered, ...quickMapped].sort(
      (a, b) => (a.distance ?? 1e9) - (b.distance ?? 1e9),
    );

    return res.json({ establishments: all });
  }),
);

/* ─────────────────────────────────────────────────────────────
   GET /directory/search — unified real server-side search
   Query params:
     entityType   : 'professional' | 'establishment' | 'shop'
     categorySlug : 'escort' | 'masajes' | 'motel' | 'sexshop' | …
     profileTags  : comma-separated normalized tags  (tetona,culona,…)
     serviceTags  : comma-separated normalized tags  (anal,trios,…)
     maduras      : 'true' → age >= 40 (auto-computed, never manual tag)
     availableNow : 'true' → online in last 5 min
     tier         : 'DIAMOND' | 'GOLD' | 'SILVER'
     maxRate      : tarifa base máxima en CLP (/escorts/baratas). Sólo entran
                    perfiles con tarifa publicada (> 0).
     gender       : 'MALE' | 'FEMALE' | 'OTHER'
     lat / lng / radiusKm
     city         : comuna del chip — no filtra, prioriza en el orden
     expand       : 'true' → el radio no filtra: los de dentro del radio van
                    primero y después el resto del país, del más cercano al
                    más lejano
     alsoCategory : categorías de relleno (ej. 'masajes' en /escorts): se
                    suman al final, después de todos los de categorySlug
     limit        : default 48, max 120
     sort         : 'featured' | 'near' | 'new' | 'availableNow'
   ──────────────────────────────────────────────────────────── */
directoryRouter.get(
  "/directory/search",
  asyncHandler(async (req, res) => {
    const now = new Date();

    /* ── parse params ── */
    const entityType = (req.query.entityType as string) || "professional";
    const categorySlug = (req.query.categorySlug as string) || "";
    const rawProfileTags = (req.query.profileTags as string) || "";
    const rawServiceTags = (req.query.serviceTags as string) || "";
    const maduras = req.query.maduras === "true";
    const availableNow = req.query.availableNow === "true";
    /* 'true' → sólo quienes atienden a domicilio u hotel (acceptsOutcalls).
       Es un campo de la ficha, no un tag: /escorts/domicilio filtraba por un
       tag "domicilio" que nadie tiene y la landing salía vacía. */
    const outcalls = req.query.outcalls === "true";
    const tierFilter = (req.query.tier as string) || "";
    const maxRateRaw = Number(req.query.maxRate);
    const maxRate = Number.isFinite(maxRateRaw) && maxRateRaw > 0 ? Math.floor(maxRateRaw) : null;
    const genderFilter = (req.query.gender as string) || "";
    const lat = req.query.lat ? Number(req.query.lat) : null;
    const lng = req.query.lng ? Number(req.query.lng) : null;
    const radiusKm = parseRangeKm(req.query.radiusKm, 50);
    /* Con expand el radio sólo ordena: una sección como /escorts tiene que
       mostrar a todas, no sólo a las que caen a menos de N km. */
    const expand = req.query.expand === "true";
    const limit = Math.min(Number(req.query.limit) || 48, 120);
    const offset = Math.max(0, Math.min(Number(req.query.offset) || 0, 600));
    const sort = (req.query.sort as string) || "featured";
    /* Comuna elegida en el chip de ubicación. No filtra: ordena. Los perfiles
       de esa comuna van primero (entre ellos, por cercanía) y después el resto
       por distancia real. */
    const selectedCity =
      typeof req.query.city === "string" ? req.query.city.trim().slice(0, 80) : "";
    /* Free-text search across displayName / username / city. Optional. */
    const qRaw = typeof req.query.q === "string" ? req.query.q : "";
    const q = qRaw.trim().slice(0, 80);
    /* 'true' → agrega galleryUrls (hasta 6 fotos públicas) a cada resultado. */
    const withGallery = req.query.withGallery === "true";
    /* 'true' → suma, en su lugar de siempre, las profesionales con la prueba o el plan vencido
       (sin pago) hace menos de 30 días, marcadas `planExpired`; pasados
       esos días desaparecen. La web las muestra en gris: se pueden
       pasar las fotos pero la ficha queda bloqueada, y cada intento de abrirla
       se registra para mostrárselo a la profesional cuando le pedimos pagar.
       Es opcional para que el sitemap, los enlaces SEO y demás consumidores
       sigan viendo sólo perfiles publicados. */
    const includeExpired = req.query.includeExpired === "true";

    /* ── normalise tag filters ── */
    /* Los tags se guardan con espacios ("sexo oral") y las URLs los traen con
       guion (/escorts/sexo-oral): sin pasar el guion a espacio no coincidían. */
    function normTag(t: string) {
      return t.toLowerCase().trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/-/g, " ");
    }
    const profileTagFilter = rawProfileTags
      .split(",").map(normTag).filter(Boolean);
    const serviceTagFilter = rawServiceTags
      .split(",").map(normTag).filter(Boolean);

    /* ── category aliases for categorySlug → serviceCategory / primaryCategory match ── */
    const SLUG_TO_PRIMARY: Record<string, string[]> = {
      escort:     ["escort", "acompañamiento", "acompanamiento"],
      masajes:    ["masajes", "masaje", "masajes sensuales"],
      motel:      ["motel", "moteles", "hotel", "hoteles"],
      moteles:    ["motel", "moteles", "hotel", "hoteles"],
      sexshop:    ["sexshop", "sex shop", "lenceria", "juguetes"],
      trans:      ["trans"],
      despedidas: ["despedidas"],
    };
    /* Accept multiple slugs separated by commas (e.g. "escort,masajes") */
    const categorySlugList = categorySlug
      .split(",")
      .map((s) => normTag(s))
      .filter(Boolean);
    const categoryVariantsList = categorySlugList.flatMap(
      (slug) => SLUG_TO_PRIMARY[slug] || [slug],
    );
    /* Categorías de relleno: en /escorts se muestran también las masajistas,
       pero siempre debajo de todas las escorts. Casi nadie entra a
       /masajistas y sus perfiles quedaban sin visitas. */
    const alsoVariantsList = (typeof req.query.alsoCategory === "string" ? req.query.alsoCategory : "")
      .split(",")
      .map((s) => normTag(s))
      .filter((s) => s && !categorySlugList.includes(s))
      .flatMap((slug) => SLUG_TO_PRIMARY[slug] || [slug]);
    const allCategoryVariants = [...categoryVariantsList, ...alsoVariantsList];
    /* ¿El perfil es de la categoría principal? Mismo criterio que el where. */
    const isPrimaryCategory = (u: { primaryCategory?: string | null; serviceCategory?: string | null }) =>
      categoryVariantsList.some(
        (v) =>
          (u.primaryCategory ?? "").toLowerCase() === v.toLowerCase() ||
          (u.serviceCategory ?? "").toLowerCase().includes(v.toLowerCase()),
      );

    /* ── determine profileType filter ── */
    let profileTypeFilter: string[] = ["PROFESSIONAL"];
    if (entityType === "establishment") profileTypeFilter = ["ESTABLISHMENT"];
    else if (entityType === "shop") profileTypeFilter = ["SHOP"];

    /* ── build where clause ── */
    const where: Record<string, unknown> = {
      profileType: { in: profileTypeFilter },
      // Los filtros de activo y verificado se habían quitado "durante el
      // desarrollo" y nunca volvieron: por eso los perfiles pendientes de
      // verificación aparecían en el inicio, y al abrirlos daban "Perfil no
      // disponible" (el detalle sí exigía isVerified). Un perfil se publica
      // cuando pasa la verificación, no antes.
      isActive: true,
      isVerified: true,
      /* Locales y tiendas pueden ocultarse desde su panel. */
      ...(entityType === "establishment" || entityType === "shop" ? { businessPublished: true } : {}),
      // DEV: subscription filter removed during development
    };

    /* Perfiles sin género cargado: casi todos son mujeres que se saltaron el
       campo. Con "FEMALE" (el filtro por defecto de /escorts y del inicio)
       se incluyen; si no, no aparecían en ninguna sección. Se agrega al AND
       más abajo, después del bloque de búsqueda que reescribe where.AND. */
    const genderCond =
      genderFilter === "FEMALE"
        ? { OR: [{ gender: "FEMALE" }, { gender: null }] }
        : genderFilter
          ? { gender: genderFilter }
          : null;
    if (tierFilter) where.tier = tierFilter;
    if (outcalls) where.acceptsOutcalls = true;
    if (maxRate != null) where.baseRate = { gt: 0, lte: maxRate };

    /* Creadoras de contenido (/contenido): van por la lista de tipos de
       servicio, no por la categoría principal, porque muchas además son
       escorts. En cualquier otra búsqueda de profesionales se sacan las que
       sólo venden contenido: el cliente que busca escort no tiene que
       escribirle a quien no atiende. */
    const wantsContent =
      profileTypeFilter[0] === "PROFESSIONAL" && categorySlugList.includes(CONTENT_CATEGORY);
    if (profileTypeFilter[0] === "PROFESSIONAL") {
      where.AND = [wantsContent ? contentCreatorWhere() : notContentOnlyWhere()];
    }

    /* category filter: match primaryCategory OR serviceCategory
       Skip for ESTABLISHMENT/SHOP — profileType alone is enough */
    if (categoryVariantsList.length && profileTypeFilter[0] === "PROFESSIONAL" && !wantsContent) {
      const catConditions = allCategoryVariants.flatMap((v) => [
        { primaryCategory: { equals: v, mode: "insensitive" as const } },
        { serviceCategory: { contains: v, mode: "insensitive" as const } },
      ]);
      where.OR = catConditions;
    }

    /* profileTags filter — must contain ALL requested tags */
    if (profileTagFilter.length) {
      where.profileTags = { hasEvery: profileTagFilter };
    }

    /* serviceTags filter — match ANY of the requested tags */
    if (serviceTagFilter.length) {
      where.serviceTags = { hasSome: serviceTagFilter };
    }

    /* Free-text search (q): ILIKE on displayName / username / city.
       If `where.OR` is already used by the category filter, we keep both by
       wrapping them inside an AND array so the Prisma semantics stay correct. */
    function buildQueryConditions(qValue: string) {
      return [
        { displayName: { contains: qValue, mode: "insensitive" as const } },
        { username: { contains: qValue, mode: "insensitive" as const } },
        { city: { contains: qValue, mode: "insensitive" as const } },
      ];
    }
    if (q) {
      const textOr = { OR: buildQueryConditions(q) };
      const prevAnd = (where.AND as unknown[]) ?? [];
      if (where.OR) {
        where.AND = [...prevAnd, { OR: where.OR }, textOr];
        delete where.OR;
      } else {
        where.AND = [...prevAnd, textOr];
      }
    }

    /* ── Select with new columns — fallback if migration not applied ── */
    const fullSelect = {
      id: true, username: true, displayName: true, avatarUrl: true,
      coverUrl: true, bio: true, birthdate: true, latitude: true,
      longitude: true, lastSeen: true, isActive: true, isOnline: true,
      completedServices: true, profileViews: true, tier: true, baseRate: true,
      gender: true, city: true, serviceCategory: true, createdAt: true,
      primaryCategory: true, profileTags: true, serviceTags: true, profileType: true,
      avgResponseMinutes: true, adminQualityScore: true,
      services: { where: { isActive: true }, select: { latitude: true, longitude: true, category: true }, take: 1, orderBy: { createdAt: "desc" as const } },
    };
    const fallbackSelect = {
      id: true, username: true, displayName: true, avatarUrl: true,
      coverUrl: true, bio: true, birthdate: true, latitude: true,
      longitude: true, lastSeen: true, isActive: true, isOnline: true,
      completedServices: true, profileViews: true, tier: true, baseRate: true,
      gender: true, city: true, serviceCategory: true, createdAt: true, profileType: true,
      services: { where: { isActive: true }, select: { latitude: true, longitude: true, category: true }, take: 1, orderBy: { createdAt: "desc" as const } },
    };

    /* When new columns don't exist, strip those filters from where */
    const fallbackWhere: Record<string, unknown> = {
      profileType: where.profileType,
      isActive: true,
      OR: where.OR,
    };
    if (tierFilter) fallbackWhere.tier = tierFilter;
    if (maxRate != null) fallbackWhere.baseRate = { gt: 0, lte: maxRate };
    // Remove profileTags/serviceTags/primaryCategory filters for fallback
    if (categoryVariantsList.length) {
      fallbackWhere.OR = allCategoryVariants.map((v) => ({
        serviceCategory: { contains: v, mode: "insensitive" as const },
      }));
    }
    /* Free-text search also honoured on the fallback path */
    if (q) {
      const textOr = { OR: buildQueryConditions(q) };
      if (fallbackWhere.OR) {
        fallbackWhere.AND = [{ OR: fallbackWhere.OR }, textOr];
        delete fallbackWhere.OR;
      } else {
        fallbackWhere.AND = [textOr];
      }
    }

    if (genderCond) {
      for (const w of [where, fallbackWhere]) {
        w.AND = [...((w.AND as unknown[]) ?? []), genderCond];
      }
    }

    let users: any[];
    let hasNewColumns = true;
    try {
      users = await prisma.user.findMany({
        where: withActivePlan(where), take: Math.max((offset + limit) * 4, 400), select: fullSelect,
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError ||
        err instanceof Prisma.PrismaClientValidationError
      ) {
        console.warn("[directory/search] new columns not available, falling back:", (err as Error).message?.slice(0, 120));
        hasNewColumns = false;
        users = await prisma.user.findMany({
          where: withActivePlan(fallbackWhere), take: Math.max((offset + limit) * 4, 400), select: fallbackSelect,
        });
      } else {
        throw err;
      }
    }

    /* Perfiles sin plan vigente (en gris). Se traen aparte, con los mismos
       filtros, para no tocar la muestra de los publicados. */
    const expiredIds = new Set<string>();
    const inactiveWhere =
      includeExpired && hasNewColumns && profileTypeFilter[0] === "PROFESSIONAL" ? expiredGreyWhere() : null;
    if (inactiveWhere) {
      try {
        const expiredUsers = await prisma.user.findMany({
          // Sólo vencidas: un perfil nuevo que todavía no elige su prueba no
          // "caducó" y sigue sin aparecer hasta que elija.
          where: { AND: [where as Prisma.UserWhereInput, inactiveWhere, { needsTrialChoice: false }] },
          take: 300,
          orderBy: { lastSeen: { sort: "desc", nulls: "last" } },
          select: fullSelect,
        });
        const known = new Set(users.map((u) => u.id));
        for (const u of expiredUsers) {
          if (known.has(u.id)) continue;
          known.add(u.id);
          expiredIds.add(u.id);
          users.push(u);
        }
      } catch (err) {
        console.warn("[directory/search] expired profiles query failed:", (err as Error).message?.slice(0, 120));
      }
    }

    /* La muestra anterior se corta en unos cientos de perfiles sin un orden
       garantizado, así que los de la comuna elegida podrían quedar fuera justo
       cuando son los que tienen que ir primero. Se traen aparte y se suman. */
    if (selectedCity) {
      const baseWhere = hasNewColumns ? where : fallbackWhere;
      try {
        const cityUsers = await prisma.user.findMany({
          where: withActivePlan({
            ...baseWhere,
            city: { contains: selectedCity, mode: "insensitive" as const },
          }) as any,
          take: 200,
          select: (hasNewColumns ? fullSelect : fallbackSelect) as any,
        });
        const known = new Set(users.map((u) => u.id));
        for (const u of cityUsers) {
          if (!known.has(u.id)) {
            known.add(u.id);
            users.push(u);
          }
        }
      } catch (err) {
        console.warn(
          "[directory/search] city priority query failed:",
          (err as Error).message?.slice(0, 120),
        );
      }
    }

    /* ── enrich + compute derived fields ── */
    const AVAIL_MS = 5 * 60 * 1000;
    const enriched = users.map((u) => {
      const svcLoc = u.services[0];
      const userLat = svcLoc?.latitude ?? u.latitude;
      const userLng = svcLoc?.longitude ?? u.longitude;
      const distance =
        lat != null && lng != null && userLat != null && userLng != null
          ? haversineKm(lat, lng, userLat, userLng)
          : null;
      const age = resolveAge(u.birthdate, u.bio);
      const userIsOnline = u.lastSeen
        ? Date.now() - u.lastSeen.getTime() <= AVAIL_MS
        : false;
      const level = resolveProfessionalLevel({
        baseRate: (u as any).baseRate,
        profileViews: u.profileViews,
        lastSeen: u.lastSeen,
        completedServices: u.completedServices,
        adminTier: u.tier,
      });
      const isMadura = age != null && age >= 40;
      const obf = obfuscateLocation(userLat, userLng, `user:${u.id}`, 600);
      const planExpired = expiredIds.has(u.id);

      return {
        id: u.id,
        username: u.username,
        displayName: u.displayName || u.username,
        avatarUrl: u.avatarUrl,
        coverUrl: u.coverUrl,
        age,
        distance,
        latitude: obf.latitude,
        longitude: obf.longitude,
        // Con la app bloqueada no puede atender: no se muestra en línea.
        availableNow: userIsOnline && !planExpired,
        isActive: u.isActive,
        /* Sin plan vigente: la tarjeta va en gris (en su lugar y con su
           nivel) y la ficha queda bloqueada. */
        planExpired,
        userLevel: level,
        completedServices: u.completedServices,
        profileViews: u.profileViews,
        lastSeen: u.lastSeen ? u.lastSeen.toISOString() : null,
        city: u.city,
        serviceCategory: u.serviceCategory,
        primaryCategory: hasNewColumns ? u.primaryCategory : null,
        profileTags: hasNewColumns ? (u.profileTags ?? []) : [],
        serviceTags: hasNewColumns ? (u.serviceTags ?? []) : [],
        gender: u.gender,
        profileType: u.profileType ?? "PROFESSIONAL",
        avgResponseMinutes: (u as any).avgResponseMinutes ?? null,
        adminQualityScore: (u as any).adminQualityScore ?? null,
        isMadura,
        isNew: now.getTime() - u.createdAt.getTime() <= 15 * 24 * 60 * 60 * 1000,
        /* true = viene de alsoCategory: va al final y el front lo separa. */
        secondaryCategory: alsoVariantsList.length > 0 && !isPrimaryCategory(u),
        /* Sólo el nombre de la estación, calculado del punto real: igual que
           en el detalle del perfil. */
        nearestMetro: publicMetro(nearestMetroStation(userLat, userLng)),
        /* Tarifa base publicada (la misma que muestra la ficha). La usan las
           landings de comuna para el rango de precios real. */
        baseRate: typeof (u as any).baseRate === "number" && (u as any).baseRate > 0 ? (u as any).baseRate : null,
        createdAt: u.createdAt.toISOString(),
      };
    });

    /* ── post-filter ── */
    const filtered = enriched
      .filter((u) => (maduras ? u.isMadura : true))
      .filter((u) => (availableNow ? u.availableNow : true))
      .filter((u) =>
        !expand && lat != null && lng != null && u.distance != null
          ? u.distance <= radiusKm
          : true,
      );

    /* ── sort ── */
    const LEVEL_ORDER: Record<string, number> = { DIAMOND: 0, GOLD: 1, SILVER: 2 };
    // Boosts pagados: "Destacada" y "Subir al top" van primero (dentro de la
    // comuna elegida) en el orden por defecto y en "disponibles ahora".
    const boostSets = await getActiveBoostSets();
    /* La comuna elegida manda sobre cualquier criterio de orden: primero lo
       que está dentro de ella, después el resto. */
    const cityRank = (city: string | null | undefined) =>
      selectedCity ? (matchesSelectedCity(city, selectedCity) ? 0 : 1) : 0;
    /* Con expand: 0 = dentro del radio, 1 = fuera (o sin ubicación). Los de
       fuera no compiten por nivel ni boost con los cercanos. */
    const hasOrigin = lat != null && lng != null;
    const bandRank = (distance: number | null) =>
      expand && hasOrigin ? (distance != null && distance <= radiusKm ? 0 : 1) : 0;
    /* Rotación del orden destacado: entre perfiles del mismo plan, el orden
       cambia cada 2 horas en vez de premiar siempre a las de más visitas
       acumuladas (eso dejaba a las mismas arriba y a las de abajo casi sin
       contactos). Es el mismo para todos dentro de la franja, así la
       paginación no repite ni salta perfiles. Los bots (Google incluido)
       siguen viendo el orden de siempre, para no mover nada del SEO. */
    const ua = String(req.headers["user-agent"] || "");
    // Sólo navegadores: el render del servidor de la web pide como "node"
    // (fetch de Node) y eso no es bot para BOT_UA_PATTERN, así que antes
    // también rotaba lo que ve Google. Sin "Mozilla" no se rota.
    const rotate = sort === "featured" && /mozilla/i.test(ua) && !new RegExp(BOT_UA_PATTERN, "i").test(ua);
    const slot = Math.floor(Date.now() / (2 * 60 * 60 * 1000));
    const rotKeyCache = new Map<string, string>();
    const rotKey = (id: string) => {
      let k = rotKeyCache.get(id);
      if (!k) {
        k = createHash("md5").update(`${slot}:${id}`).digest("hex");
        rotKeyCache.set(id, k);
      }
      return k;
    };
    const sorted = [...filtered].sort((a, b) => {
      // La categoría de relleno va siempre después de toda la principal.
      const catCmp = Number(a.secondaryCategory) - Number(b.secondaryCategory);
      if (catCmp !== 0) return catCmp;
      const cityCmp = cityRank(a.city) - cityRank(b.city);
      if (cityCmp !== 0) return cityCmp;
      const bandCmp = bandRank(a.distance) - bandRank(b.distance);
      if (bandCmp !== 0) return bandCmp;
      // Fuera del radio también mandan los boosts y el plan (Diamond, Gold):
      // pagan por visibilidad en todo el listado, no sólo en su zona. Entre
      // perfiles del mismo plan, la región más cercana va primero.
      if (bandRank(a.distance) === 1 && sort !== "new" && sort !== "near") {
        const boostCmp = boostRank(a.id, boostSets) - boostRank(b.id, boostSets);
        if (boostCmp !== 0) return boostCmp;
        if (sort === "availableNow" && a.availableNow !== b.availableNow)
          return Number(b.availableNow) - Number(a.availableNow);
        const lvlCmp =
          (LEVEL_ORDER[a.userLevel] ?? 3) - (LEVEL_ORDER[b.userLevel] ?? 3);
        if (lvlCmp !== 0) return lvlCmp;
        const distCmp = (a.distance ?? 1e9) - (b.distance ?? 1e9);
        if (distCmp !== 0) return distCmp;
      }
      if (sort === "near") {
        return (a.distance ?? 1e9) - (b.distance ?? 1e9);
      }
      if (sort !== "new") {
        const boostCmp = boostRank(a.id, boostSets) - boostRank(b.id, boostSets);
        if (boostCmp !== 0) return boostCmp;
      }
      if (sort === "new") {
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      }
      if (sort === "availableNow") {
        if (a.availableNow !== b.availableNow)
          return Number(b.availableNow) - Number(a.availableNow);
      }
      // featured: tier → availability → views
      const lvlCmp =
        (LEVEL_ORDER[a.userLevel] ?? 3) - (LEVEL_ORDER[b.userLevel] ?? 3);
      if (lvlCmp !== 0) return lvlCmp;
      if (rotate) {
        const ka = rotKey(a.id);
        const kb = rotKey(b.id);
        return ka < kb ? -1 : ka > kb ? 1 : 0;
      }
      if (a.availableNow !== b.availableNow)
        return Number(b.availableNow) - Number(a.availableNow);
      return (b.profileViews ?? 0) - (a.profileViews ?? 0);
    });

    /* ── Quick listings for establishment/shop entity types ── */
    let quickResults: typeof sorted = [];
    if (entityType === "establishment" || entityType === "shop") {
      const qlKind = entityType === "shop" ? "SHOP" : "ESTABLISHMENT";
      const quickListings = await prisma.establishment.findMany({
        where: {
          externalOnly: true,
          category: { kind: qlKind as any },
        },
        include: { category: { select: { id: true, name: true, displayName: true, slug: true } } },
      });

      quickResults = quickListings.map((ql) => {
        const distance =
          lat != null && lng != null && ql.latitude != null && ql.longitude != null
            ? haversineKm(lat, lng, ql.latitude, ql.longitude)
            : null;
        return {
          id: ql.id,
          username: ql.id,
          displayName: ql.name,
          avatarUrl: ql.galleryUrls?.[0] || null,
          coverUrl: ql.galleryUrls?.[0] || null,
          age: null,
          distance,
          latitude: ql.latitude,
          longitude: ql.longitude,
          availableNow: false,
          isActive: true,
          userLevel: "STANDARD",
          completedServices: 0,
          profileViews: 0,
          lastSeen: null,
          city: ql.city,
          serviceCategory: ql.category?.displayName || ql.category?.name || null,
          primaryCategory: ql.category?.slug || null,
          profileTags: [] as string[],
          serviceTags: [] as string[],
          gender: null,
          profileType: entityType === "shop" ? "SHOP" : "ESTABLISHMENT",
          avgResponseMinutes: null,
          isNew: false,
          nearestMetro: null,
          websiteUrl: ql.websiteUrl,
          externalOnly: true,
          planExpired: false,
        };
      })
        .filter((ql) =>
          !expand && lat != null && lng != null && ql.distance != null
            ? ql.distance <= radiusKm
            : true,
        );
    }

    const merged = [
      ...sorted.map(({ createdAt, isMadura, ...r }) => ({
        ...r,
        boost: r.planExpired ? null : boostLabel(r.id, boostSets),
        boostEndsAt: r.planExpired ? null : spotlightEndsAt(r.id, boostSets),
      })),
      ...quickResults.map((r) => ({ ...r, boost: null as "SPOTLIGHT" | "BUMP" | null })),
    ];
    if (sort === "near") {
      merged.sort((a, b) => {
        const catCmp = Number(Boolean((a as any).secondaryCategory)) - Number(Boolean((b as any).secondaryCategory));
        if (catCmp !== 0) return catCmp;
        const cityCmp = cityRank(a.city) - cityRank(b.city);
        if (cityCmp !== 0) return cityCmp;
        return (a.distance ?? 1e9) - (b.distance ?? 1e9);
      });
    } else if (selectedCity && quickResults.length) {
      /* Los avisos rápidos se anexan al final: sin esto quedarían después de
         los perfiles de otras comunas aunque sean de la comuna elegida. */
      merged.sort((a, b) => cityRank(a.city) - cityRank(b.city));
    }
    const pageResults = merged.slice(offset, offset + limit);
    const gallery = withGallery
      ? await galleryByOwner(pageResults.map((r) => r.id)).catch(() => new Map<string, string[]>())
      : null;
    const allResults = gallery
      ? pageResults.map((r) => ({ ...r, galleryUrls: gallery.get(r.id) ?? [] }))
      : pageResults;
    const hasMore = offset + allResults.length < merged.length;

    /* Estadísticas: se registran sólo las búsquedas con término o filtros
       explícitos (los listados sin filtro son navegación). Primera página
       nada más, para no contar el scroll como búsquedas nuevas. */
    const explicitFilters = {
      ...(profileTagFilter.length ? { profileTags: profileTagFilter } : {}),
      ...(serviceTagFilter.length ? { serviceTags: serviceTagFilter } : {}),
      ...(tierFilter ? { tier: tierFilter } : {}),
      ...(genderFilter && genderFilter !== "FEMALE" ? { gender: genderFilter } : {}),
      ...(maduras ? { maduras: true } : {}),
      ...(maxRate != null ? { maxRate } : {}),
      ...(availableNow ? { availableNow: true } : {}),
    };
    if (offset === 0 && (q || Object.keys(explicitFilters).length)) {
      prisma.searchLog
        .create({
          data: {
            q: q || null,
            categorySlug: categorySlug || null,
            city: selectedCity || null,
            entityType,
            filters: Object.keys(explicitFilters).length ? explicitFilters : undefined,
            resultCount: merged.filter((r) => !(r as any).planExpired).length,
            userId: (req.session as any)?.userId || null,
            sessionId: typeof req.query.sid === "string" && /^[A-Za-z0-9-]{8,64}$/.test(req.query.sid) ? req.query.sid : null,
            visitorId: typeof req.query.vid === "string" && /^[A-Za-z0-9-]{8,64}$/.test(req.query.vid) ? req.query.vid : null,
          },
        })
        .catch(() => {});
    }

    return res.json({
      results: allResults,
      total: merged.length,
      offset,
      limit,
      hasMore,
      nextOffset: hasMore ? offset + allResults.length : null,
    });
  }),
);

directoryRouter.get(
  "/establishments/:id",
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);

    /* Try quick listing (Establishment table) first */
    const ql = await prisma.establishment.findUnique({
      where: { id },
      include: { category: { select: { id: true, name: true, displayName: true, slug: true } } },
    });

    if (ql && ql.externalOnly) {
      const reviews = await prisma.establishmentReview.findMany({
        where: { establishmentId: id },
        select: { id: true, stars: true, comment: true, createdAt: true },
        orderBy: { createdAt: "desc" },
        take: 20,
      });
      const rating = reviews.length
        ? reviews.reduce((a, r) => a + r.stars, 0) / reviews.length
        : null;
      const recentReviews = reviews.map((r) => ({
        id: r.id,
        rating: r.stars,
        comment: r.comment,
        createdAt: r.createdAt.toISOString(),
      }));

      return res.json({
        establishment: {
          id: ql.id,
          name: ql.name,
          city: ql.city,
          address: ql.address,
          phone: ql.phone,
          description: ql.description,
          latitude: ql.latitude,
          longitude: ql.longitude,
          gallery: ql.galleryUrls || [],
          category: ql.category,
          websiteUrl: ql.websiteUrl,
          externalOnly: true,
          rating: rating ? Number(rating.toFixed(2)) : null,
          reviewCount: reviews.length,
          recentReviews,
          rooms: [],
          packs: [],
          promotions: [],
        },
      });
    }

    /* Full profile (User table) */
    const u = await prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        username: true,
        displayName: true,
        city: true,
        address: true,
        phone: true,
        bio: true,
        avatarUrl: true,
        coverUrl: true,
        serviceDescription: true,
        latitude: true,
        longitude: true,
        isActive: true,
        businessOpen: true,
        businessPublished: true,
        profileMedia: {
          where: { type: "IMAGE" },
          orderBy: { createdAt: "desc" },
          take: 12,
          select: { url: true },
        },
        motelRooms: {
          where: { isActive: true },
          orderBy: { createdAt: "desc" },
        },
        motelPacks: {
          where: { isActive: true },
          orderBy: { createdAt: "desc" },
        },
        motelPromotions: {
          where: { isActive: true },
          orderBy: { createdAt: "desc" },
        },
      },
    });
    if (!u) return res.status(404).json({ error: "NOT_FOUND" });
    /* Oculto por el dueño o por el equipo: sólo lo ve el dueño (vista previa). */
    if (req.session.userId !== id && (!u.isActive || !u.businessPublished)) {
      return res.status(404).json({ error: "NOT_FOUND", reason: "UNPUBLISHED" });
    }
    if (req.session.userId !== id && !(await userHasActivePlan(id))) {
      const viewerRole = req.session.userId
        ? (await prisma.user.findUnique({ where: { id: req.session.userId }, select: { role: true } }))?.role
        : null;
      if (viewerRole !== "ADMIN") return res.status(404).json({ error: "NOT_FOUND", reason: "PLAN_INACTIVE" });
    }

    const reviews = await prisma.establishmentReview.findMany({
      where: { establishmentId: id },
      select: { id: true, stars: true, comment: true, createdAt: true },
      orderBy: { createdAt: "desc" },
      take: 20,
    });
    const rating = reviews.length
      ? reviews.reduce((a, r) => a + r.stars, 0) / reviews.length
      : null;

    const recentReviews = reviews.map((r) => ({
      id: r.id,
      rating: r.stars,
      comment: r.comment,
      createdAt: r.createdAt.toISOString(),
    }));

    return res.json({
      establishment: {
        id: u.id,
        name: u.displayName || u.username,
        city: u.city,
        address: u.address,
        phone: u.phone,
        description: u.bio,
        schedule: u.serviceDescription,
        latitude: u.latitude,
        longitude: u.longitude,
        isOpen: u.businessOpen,
        avatarUrl: u.avatarUrl,
        coverUrl: u.coverUrl,
        gallery: u.profileMedia.map((m) => m.url),
        rating: rating ? Number(rating.toFixed(2)) : null,
        reviewCount: reviews.length,
        recentReviews,
        rooms: u.motelRooms,
        packs: u.motelPacks,
        promotions: u.motelPromotions,
      },
    });
  }),
);

/* ══════════════════════════════════════════════════════════════
   PROFILE REVIEW SURVEY (Mini-encuesta de calificación)
   ══════════════════════════════════════════════════════════════ */

/* ────────────────────────────────────────────────────────────
   POST /professionals/:id/locked-view — un cliente intentó abrir la ficha de
   una profesional sin plan vigente (tarjeta en gris). Queda en UserAction
   como "locked_profile_view" con el perfil en targetId: es la métrica que se
   le muestra a la profesional para que active su plan ("N clientes quisieron
   ver tu perfil"). Un intento por visitante y perfil cada 30 minutos; no
   cuentan la dueña ni el equipo, ni un perfil que sí está publicado.
   ──────────────────────────────────────────────────────────── */
const LOCKED_VIEW_DEDUP_MS = 30 * 60 * 1000;
const lockedViewLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  message: { error: "TOO_MANY_REQUESTS" },
  standardHeaders: true,
  legacyHeaders: false,
});

directoryRouter.post(
  "/professionals/:id/locked-view",
  lockedViewLimiter,
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!isUUID(id)) return res.status(404).json({ error: "not_found" });
    const viewerId = req.session.userId || null;
    if (viewerId === id) return res.json({ ok: true, counted: false });

    const profile = await prisma.user.findFirst({
      where: { id, profileType: "PROFESSIONAL", isVerified: true, deletedAt: null },
      select: { id: true },
    });
    if (!profile) return res.status(404).json({ error: "not_found" });
    if (!(await userInExpiredGrey(id))) return res.json({ ok: true, counted: false });

    if (viewerId) {
      const viewer = await prisma.user.findUnique({ where: { id: viewerId }, select: { role: true } });
      if (viewer && viewer.role !== "USER") return res.json({ ok: true, counted: false });
    }

    const cleanId = (v: unknown) => (typeof v === "string" && /^[A-Za-z0-9-]{8,64}$/.test(v) ? v : null);
    const sessionId = cleanId(req.body?.sessionId);
    const visitorId = cleanId(req.body?.visitorId);
    // Sin ningún identificador no se puede deduplicar: se cuenta por sesión
    // del servidor (cookie), igual que las vistas de la ficha.
    const tracker = (req.session as any).lockedViewTracker || {};
    const lastTs = Number(tracker[id] || 0);
    if (Number.isFinite(lastTs) && Date.now() - lastTs < LOCKED_VIEW_DEDUP_MS) {
      return res.json({ ok: true, counted: false });
    }
    const who = [
      ...(viewerId ? [{ userId: viewerId }] : []),
      ...(visitorId ? [{ visitorId }] : []),
      ...(sessionId ? [{ sessionId }] : []),
    ];
    if (who.length) {
      const recent = await prisma.userAction.findFirst({
        where: {
          action: "locked_profile_view",
          targetId: id,
          createdAt: { gt: new Date(Date.now() - LOCKED_VIEW_DEDUP_MS) },
          OR: who,
        },
        select: { id: true },
      });
      if (recent) return res.json({ ok: true, counted: false });
    }

    const source = typeof req.body?.source === "string" ? req.body.source.slice(0, 40) : null;
    await prisma.userAction.create({
      data: {
        action: "locked_profile_view",
        userId: viewerId,
        sessionId,
        visitorId,
        targetId: id,
        metadata: source ? { source } : undefined,
      },
    });
    (req.session as any).lockedViewTracker = { ...tracker, [id]: Date.now() };
    return res.json({ ok: true, counted: true });
  }),
);

directoryRouter.post(
  "/professionals/:id/review-survey",
  asyncHandler(async (req, res) => {
    const profileId = req.params.id;
    const reviewerId = req.session.userId;
    if (!reviewerId) return res.status(401).json({ error: "UNAUTHENTICATED" });

    const { ratingBody, ratingFace, ratingPhotos, ratingService, ratingVibe, comment } = req.body ?? {};

    // Validate all ratings are 1-10
    const ratings = [ratingBody, ratingFace, ratingPhotos, ratingService, ratingVibe];
    for (const r of ratings) {
      const val = Number(r);
      if (!Number.isFinite(val) || val < 1 || val > 10) {
        return res.status(400).json({ error: "VALIDATION", message: "Todas las calificaciones deben estar entre 1 y 10." });
      }
    }

    const profile = await prisma.user.findUnique({
      where: { id: profileId, profileType: "PROFESSIONAL" },
      select: { id: true },
    });
    if (!profile) return res.status(404).json({ error: "NOT_FOUND" });

    if (reviewerId === profileId) {
      return res.status(400).json({ error: "SELF_REVIEW", message: "No puedes calificarte a ti mismo." });
    }

    const overallScore = (Number(ratingBody) + Number(ratingFace) + Number(ratingPhotos) + Number(ratingService) + Number(ratingVibe)) / 5;

    const review = await prisma.profileReviewSurvey.upsert({
      where: { profileId_reviewerId: { profileId, reviewerId } },
      create: {
        profileId,
        reviewerId,
        ratingBody: Number(ratingBody),
        ratingFace: Number(ratingFace),
        ratingPhotos: Number(ratingPhotos),
        ratingService: Number(ratingService),
        ratingVibe: Number(ratingVibe),
        comment: comment ? String(comment).slice(0, 500) : null,
        overallScore,
      },
      update: {
        ratingBody: Number(ratingBody),
        ratingFace: Number(ratingFace),
        ratingPhotos: Number(ratingPhotos),
        ratingService: Number(ratingService),
        ratingVibe: Number(ratingVibe),
        comment: comment ? String(comment).slice(0, 500) : null,
        overallScore,
      },
    });

    return res.json({ review });
  }),
);

directoryRouter.get(
  "/professionals/:id/review-surveys",
  asyncHandler(async (req, res) => {
    const profileId = req.params.id;

    const reviews = await prisma.profileReviewSurvey.findMany({
      where: { profileId },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true,
        ratingBody: true,
        ratingFace: true,
        ratingPhotos: true,
        ratingService: true,
        ratingVibe: true,
        comment: true,
        overallScore: true,
        createdAt: true,
        reviewer: {
          select: { displayName: true, username: true },
        },
      },
    });

    // Calculate averages
    const count = reviews.length;
    const avgBody = count ? reviews.reduce((a, r) => a + r.ratingBody, 0) / count : 0;
    const avgFace = count ? reviews.reduce((a, r) => a + r.ratingFace, 0) / count : 0;
    const avgPhotos = count ? reviews.reduce((a, r) => a + r.ratingPhotos, 0) / count : 0;
    const avgService = count ? reviews.reduce((a, r) => a + r.ratingService, 0) / count : 0;
    const avgVibe = count ? reviews.reduce((a, r) => a + r.ratingVibe, 0) / count : 0;
    const avgOverall = count ? reviews.reduce((a, r) => a + r.overallScore, 0) / count : 0;

    return res.json({
      reviews: reviews.map((r) => ({
        ...r,
        createdAt: r.createdAt.toISOString(),
        author: r.reviewer ? { displayName: r.reviewer.displayName, username: r.reviewer.username } : null,
      })),
      summary: {
        count,
        avgBody: Number(avgBody.toFixed(1)),
        avgFace: Number(avgFace.toFixed(1)),
        avgPhotos: Number(avgPhotos.toFixed(1)),
        avgService: Number(avgService.toFixed(1)),
        avgVibe: Number(avgVibe.toFixed(1)),
        avgOverall: Number(avgOverall.toFixed(1)),
      },
    });
  }),
);
