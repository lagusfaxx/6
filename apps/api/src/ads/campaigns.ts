import { Prisma } from "@prisma/client";
import { prisma } from "../db";
import { realPageViewSql } from "../lib/statsFilters";

/**
 * Publicidad directa: planes, precios, cupos y simulación.
 *
 * Un comercio compra un plan, sube su banner, el equipo lo aprueba, paga y
 * sale en los espacios de anuncio con prioridad sobre ExoClick. Sin campaña
 * vigente en un espacio, ExoClick lo rellena como siempre.
 */

/** Espacios del sitio donde puede salir un banner directo (todos 300x250). */
export const DIRECT_SLOTS = ["listing", "profile", "homeFeed", "homeCamsMobile"] as const;
export type DirectSlot = (typeof DIRECT_SLOTS)[number];

export type PlanCode = "LISTADOS" | "FICHAS" | "HOME" | "COMUNA" | "TODO";
export type PlanUnit = "semana" | "mes";

export type AdPlan = {
  code: PlanCode;
  name: string;
  description: string;
  slots: DirectSlot[];
  unit: PlanUnit;
  /** Precio por unidad (semana o mes). En COMUNA depende del tráfico de la comuna. */
  priceClp: number;
  maxUnits: number;
  /** Anunciantes a la vez en el mismo espacio (rotan). COMUNA: 1 por comuna. */
  maxConcurrent: number;
  needsZone: boolean;
};

const DEFAULT_PLANS: AdPlan[] = [
  {
    code: "COMUNA",
    name: "Exclusivo por comuna",
    description: "Sólo tu banner en los listados de tu comuna.",
    slots: ["listing"],
    unit: "mes",
    priceClp: 10_000,
    maxUnits: 6,
    maxConcurrent: 1,
    needsZone: true,
  },
  {
    code: "HOME",
    name: "Portada",
    description: "Tu banner en la página de inicio.",
    slots: ["homeFeed", "homeCamsMobile"],
    unit: "mes",
    priceClp: 15_000,
    maxUnits: 6,
    maxConcurrent: 3,
    needsZone: false,
  },
  {
    code: "LISTADOS",
    name: "Listados de todo Chile",
    description: "Tu banner entre los perfiles de todos los listados.",
    slots: ["listing"],
    unit: "semana",
    priceClp: 20_000,
    maxUnits: 8,
    maxConcurrent: 3,
    needsZone: false,
  },
  {
    code: "FICHAS",
    name: "Fichas de perfil",
    description: "Tu banner dentro de cada perfil.",
    slots: ["profile"],
    unit: "mes",
    priceClp: 25_000,
    maxUnits: 6,
    maxConcurrent: 3,
    needsZone: false,
  },
  {
    code: "TODO",
    name: "Todo el sitio",
    description: "Portada, listados y perfiles a la vez.",
    slots: ["listing", "profile", "homeFeed", "homeCamsMobile"],
    unit: "mes",
    priceClp: 70_000,
    maxUnits: 6,
    maxConcurrent: 1,
    needsZone: false,
  },
];

const PRICES_KEY = "ads_plan_prices";
const COMUNA_TIERS_KEY = "ads_comuna_tiers";

/** Precio mensual del exclusivo por comuna según sus visitas al mes. */
export type ComunaTiers = { high: number; mid: number; low: number; highFrom: number; midFrom: number };
const DEFAULT_TIERS: ComunaTiers = { high: 20_000, mid: 15_000, low: 10_000, highFrom: 1_500, midFrom: 700 };

let plansCache: { at: number; plans: AdPlan[]; tiers: ComunaTiers } | null = null;

export function invalidatePlansCache() {
  plansCache = null;
}

/** Planes con los precios que el equipo haya cambiado en el panel. */
export async function getPlans(): Promise<{ plans: AdPlan[]; tiers: ComunaTiers }> {
  if (plansCache && Date.now() - plansCache.at < 60_000) return plansCache;
  const rows = await prisma.platformConfig.findMany({ where: { key: { in: [PRICES_KEY, COMUNA_TIERS_KEY] } } });
  const get = (k: string) => {
    try {
      return JSON.parse(rows.find((r) => r.key === k)?.value || "null");
    } catch {
      return null;
    }
  };
  const prices = (get(PRICES_KEY) || {}) as Partial<Record<PlanCode, number>>;
  const tiers = { ...DEFAULT_TIERS, ...((get(COMUNA_TIERS_KEY) || {}) as Partial<ComunaTiers>) };
  const plans = DEFAULT_PLANS.map((p) => {
    const custom = Number(prices[p.code]);
    return { ...p, priceClp: Number.isInteger(custom) && custom >= 1000 ? custom : p.priceClp };
  });
  plansCache = { at: Date.now(), plans, tiers };
  return plansCache;
}

