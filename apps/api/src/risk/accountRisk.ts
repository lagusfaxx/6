/**
 * Detección de cuentas falsas o creadas en serie.
 *
 * Cada cuenta deja "señales" (navegador + hash de la IP) al registrarse, al
 * iniciar sesión y en sus visitas con sesión. Con eso y con los datos de la
 * ficha se calcula un puntaje de riesgo (0–100) para los perfiles nuevos:
 *
 *  - Mismo aparato que otro perfil ............ +40 (dos o más: 100)
 *  - Misma conexión (IP) que otro perfil nuevo  +15
 *  - Correo con el mismo patrón que otros ...... +30 (ej. "…cid…@gmail")
 *  - Texto de la bio copiado de otro perfil .... +20
 *  - Fecha de nacimiento ≈ fecha de registro ... +15 (la que deja el selector)
 *
 * Con 60 o más el perfil se MARCA como sospechoso: sigue publicado, pero
 * avisa a los admins y aparece en /admin/riesgo con el motivo y las cuentas
 * vinculadas. Nada se oculta solo: RETENER (ocultarlo, pedirle verificación
 * facial y mandarle el correo y el enlace por WhatsApp) lo decide el equipo
 * con `holdAccount`.
 * Se libera cuando pasa la verificación facial o el equipo lo aprueba.
 *
 * La IP nunca se guarda: sólo un HMAC con la clave de sesión del servidor.
 * Nada de esto bloquea el registro ni oculta perfiles por sí solo: detecta
 * y avisa, y el equipo decide. Ningún error de aquí rompe un registro o una
 * visita.
 */
import crypto from "node:crypto";
import type { Request } from "express";
// El cliente con middlewares (retención, historial): no el de lib/prisma.
import { prisma } from "../db";
import { config } from "../config";
import { emitAdminEvent } from "../lib/adminEvents";
import { sendAccountHoldEmail } from "../lib/notificationEmail";
import { isWhatsAppConfigured, logDelivery, normalizePhoneForWhatsApp, sendWhatsAppNotification } from "../notifications/whatsapp";
import { createFaceVerificationLink } from "../verification/faceVerification";

/** Desde este puntaje el perfil se marca como sospechoso (aviso al equipo, no se oculta). */
export const RISK_FLAG_SCORE = 60;
/** Con este número de otros perfiles en el mismo aparato, el puntaje sube a 100 (sólo aviso). */
export const MAX_PROFILES_PER_DEVICE = 2;
/** Sólo se evalúan cuentas recientes: las antiguas ya pasaron por el equipo. */
const EVALUATE_DAYS = 14;
/** Ventana para cruzar aparatos con las visitas ya registradas (PageView). */
const PAGEVIEW_LOOKBACK_DAYS = 60;
const RISK_PROFILE_TYPES = ["PROFESSIONAL", "CREATOR"] as const;

type SignalKind = "register" | "login" | "visit";

/* ── Lectura de la petición ─────────────────────────────────────────────── */

const VID_RE = /^[A-Za-z0-9-]{8,64}$/;

export function cleanVisitorId(v: unknown): string | null {
  return typeof v === "string" && VID_RE.test(v) ? v : null;
}

/** Id del navegador que manda la web en las llamadas de /auth (cabecera). */
export function visitorIdFromRequest(req: Request, bodyValue?: unknown): string | null {
  return cleanVisitorId(req.headers["x-uzeed-vid"]) || cleanVisitorId(bodyValue);
}

function clientIp(req: Request): string | null {
  const cf = req.headers["cf-connecting-ip"];
  if (typeof cf === "string" && cf.trim()) return cf.trim();
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.trim()) return fwd.split(",")[0].trim();
  return req.ip || null;
}

export function hashIp(ip: string | null): string | null {
  if (!ip) return null;
  return crypto.createHmac("sha256", `${config.sessionSecret}:account-ip`).update(ip).digest("hex").slice(0, 32);
}

/* ── Registro de señales ────────────────────────────────────────────────── */

/* Las visitas llegan por cada página: se recuerda lo ya guardado para no ir
   a la base cada vez (el tope evita que la memoria crezca sin límite). */
const seen = new Map<string, number>();
const SEEN_MAX = 20_000;
const SEEN_TTL_MS = 6 * 60 * 60 * 1000;

function alreadySeen(key: string): boolean {
  const now = Date.now();
  const at = seen.get(key);
  if (at && now - at < SEEN_TTL_MS) return true;
  if (seen.size >= SEEN_MAX) seen.clear();
  seen.set(key, now);
  return false;
}

