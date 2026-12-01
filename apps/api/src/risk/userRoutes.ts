/**
 * Cuenta retenida por riesgo, vista por la propia cuenta: estado de su
 * verificación y botón "Verificar ahora", que le genera el enlace de
 * verificación facial (el mismo que el equipo manda por WhatsApp).
 */
import { Router } from "express";
import { prisma } from "../db";
import { requireAuth } from "../auth/middleware";
import { asyncHandler } from "../lib/asyncHandler";
import { createFaceVerificationLink } from "../verification/faceVerification";

export const riskUserRouter = Router();

/** Enlaces que puede pedir una cuenta por día (cada uno anula el anterior). */
const MAX_LINKS_PER_DAY = 6;

async function latestVerification(userId: string) {
  return prisma.faceVerification.findFirst({
    where: { userId },
    orderBy: { createdAt: "desc" },
    select: { status: true, submittedAt: true, reviewedAt: true, rejectReason: true, expiresAt: true },
  });
}

riskUserRouter.get(
  "/risk/me",
  requireAuth,
  asyncHandler(async (req, res) => {
    const userId = req.session.userId!;
    const u = await prisma.user.findUnique({ where: { id: userId }, select: { riskHoldAt: true } });
    const v = await latestVerification(userId);
    res.json({
      held: Boolean(u?.riskHoldAt),
      verification: v
        ? {
            status: v.status === "PENDING" && v.expiresAt.getTime() <= Date.now() ? "EXPIRED" : v.status,
            submittedAt: v.submittedAt,
            reviewedAt: v.reviewedAt,
            rejectReason: v.status === "REJECTED" ? v.rejectReason : null,
          }
        : null,
    });
  }),
);

riskUserRouter.post(
  "/risk/me/verify",
  requireAuth,
  asyncHandler(async (req, res) => {
    const userId = req.session.userId!;
    const u = await prisma.user.findUnique({ where: { id: userId }, select: { riskHoldAt: true } });
    if (!u?.riskHoldAt) return res.status(409).json({ error: "NOT_HELD", message: "Tu cuenta no necesita verificación." });

    const v = await latestVerification(userId);
    if (v?.status === "SUBMITTED") {
      return res.status(409).json({ error: "ALREADY_SUBMITTED", message: "Ya recibimos tus fotos, están en revisión." });
    }
    const today = await prisma.faceVerification.count({
      where: { userId, createdAt: { gte: new Date(Date.now() - 86400_000) } },
    });
    if (today >= MAX_LINKS_PER_DAY) {
      return res.status(429).json({ error: "TOO_MANY", message: "Pediste demasiados enlaces hoy. Intenta mañana o escríbenos." });
    }
    const { path } = await createFaceVerificationLink(userId, userId);
    res.status(201).json({ path });
  }),
);