export async function savePlanPrices(prices: Partial<Record<PlanCode, number>>, tiers?: Partial<ComunaTiers>) {
  const writes = [{ key: PRICES_KEY, value: JSON.stringify(prices) }];
  if (tiers) writes.push({ key: COMUNA_TIERS_KEY, value: JSON.stringify(tiers) });
  await prisma.$transaction(
    writes.map((w) =>
      prisma.platformConfig.upsert({ where: { key: w.key }, create: w, update: { value: w.value } }),
    ),
  );
  invalidatePlansCache();
}

export function comunaPrice(views: number, tiers: ComunaTiers): number {
  if (views >= tiers.highFrom) return tiers.high;
  if (views >= tiers.midFrom) return tiers.mid;
  return tiers.low;
}

export function unitDays(unit: PlanUnit) {
  return unit === "semana" ? 7 : 30;
}

/* ── Inventario: visitas reales ─────────────────────────────────────────
 * El tráfico viene creciendo rápido: el promedio de 30 días se queda corto.
 * Para las vistas se usa el ritmo de los últimos 7 días llevado a un mes (o
 * el de 30 días, si es mayor). Los tramos de precio por comuna siguen con
 * los 30 días, para que el precio no salte con una semana buena. */

export type Inventory = {
  /** Páginas vistas al mes por sección. */
  listados: number;
  fichas: number;
  home: number;
  /** Personas distintas al mes. */
  personas: number;
  /** Contactos por WhatsApp/teléfono al mes (personas distintas). */
  contactos: number;
  /** % de páginas vistas desde un teléfono. */
  movilPct: number;
  /** Visitas al mes a /escorts/{comuna} (y masajistas, hombres, trans), al ritmo actual. */
  comunas: Record<string, number>;
  /** Las mismas visitas en los últimos 30 días: definen el tramo de precio. */
  comunasPrecio: Record<string, number>;
  updatedAt: string;
};

let inventoryCache: { at: number; value: Inventory } | null = null;
let inventoryInflight: Promise<Inventory> | null = null;
const INVENTORY_TTL = 6 * 60 * 60 * 1000;

const LISTING_RE = "^/(escorts|masajistas|hombres|trans|profesionales|services)(/|$)";
const PROFILE_RE = "^/(escort|masajista|profesional|profile|perfil)/";
/* Grupo no capturante en la sección: substring() devuelve el primer grupo, que debe ser la comuna. */
const COMUNA_RE = "^/(?:escorts|masajistas|hombres|trans)/([a-z0-9-]+)$";