const metaCache = new Map<string, { profileType: string; createdAt: Date; at: number } | null>();
async function userMeta(userId: string) {
  const hit = metaCache.get(userId);
  if (hit && Date.now() - hit.at < SEEN_TTL_MS) return hit;
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { profileType: true, createdAt: true } });
  if (metaCache.size >= SEEN_MAX) metaCache.clear();
  const v = u ? { profileType: String(u.profileType), createdAt: u.createdAt, at: Date.now() } : null;
  metaCache.set(userId, v);
  return v;
}

/**
 * Guarda desde qué navegador/IP se usó la cuenta y, si es una combinación
 * nueva, recalcula su riesgo. Nunca lanza.
 */
export async function recordAccountSignal(
  req: Request,
  userId: string,
  kind: SignalKind,
  opts: { visitorId?: string | null } = {},
): Promise<RiskResult | null> {
  try {
    // Sólo perfiles (no clientes). En visitas, sólo cuentas recientes: es
    // cuando se evalúan, y así la tabla no crece con cada cambio de IP.
    const meta = await userMeta(userId);
    if (!meta || !(RISK_PROFILE_TYPES as readonly string[]).includes(meta.profileType)) return null;
    if (kind === "visit" && Date.now() - meta.createdAt.getTime() > EVALUATE_DAYS * 86400_000) return null;

    const visitorId = opts.visitorId !== undefined ? opts.visitorId : visitorIdFromRequest(req);
    const ipHash = hashIp(clientIp(req));
    if (!visitorId && !ipHash) return null;
    const key = `${userId}|${visitorId || ""}|${ipHash || ""}`;
    if (kind === "visit" && alreadySeen(key)) return null;

    const exists = await prisma.accountSignal.findFirst({
      where: { userId, visitorId: visitorId ?? null, ipHash: ipHash ?? null },
      select: { id: true },
    });
    if (exists && kind === "visit") return null;
    if (!exists || kind !== "visit") {
      const ua = req.headers["user-agent"];
      await prisma.accountSignal.create({
        data: { userId, kind, visitorId, ipHash, userAgent: typeof ua === "string" ? ua.slice(0, 300) : null },
      });
    }
    return await evaluateAccountRisk(userId);
  } catch (err) {
    console.error("[risk] signal failed", { userId, kind, error: (err as Error)?.message || err });
    return null;
  }
}

/* ── Cuentas vinculadas ─────────────────────────────────────────────────── */

export type LinkedAccount = {
  id: string;
  username: string;
  displayName: string | null;
  city: string | null;
  profileType: string;
  isActive: boolean;
  riskHoldAt: Date | null;
  createdAt: Date;
  via: Array<"aparato" | "conexion" | "correo" | "texto">;
};

/** Aparatos (visitorId) que usó una cuenta: señales propias + visitas con sesión. */
async function visitorIdsOf(userId: string): Promise<string[]> {
  const rows = await prisma.accountSignal.findMany({
    where: { userId, visitorId: { not: null } },
    select: { visitorId: true },
    distinct: ["visitorId"],
    take: 50,
  });
  return rows.map((r) => r.visitorId!).filter(Boolean);
}

/** Aparatos que usa el equipo (admins): no cuentan como vínculo. */
async function teamVisitorIds(vids: string[]): Promise<Set<string>> {
  if (!vids.length) return new Set();
  const team = await prisma.user.findMany({ where: { role: { in: ["ADMIN", "MODERATOR"] } }, select: { id: true }, take: 100 });
  if (!team.length) return new Set();
  const since = new Date(Date.now() - PAGEVIEW_LOOKBACK_DAYS * 86400_000);
  const rows = await prisma.pageView.findMany({
    where: { visitorId: { in: vids }, userId: { in: team.map((t) => t.id) }, createdAt: { gte: since } },
    select: { visitorId: true },
    distinct: ["visitorId"],
  });
  return new Set(rows.map((r) => r.visitorId!));
}

