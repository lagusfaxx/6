import { Router } from "express";
import rateLimit from "express-rate-limit";
import { prisma } from "../db";
import { requireAuth } from "../auth/middleware";
import { asyncHandler } from "../lib/asyncHandler";
import { isUUID } from "../lib/validators";
import { sendToUser } from "../realtime/sse";
import { ACCOUNT_HOLD_ERROR, isAccountHeld } from "../risk/accountRisk";
import { blockState } from "../messages/canMessage";
import {
  ASAP_TTL_MIN,
  REQUEST_PREFIX,
  SCHEDULED_TTL_MIN,
  chileToday,
  encounterView,
  finish,
  respondToRequest,
  sendRequestToProfessional,
} from "./service";

export const encountersRouter = Router();

const CLIENT_TYPES = new Set(["CLIENT", "VIEWER"]);
const MAX_PER_DAY = 3;

const createLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 5,
  message: { error: "TOO_MANY_REQUESTS", message: "Espera un momento antes de enviar otra solicitud." },
  standardHeaders: true,
  legacyHeaders: false,
});

/** Qué puede elegir el cliente en el formulario (según el perfil de ella). */
encountersRouter.get("/encounters/options/:userId", requireAuth, asyncHandler(async (req, res) => {
  const me = req.session.userId!;
  const other = req.params.userId;
  if (!isUUID(other)) return res.status(400).json({ error: "INVALID_TARGET_ID" });
  const [viewer, pro, pending] = await Promise.all([
    prisma.user.findUnique({ where: { id: me }, select: { profileType: true } }),
    prisma.user.findUnique({
      where: { id: other },
      select: { profileType: true, isActive: true, acceptsIncalls: true, acceptsOutcalls: true, phone: true },
    }),
    prisma.encounterRequest.findFirst({
      where: { clientId: me, professionalId: other, status: "PENDING", expiresAt: { gt: new Date() } },
      select: { id: true },
    }),
  ]);
  const enabled =
    Boolean(viewer && CLIENT_TYPES.has(String(viewer.profileType))) &&
    pro?.profileType === "PROFESSIONAL" &&
    Boolean(pro?.isActive) &&
    Boolean(pro?.phone);
  return res.json({
    enabled,
    pendingId: pending?.id ?? null,
    // null = no lo dijo en su perfil: se ofrecen ambas opciones.
    incall: pro?.acceptsIncalls !== false,
    outcall: pro?.acceptsOutcalls !== false,
    asapMinutes: ASAP_TTL_MIN,
    scheduledMinutes: SCHEDULED_TTL_MIN,
  });
}));