async function computeInventory(): Promise<Inventory> {
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const since7 = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const [sections, comunas, contactos] = await Promise.all([
    prisma.$queryRaw<{ listados: bigint; fichas: bigint; home: bigint; listados7: bigint; fichas7: bigint; home7: bigint; personas: bigint; total: bigint; movil: bigint }[]>`
      SELECT
        count(*) FILTER (WHERE pv."path" ~ ${LISTING_RE}) AS listados,
        count(*) FILTER (WHERE pv."path" ~ ${PROFILE_RE}) AS fichas,
        count(*) FILTER (WHERE pv."path" = '/') AS home,
        count(*) FILTER (WHERE pv."createdAt" >= ${since7} AND pv."path" ~ ${LISTING_RE}) AS listados7,
        count(*) FILTER (WHERE pv."createdAt" >= ${since7} AND pv."path" ~ ${PROFILE_RE}) AS fichas7,
        count(*) FILTER (WHERE pv."createdAt" >= ${since7} AND pv."path" = '/') AS home7,
        count(DISTINCT pv."visitorId") AS personas,
        count(*) AS total,
        count(*) FILTER (WHERE pv."device" = 'mobile') AS movil
      FROM "PageView" pv
      WHERE pv."createdAt" >= ${since} AND ${realPageViewSql("pv")}`,
    prisma.$queryRaw<{ slug: string; views: bigint; views7: bigint }[]>`
      SELECT substring(pv."path" from ${COMUNA_RE}) AS slug, count(*) AS views,
        count(*) FILTER (WHERE pv."createdAt" >= ${since7}) AS views7
      FROM "PageView" pv
      WHERE pv."createdAt" >= ${since} AND pv."path" ~ ${COMUNA_RE} AND ${realPageViewSql("pv")}
      GROUP BY 1`,
    prisma.$queryRaw<{ n: bigint }[]>`
      SELECT count(DISTINCT coalesce(ua."visitorId", ua."userId"::text)) AS n
      FROM "UserAction" ua
      WHERE ua."createdAt" >= ${since} AND ua."action" IN ('whatsapp_click', 'phone_click')`.catch(() => [{ n: BigInt(0) }]),
  ]);
  const s = sections[0];
  /** Al mes, al ritmo de la última semana (o el de 30 días si es mayor). */
  const pace = (n30: unknown, n7: unknown) => Math.max(Number(n30 ?? 0), Math.round((Number(n7 ?? 0) * 30) / 7));
  const bySlug: Record<string, number> = {};
  const bySlug30: Record<string, number> = {};
  for (const r of comunas) {
    if (!r.slug) continue;
    bySlug[r.slug] = (bySlug[r.slug] || 0) + pace(r.views, r.views7);
    bySlug30[r.slug] = (bySlug30[r.slug] || 0) + Number(r.views);
  }
  return {
    listados: pace(s?.listados, s?.listados7),
    fichas: pace(s?.fichas, s?.fichas7),
    home: pace(s?.home, s?.home7),
    personas: Number(s?.personas ?? 0),
    contactos: Number(contactos[0]?.n ?? 0),
    movilPct: Number(s?.total) ? Math.round((Number(s?.movil) / Number(s?.total)) * 100) : 0,
    comunas: bySlug,
    comunasPrecio: bySlug30,
    updatedAt: new Date().toISOString(),
  };
}

/** Inventario con caché de 6 h (la consulta recorre 30 días de visitas). */
export async function getInventory(): Promise<Inventory> {
  if (inventoryCache && Date.now() - inventoryCache.at < INVENTORY_TTL) return inventoryCache.value;
  if (!inventoryInflight) {
    inventoryInflight = computeInventory()
      .then((value) => {
        inventoryCache = { at: Date.now(), value };
        return value;
      })
      .catch((err) => {
        console.error("[ads] inventario no disponible", err?.message || err);
        if (inventoryCache) return inventoryCache.value;
        return { listados: 0, fichas: 0, home: 0, personas: 0, contactos: 0, movilPct: 0, comunas: {}, comunasPrecio: {}, updatedAt: new Date().toISOString() };
      })
      .finally(() => {
        inventoryInflight = null;
      });
  }
  return inventoryInflight;
}

/* ── Simulación de vistas y clicks ─────────────────────────────────────── */

/**
 * Parte de las páginas vistas en que el espacio llega a verse en pantalla.
 * En los listados el anuncio va tras el perfil 8 (no todos bajan tanto); en
 * la ficha va bajo las fotos. Son supuestos conservadores, no mediciones.
 */
const SEEN_FACTOR: Record<DirectSlot, number> = { listing: 0.5, profile: 0.6, homeFeed: 0.7, homeCamsMobile: 0.5 };
/** Rango de clicks por vista que se usa en la simulación (0,3 % a 1 %). */
export const CTR_RANGE = { low: 0.003, high: 0.01 };

export type Estimate = { views: number; clicksLow: number; clicksHigh: number; days: number };

/** Vistas y clicks esperados para un plan en `days` días, siendo el único anunciante del espacio. */
export function estimate(plan: AdPlan, inv: Inventory, days: number, zones: string[] = []): Estimate {
  const perDay = (monthly: number) => monthly / 30;
  let views = 0;
  for (const slot of plan.slots) {
    let base = 0;
    if (slot === "listing") {
      base = plan.needsZone ? zones.reduce((sum, z) => sum + (inv.comunas[z] || 0), 0) : inv.listados;
    } else if (slot === "profile") base = inv.fichas;
    else base = inv.home;
    views += perDay(base) * SEEN_FACTOR[slot] * days;
  }
  views = Math.round(views);
  return {
    views,
    clicksLow: Math.round(views * CTR_RANGE.low),
    clicksHigh: Math.round(views * CTR_RANGE.high),
    days,
  };
}