/** Otras cuentas (cualquier tipo) que usaron alguno de estos aparatos. */
async function usersOnDevices(vids: string[], excludeUserId: string | null): Promise<Set<string>> {
  const ids = new Set<string>();
  if (!vids.length) return ids;
  const since = new Date(Date.now() - PAGEVIEW_LOOKBACK_DAYS * 86400_000);
  const [signals, views] = await Promise.all([
    prisma.accountSignal.findMany({
      where: { visitorId: { in: vids } },
      select: { userId: true },
      distinct: ["userId"],
      take: 200,
    }),
    // Las visitas anteriores a este sistema también sirven (índice visitorId).
    prisma.pageView.findMany({
      where: { visitorId: { in: vids }, userId: { not: null }, createdAt: { gte: since } },
      select: { userId: true },
      distinct: ["userId"],
      take: 200,
    }),
  ]);
  for (const r of [...signals, ...views]) if (r.userId && r.userId !== excludeUserId) ids.add(r.userId);
  return ids;
}

const LINK_USER_SELECT = {
  id: true,
  username: true,
  displayName: true,
  city: true,
  profileType: true,
  isActive: true,
  riskHoldAt: true,
  createdAt: true,
  role: true,
  deletedAt: true,
} as const;

/** Perfiles (profesional/creadora, no borrados, no del equipo) de estos ids. */
async function profilesAmong(ids: Iterable<string>) {
  const list = [...ids];
  if (!list.length) return [];
  return prisma.user.findMany({
    where: { id: { in: list }, deletedAt: null, role: "USER", profileType: { in: [...RISK_PROFILE_TYPES] } },
    select: LINK_USER_SELECT,
  });
}

/* ── Texto y correo ─────────────────────────────────────────────────────── */