/** El cliente envía la solicitud desde el chat. */
encountersRouter.post("/encounters", requireAuth, createLimiter, asyncHandler(async (req, res) => {
  const me = req.session.userId!;
  if (await isAccountHeld(me)) return res.status(403).json(ACCOUNT_HOLD_ERROR);
  const professionalId = String(req.body?.professionalId || "");
  if (!isUUID(professionalId) || professionalId === me) return res.status(400).json({ error: "INVALID_TARGET_ID" });

  const [viewer, pro] = await Promise.all([
    prisma.user.findUnique({ where: { id: me }, select: { profileType: true, displayName: true, username: true, avatarUrl: true } }),
    prisma.user.findUnique({ where: { id: professionalId }, select: { profileType: true, isActive: true, phone: true } }),
  ]);
  if (!viewer || !CLIENT_TYPES.has(String(viewer.profileType))) {
    return res.status(403).json({ error: "ONLY_CLIENTS", message: "Sólo las cuentas de cliente pueden enviar solicitudes." });
  }
  if (!pro || pro.profileType !== "PROFESSIONAL" || !pro.isActive) {
    return res.status(400).json({ error: "NOT_PROFESSIONAL", message: "Este perfil no recibe solicitudes." });
  }
  if (!pro.phone) return res.status(400).json({ error: "NO_PHONE", message: "Este perfil no recibe solicitudes por ahora. Escríbele por el chat." });
  const block = await blockState(me, professionalId);
  if (block.iBlocked || block.theyBlocked) return res.status(403).json({ error: "CHAT_BLOCKED", message: "No puedes escribir en este chat." });

  // Datos
  const asap = req.body?.asap === true;
  let date: string | null = null;
  let time: string | null = null;
  if (!asap) {
    date = String(req.body?.date || "");
    time = String(req.body?.time || "");
    const allowedDates = [chileToday(), chileToday(1), chileToday(2), chileToday(3), chileToday(4), chileToday(5), chileToday(6)];
    if (!allowedDates.includes(date)) return res.status(400).json({ error: "INVALID_DATE", message: "Elige un día de esta semana." });
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return res.status(400).json({ error: "INVALID_TIME", message: "Elige una hora." });
  }
  const place = req.body?.place === "DOMICILIO" ? "DOMICILIO" : "SU_LUGAR";
  const comuna = place === "DOMICILIO" ? String(req.body?.comuna || "").replace(/\s+/g, " ").trim().slice(0, 60) || null : null;
  if (place === "DOMICILIO" && !comuna) return res.status(400).json({ error: "COMUNA_REQUIRED", message: "Indica tu comuna." });
  const comment = String(req.body?.comment || "").replace(/\s+/g, " ").trim().slice(0, 300) || null;

  // Límites: una pendiente por perfil y pocas por día.
  const pending = await prisma.encounterRequest.findFirst({
    where: { clientId: me, professionalId, status: "PENDING", expiresAt: { gt: new Date() } },
    select: { id: true },
  });
  if (pending) return res.status(409).json({ error: "ALREADY_PENDING", message: "Ya tienes una solicitud esperando respuesta." });
  const today = await prisma.encounterRequest.count({
    where: { clientId: me, createdAt: { gt: new Date(Date.now() - 24 * 60 * 60 * 1000) } },
  });
  if (today >= MAX_PER_DAY) {
    return res.status(429).json({ error: "DAILY_LIMIT", message: `Puedes enviar hasta ${MAX_PER_DAY} solicitudes por día.` });
  }

  const ttl = asap ? ASAP_TTL_MIN : SCHEDULED_TTL_MIN;
  const request = await prisma.encounterRequest.create({
    data: {
      clientId: me,
      professionalId,
      asap,
      date,
      time,
      place,
      comuna,
      comment,
      expiresAt: new Date(Date.now() + ttl * 60 * 1000),
    },
  });
  const message = await prisma.message.create({
    data: { fromId: me, toId: professionalId, body: `${REQUEST_PREFIX}${request.id}` },
  });

  // WhatsApp con botones; si no se pudo, el aviso genérico de "nueva solicitud".
  const sentByWhatsApp = await sendRequestToProfessional(request.id).catch(() => false);
  await prisma.notification
    .create({
      data: {
        userId: professionalId,
        type: "SERVICE_REQUEST_NEW",
        data: {
          title: "Nueva solicitud de encuentro",
          body: "Un cliente quiere agendar contigo. Acéptala o recházala.",
          url: `/chat/${me}`,
          tag: `encounter-${request.id}`,
          fromId: me,
          messageId: message.id,
          skipWhatsApp: sentByWhatsApp,
        },
      },
    })
    .catch((err) => console.error("[encounters] notify pro failed:", err?.message || err));

  const { profileType: _t, ...from } = viewer;
  sendToUser(professionalId, "message", { message, from: { id: me, ...from } });

  return res.json({ ok: true, message, encounter: await encounterView(request.id, me), whatsapp: sentByWhatsApp });
}));

/** Respuesta desde la app (si no usa WhatsApp). */
encountersRouter.post("/encounters/:id/:action(accept|reject)", requireAuth, asyncHandler(async (req, res) => {
  const me = req.session.userId!;
  const id = req.params.id;
  if (!isUUID(id)) return res.status(400).json({ error: "INVALID_ID" });
  const out = await respondToRequest(id, me, req.params.action === "accept", "APP");
  if (!out.ok) {
    const message =
      out.reason === "EXPIRED"
        ? "La solicitud ya venció."
        : out.reason === "NOT_PENDING"
          ? "Esta solicitud ya fue respondida."
          : "Solicitud no encontrada.";
    return res.status(out.reason === "NOT_FOUND" ? 404 : 409).json({ error: out.reason, message });
  }
  return res.json({ ok: true, encounter: await encounterView(id, me) });
}));

/** El cliente la retira mientras espera. */
encountersRouter.post("/encounters/:id/cancel", requireAuth, asyncHandler(async (req, res) => {
  const me = req.session.userId!;
  const id = req.params.id;
  if (!isUUID(id)) return res.status(400).json({ error: "INVALID_ID" });
  const r = await prisma.encounterRequest.findUnique({ where: { id }, select: { clientId: true, status: true } });
  if (!r || r.clientId !== me) return res.status(404).json({ error: "NOT_FOUND" });
  if (r.status !== "PENDING") return res.status(409).json({ error: "NOT_PENDING", message: "Esta solicitud ya fue respondida." });
  await finish(id, "CANCELLED", "APP");
  return res.json({ ok: true, encounter: await encounterView(id, me) });
}));