/* ── Cupos ──────────────────────────────────────────────────────────────── */

/** Campañas que ocupan cupo: aprobadas esperando pago o activas sin terminar. */
export function occupyingWhere(now = new Date()): Prisma.AdCampaignWhereInput {
  return {
    OR: [
      { status: "AWAITING_PAYMENT" },
      { status: { in: ["ACTIVE", "PAUSED"] }, endsAt: { gt: now } },
    ],
  };
}

/**
 * ¿Hay cupo para este plan (y estas comunas)? Devuelve el motivo si no lo hay.
 * `excludeId` deja fuera a la propia campaña (al aprobarla o pagarla).
 */
export async function checkCapacity(plan: AdPlan, zones: string[], excludeId?: string): Promise<string | null> {
  const now = new Date();
  const others = await prisma.adCampaign.findMany({
    where: { ...occupyingWhere(now), planCode: plan.code, ...(excludeId ? { id: { not: excludeId } } : {}) },
    select: { zones: true, endsAt: true, status: true },
  });
  if (plan.needsZone) {
    const taken = zones.filter((z) => others.some((o) => o.zones.includes(z)));
    if (taken.length) return `Ya hay un anunciante exclusivo en: ${taken.join(", ")}.`;
    return null;
  }
  if (others.length >= plan.maxConcurrent) {
    const next = others.map((o) => o.endsAt).filter(Boolean).sort((a, b) => a!.getTime() - b!.getTime())[0];
    return next
      ? `No quedan cupos en este plan. Se libera uno el ${next.toLocaleDateString("es-CL", { day: "numeric", month: "long" })}.`
      : "No quedan cupos en este plan por ahora.";
  }
  return null;
}

/** Comunas con exclusivo ocupado (para mostrarlas como no disponibles). */
export async function takenComunas(): Promise<string[]> {
  const rows = await prisma.adCampaign.findMany({
    where: { ...occupyingWhere(), planCode: "COMUNA" },
    select: { zones: true },
  });
  return [...new Set(rows.flatMap((r) => r.zones))];
}

/** Cupos usados por plan (sin COMUNA). */
export async function usedSlots(): Promise<Record<string, number>> {
  const rows = await prisma.adCampaign.groupBy({
    by: ["planCode"],
    where: occupyingWhere(),
    _count: { _all: true },
  });
  return Object.fromEntries(rows.map((r) => [r.planCode, r._count._all]));
}

/* ── Precio de una campaña ─────────────────────────────────────────────── */

export async function quote(
  planCode: string,
  units: number,
  zones: string[],
): Promise<{ plan: AdPlan; priceClp: number; days: number } | { error: string }> {
  const { plans, tiers } = await getPlans();
  const plan = plans.find((p) => p.code === planCode);
  if (!plan) return { error: "Plan no válido." };
  if (!Number.isInteger(units) || units < 1 || units > plan.maxUnits) {
    return { error: `La duración debe ser de 1 a ${plan.maxUnits} ${plan.unit === "semana" ? "semanas" : "meses"}.` };
  }
  if (plan.needsZone && zones.length === 0) return { error: "Elige al menos una comuna." };
  if (plan.needsZone && zones.length > 5) return { error: "Máximo 5 comunas por campaña." };
  let perUnit = plan.priceClp;
  if (plan.needsZone) {
    const inv = await getInventory();
    perUnit = zones.reduce((sum, z) => sum + comunaPrice(inv.comunasPrecio[z] || 0, tiers), 0);
  }
  return { plan, priceClp: perUnit * units, days: unitDays(plan.unit) * units };
}

/* ── Estándares del banner ─────────────────────────────────────────────── */

export const BANNER_RULES = {
  minWidth: 600,
  minHeight: 500,
  /** Proporción 6:5 (300x250), con un margen de ±8 %. */
  ratio: 1.2,
  ratioTolerance: 0.08,
  maxBytes: 3 * 1024 * 1024,
  mimes: ["image/jpeg", "image/png", "image/webp"],
  /** Tamaño final en que se guarda (WebP). */
  outWidth: 1200,
  outHeight: 1000,
};

/** Fecha de hoy en Chile (para los totales por día). */
export function chileDay(d = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(d);
}

export const ZONE_RE = /^[a-z0-9-]{2,40}$/;