function normText(s: string | null | undefined): string[] {
  return (s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9ñ ]+/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

function shingles(words: string[], n = 4): Set<string> {
  const out = new Set<string>();
  for (let i = 0; i + n <= words.length; i++) out.add(words.slice(i, i + n).join(" "));
  return out;
}

function lettersOnly(s: string | null | undefined): string {
  return (s || "").toLowerCase().normalize("NFD").replace(/[^a-z]/g, "");
}

/* Pedazos de correo que muchas personas usan sin tener relación. */
const EMAIL_STOP = new Set([
  "hot", "sex", "sexy", "xxx", "love", "baby", "bby", "chica", "chile", "girl", "the", "real", "oficial",
  "official", "escort", "escorts", "vip", "contacto", "mail", "gmail", "com", "kiss", "cute", "angel",
  "linda", "rica", "dulce", "princesa", "morena", "rubia", "latina", "uzeed", "nena", "bebe", "amor",
]);

/* Apellidos muy comunes en Chile: compartirlos no dice nada. */
const COMMON_SURNAMES = new RegExp(
  [
    "gonzalez", "munoz", "rojas", "diaz", "perez", "soto", "contreras", "silva", "martinez", "sepulveda", "morales",
    "rodriguez", "lopez", "fuentes", "hernandez", "torres", "araya", "flores", "espinoza", "valenzuela", "castillo",
    "tapia", "reyes", "gutierrez", "castro", "pizarro", "alvarez", "vasquez", "sanchez", "fernandez", "ramirez",
    "carrasco", "gomez", "cortes", "herrera", "nunez", "jara", "vergara", "rivera", "figueroa", "riquelme", "garcia",
    "miranda", "bravo", "vera", "molina", "vega", "campos", "sandoval", "olivares", "orellana", "zuniga", "salazar",
    "rubio", "medina", "aguilera", "navarro", "henriquez", "cardenas", "parra", "saavedra", "leiva", "fuentealba",
  ].join("|"),
  "g",
);

/**
 * Pedazos del correo (3–8 letras) que no salen del nombre de la propia
 * cuenta ni de un apellido común: "denissecid36" con nombre Denisse deja
 * "cid", "ecid", "sec"...
 */
function emailFragments(email: string, name: string): Set<string> {
  const pieces = lettersOnly(email.split("@")[0]).replace(COMMON_SURNAMES, "-").split("-");
  const out = new Set<string>();
  for (const local of pieces) {
    for (let len = 3; len <= Math.min(8, local.length); len++) {
      for (let i = 0; i + len <= local.length; i++) {
        const frag = local.slice(i, i + len);
        if (EMAIL_STOP.has(frag) || name.includes(frag)) continue;
        out.add(frag);
      }
    }
  }
  return out;
}

/* ── Puntaje ────────────────────────────────────────────────────────────── */

export type RiskResult = {
  score: number;
  reasons: string[];
  /** Retenida (oculta y obligada a verificarse): sólo la pone el equipo. */
  held: boolean;
  /** Puntaje sobre el umbral: aparece en /admin/riesgo para revisar. */
  flagged: boolean;
  newlyFlagged: boolean;
  linked: LinkedAccount[];
};

function dayOfYear(d: Date): number {
  const start = Date.UTC(d.getUTCFullYear(), 0, 1);
  return Math.floor((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - start) / 86400_000);
}

/** Días entre el cumpleaños y el registro (cumpleaños antes = negativo), circular. */
function birthdayOffset(birth: Date, created: Date): number {
  let diff = dayOfYear(birth) - dayOfYear(created);
  if (diff > 182) diff -= 365;
  if (diff < -182) diff += 365;
  return diff;
}

const at = (u: { username: string }) => `@${u.username}`;

/**
 * Calcula (y guarda) el riesgo de una cuenta. Retiene el perfil si pasa el
 * umbral. `persist: false` sólo calcula (para el panel).
 */
export async function evaluateAccountRisk(userId: string, opts: { persist?: boolean } = {}): Promise<RiskResult | null> {
  const persist = opts.persist !== false;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      username: true,
      displayName: true,
      email: true,
      bio: true,
      serviceDescription: true,
      birthdate: true,
      city: true,
      createdAt: true,
      profileType: true,
      role: true,
      deletedAt: true,
      adminManaged: true,
      signupSource: true,
      isActive: true,
      riskHoldAt: true,
      riskReviewedAt: true,
      riskScore: true,
    },
  });
  if (!user || user.deletedAt || user.role !== "USER") return null;
  if (!(RISK_PROFILE_TYPES as readonly string[]).includes(user.profileType)) return null;
  // Cuentas que crea o maneja el equipo no se evalúan.
  if (user.adminManaged || user.signupSource === "admin") return null;
  const recent = Date.now() - user.createdAt.getTime() < EVALUATE_DAYS * 86400_000;
  if (persist && (!recent || user.riskReviewedAt)) return null;

  let score = 0;
  const reasons: string[] = [];
  const links = new Map<string, LinkedAccount>();
  const addLink = (u: Awaited<ReturnType<typeof profilesAmong>>[number], via: LinkedAccount["via"][number]) => {
    const cur = links.get(u.id);
    if (cur) {
      if (!cur.via.includes(via)) cur.via.push(via);
      return;
    }
    links.set(u.id, {
      id: u.id,
      username: u.username,
      displayName: u.displayName,
      city: u.city,
      profileType: u.profileType,
      isActive: u.isActive,
      riskHoldAt: u.riskHoldAt,
      createdAt: u.createdAt,
      via: [via],
    });
  };

  // 1) Mismo aparato.
  const vids = await visitorIdsOf(user.id);
  const team = await teamVisitorIds(vids);
  const ownVids = vids.filter((v) => !team.has(v));
  const sameDevice = await profilesAmong(await usersOnDevices(ownVids, user.id));
  sameDevice.forEach((u) => addLink(u, "aparato"));
  let forceHold = false;
  if (sameDevice.length) {
    const cities = [...new Set([user.city, ...sameDevice.map((u) => u.city)].filter(Boolean))];
    const where = cities.length > 1 ? ` (ciudades: ${cities.join(", ")})` : "";
    reasons.push(`Mismo aparato que ${sameDevice.map(at).join(", ")}${where}`);
    score += 40;
    if (sameDevice.length >= MAX_PROFILES_PER_DEVICE) {
      forceHold = true;
      reasons.push(`Más de ${MAX_PROFILES_PER_DEVICE} perfiles desde un mismo aparato`);
    }
  }

  // 2) Misma conexión (IP) que otros perfiles nuevos, en pocos días.
  const ipRows = await prisma.accountSignal.findMany({
    where: { userId: user.id, ipHash: { not: null } },
    select: { ipHash: true },
    distinct: ["ipHash"],
    take: 30,
  });
  if (ipRows.length) {
    const since = new Date(Date.now() - 3 * 86400_000);
    const other = await prisma.accountSignal.findMany({
      where: { ipHash: { in: ipRows.map((r) => r.ipHash!) }, userId: { not: user.id }, createdAt: { gte: since } },
      select: { userId: true },
      distinct: ["userId"],
      take: 50,
    });
    const newer = (await profilesAmong(other.map((o) => o.userId))).filter(
      (u) => Date.now() - u.createdAt.getTime() < 7 * 86400_000 && !sameDevice.some((d) => d.id === u.id),
    );
    if (newer.length) {
      newer.forEach((u) => addLink(u, "conexion"));
      reasons.push(`Misma conexión que ${newer.map(at).join(", ")}`);
      score += 15;
    }
  }

  // Perfiles nuevos para comparar correo y texto (últimos 30 días).
  const peers = await prisma.user.findMany({
    where: {
      id: { not: user.id },
      deletedAt: null,
      role: "USER",
      profileType: { in: [...RISK_PROFILE_TYPES] },
      createdAt: { gte: new Date(Date.now() - 30 * 86400_000) },
    },
    select: { ...LINK_USER_SELECT, email: true, bio: true },
    take: 2000,
  });

  // 3) Correo con el mismo patrón que otros perfiles nuevos.
  const ownName = lettersOnly(`${user.displayName || ""}${user.username}`);
  const frags = emailFragments(user.email, ownName);
  if (frags.size) {
    const hits = new Map<string, typeof peers>();
    for (const p of peers) {
      const pLocal = lettersOnly(p.email.split("@")[0]);
      const pName = lettersOnly(`${p.displayName || ""}${p.username}`);
      for (const f of frags) {
        if (pLocal.includes(f) && !pName.includes(f)) {
          const arr = hits.get(f) || [];
          arr.push(p);
          hits.set(f, arr);
        }
      }
    }
    // El pedazo más largo que comparten al menos dos perfiles más.
    let best: [string, typeof peers] | null = null;
    for (const [f, arr] of hits) {
      if (arr.length < 2) continue;
      if (!best || f.length > best[0].length || (f.length === best[0].length && arr.length > best[1].length)) best = [f, arr];
    }
    if (best) {
      best[1].forEach((u) => addLink(u, "correo"));
      reasons.push(`Correo con el mismo patrón "${best[0]}" que ${best[1].slice(0, 6).map(at).join(", ")}`);
      score += 30;
    }
  }

  // 4) Bio copiada de otro perfil nuevo.
  const ownShingles = shingles(normText(`${user.bio || ""} ${user.serviceDescription || ""}`));
  if (ownShingles.size >= 2) {
    const copied = peers.filter((p) => {
      let shared = 0;
      for (const s of shingles(normText(p.bio))) if (ownShingles.has(s) && ++shared >= 2) return true;
      return false;
    });
    if (copied.length) {
      copied.forEach((u) => addLink(u, "texto"));
      reasons.push(`Texto de la ficha casi igual al de ${copied.slice(0, 6).map(at).join(", ")}`);
      score += 20;
    }
  }

  // 5) Fecha de nacimiento pegada a la de registro (la que deja el selector).
  if (user.birthdate) {
    const off = birthdayOffset(user.birthdate, user.createdAt);
    if (off >= -10 && off <= 3) {
      reasons.push("Fecha de nacimiento casi igual a la fecha de registro");
      score += 15;
    }
  }

  score = forceHold ? 100 : Math.min(100, score);
  const flagged = score >= RISK_FLAG_SCORE;
  const linked = [...links.values()].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  // Sólo avisa: el perfil sigue publicado. Retenerlo lo decide el equipo
  // en /admin/riesgo (un puntaje alto también puede ser una persona real).
  const newlyFlagged = flagged && (user.riskScore ?? 0) < RISK_FLAG_SCORE;

  if (persist) {
    await prisma.user.update({ where: { id: user.id }, data: { riskScore: score, riskReasons: reasons } });
    if (newlyFlagged) {
      await prisma.adminUserNote
        .create({
          data: {
            userId: user.id,
            source: "riesgo",
            text: `Marcada como sospechosa (riesgo ${score}/100): ${reasons.join(". ")}. Sigue publicada hasta que el equipo decida.`,
          },
        })
        .catch(() => {});
      await emitAdminEvent({ type: "account_risk_flag", user: user.username, targetId: user.id }).catch(() => {});
    }
  }

  return { score, reasons, held: Boolean(user.riskHoldAt), flagged, newlyFlagged, linked };
}

/** Cuentas vinculadas a una cuenta (para el panel), sin guardar nada. */
export async function linkedAccounts(userId: string): Promise<RiskResult | null> {
  return evaluateAccountRisk(userId, { persist: false });
}

/* ── Retención y aviso a la cuenta ─────────────────────────────────────── */

/**
 * Avisa a la cuenta que quedó retenida: correo con el botón "Verificar ahora"
 * y notificación en la app. Al entrar, la web le muestra la pantalla de
 * verificación (ver /auth/me → accountHold). Nunca lanza.
 */
export async function notifyAccountHeld(userId: string): Promise<void> {
  try {
    const u = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, displayName: true, username: true } });
    if (!u) return;
    await sendAccountHoldEmail(u.email, u.displayName || u.username).catch((err) =>
      console.error("[risk] hold email failed", { userId, error: (err as Error)?.message || err }),
    );
    await prisma.notification
      .create({
        data: {
          userId,
          type: "ADMIN_MESSAGE",
          data: {
            title: "Verifica tu cuenta",
            body: "Tu cuenta fue marcada como sospechosa y tu perfil está oculto. Verifica tu identidad para reactivarla.",
            url: "/cuenta/verificar",
          },
        },
      })
      .catch(() => {});
    await sendHoldVerificationWhatsApp(userId);
  } catch (err) {
    console.error("[risk] notify hold failed", { userId, error: (err as Error)?.message || err });
  }
}

/**
 * Al retener una cuenta le llega por WhatsApp su enlace de verificación
 * facial, sin esperar a que alguien del equipo lo mande a mano. Va por la
 * plantilla aprobada (la Cloud API no deja mandar texto libre a un número que
 * no escribió antes). Si no tiene teléfono o falla, queda como antes: el
 * equipo lo manda desde Verificación o ella lo pide en /cuenta/verificar.
 */
async function sendHoldVerificationWhatsApp(userId: string): Promise<void> {
  if (!isWhatsAppConfigured()) return;
  const u = await prisma.user.findUnique({
    where: { id: userId },
    select: { phone: true, displayName: true, username: true, profileType: true },
  });
  const to = normalizePhoneForWhatsApp(u?.phone);
  if (!u || !to || !(RISK_PROFILE_TYPES as readonly string[]).includes(String(u.profileType))) return;

  const { created, url } = await createFaceVerificationLink(userId, null);
  // Corto a propósito: el texto de la plantilla se corta en 200 caracteres y
  // el enlace (~75) no puede quedar a medias.
  const long = `tu perfil está en revisión. Verifícalo con 3 fotos de tu cara (menos de 1 minuto) aquí: ${url} (es personal, vence en 48 h)`;
  const info = long.length <= 200 ? long : `tu perfil está en revisión. Verifícalo con 3 fotos de tu cara aquí: ${url}`;
  const result = await sendWhatsAppNotification(u.phone!, u.displayName || u.username, info).catch((err: any) => ({
    ok: false as const,
    error: String(err?.message || err),
  }));
  await logDelivery(prisma as any, { userId, channel: "WHATSAPP", type: "FACE_VERIFICATION_LINK", result });
  if (result.ok) {
    await prisma.faceVerification
      .update({ where: { id: created.id }, data: { sentAt: new Date(), sentTo: to } })
      .catch(() => {});
  } else {
    console.error("[risk] verification whatsapp failed", { userId, error: result.error });
  }
}

/**
 * Retención hecha por el equipo (panel). `reviewed`: el equipo ya la miró y
 * la considera sospechosa (no vuelve a la cola). Avisa a la cuenta sólo si
 * no estaba retenida antes. Devuelve si quedó retenida ahora.
 */
export async function holdAccount(userId: string, opts: { reason?: string; reviewed?: boolean } = {}): Promise<boolean> {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { riskHoldAt: true, riskReasons: true, role: true } });
  if (!u || u.role !== "USER") return false;
  const now = new Date();
  const reasons = opts.reason && !u.riskReasons.includes(opts.reason) ? [...u.riskReasons, opts.reason] : u.riskReasons;
  await prisma.user.update({
    where: { id: userId },
    data: {
      isActive: false,
      riskHoldAt: u.riskHoldAt ?? now,
      riskReasons: reasons,
      ...(opts.reviewed ? { riskReviewedAt: now } : {}),
    },
  });
  if (!u.riskHoldAt) await notifyAccountHeld(userId);
  return !u.riskHoldAt;
}

/** Respuesta para acciones bloqueadas mientras la cuenta está retenida. */
export const ACCOUNT_HOLD_ERROR = {
  error: "ACCOUNT_HOLD",
  message: "Tu cuenta está en revisión. Verifica tu identidad para volver a usarla.",
} as const;

/** ¿La cuenta está retenida por riesgo? (para cortar acciones como escribir). */
export async function isAccountHeld(userId: string): Promise<boolean> {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { riskHoldAt: true } }).catch(() => null);
  return Boolean(u?.riskHoldAt);
}
