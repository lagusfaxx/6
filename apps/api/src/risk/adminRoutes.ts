/**
 * Panel de riesgo (/admin/riesgo): perfiles retenidos automáticamente y las
 * cuentas vinculadas de cualquier perfil.
 */
import { Router } from "express";
import { prisma } from "../db";
import { requireAdmin } from "../auth/middleware";
import { asyncHandler } from "../lib/asyncHandler";
import { holdAccount, linkedAccounts, RISK_FLAG_SCORE } from "./accountRisk";

export const riskAdminRouter = Router();
riskAdminRouter.use(requireAdmin);

const QUEUE_SELECT = {
  id: true,
  username: true,
  displayName: true,
  avatarUrl: true,
  city: true,
  profileType: true,
  isActive: true,
  isVerified: true,
  createdAt: true,
  riskScore: true,
  riskReasons: true,
  riskHoldAt: true,
  riskReviewedAt: true,
} as const;

/**
 * Cola: sospechosos sin revisar (puntaje alto, siguen publicados) y
 * retenidos esperando verificación. Con ?all=1, todos los perfiles nuevos
 * con algo de riesgo en 30 días, revisados o no.
 */
const PENDING_WHERE = {
  deletedAt: null,
  riskReviewedAt: null,
  OR: [{ riskScore: { gte: RISK_FLAG_SCORE } }, { riskHoldAt: { not: null } }],
};

riskAdminRouter.get(
  "/risk/queue",
  asyncHandler(async (req, res) => {
    const all = req.query.all === "1";
    const since = new Date(Date.now() - 30 * 86400_000);
    const users = await prisma.user.findMany({
      where: all ? { deletedAt: null, createdAt: { gte: since }, riskScore: { gte: 30 } } : PENDING_WHERE,
      orderBy: [{ riskScore: "desc" }, { createdAt: "desc" }],
      select: QUEUE_SELECT,
      take: 200,
    });
    const pending = await prisma.user.count({ where: PENDING_WHERE });
    res.json({ users, pending });
  }),
);

/** Cuentas vinculadas (mismo aparato, conexión, correo o texto) y el puntaje actual. */
riskAdminRouter.get(
  "/risk/users/:id/linked",
  asyncHandler(async (req, res) => {
    const result = await linkedAccounts(req.params.id);
    if (!result) return res.json({ score: 0, reasons: [], linked: [] });
    res.json({ score: result.score, reasons: result.reasons, linked: result.linked });
  }),
);

/**
 * Revisión del equipo:
 *  - "approve": es real → sale de la cola; si estaba retenida se libera y publica.
 *  - "block": se retiene (oculta, debe verificarse, le llega el correo).
 *  - "block_linked": lo mismo para ella y sus cuentas vinculadas por aparato o correo.
 */
riskAdminRouter.post(
  "/risk/users/:id/review",
  asyncHandler(async (req, res) => {
    const action = String(req.body?.action || "");
    const id = req.params.id;
    const adminId = req.session.userId!;
    const user = await prisma.user.findUnique({ where: { id }, select: { id: true, username: true, riskHoldAt: true } });
    if (!user) return res.status(404).json({ error: "NOT_FOUND" });
    const now = new Date();

    if (action === "approve") {
      // Sólo se publica si estaba retenida: si la profesional se había apagado
      // ella misma, se respeta.
      await prisma.user.update({
        where: { id },
        data: user.riskHoldAt ? { isActive: true, riskHoldAt: null, riskReviewedAt: now } : { riskReviewedAt: now },
      });
      await prisma.adminUserNote.create({
        data: { userId: id, authorId: adminId, source: "panel", text: user.riskHoldAt ? "Riesgo revisado: es real, liberada y publicada." : "Riesgo revisado: es real." },
      });
      return res.json({ ok: true, updated: [user.username] });
    }

    if (action === "block" || action === "block_linked") {
      const ids = [id];
      if (action === "block_linked") {
        const result = await linkedAccounts(id);
        for (const l of result?.linked || []) if (l.via.includes("aparato") || l.via.includes("correo")) ids.push(l.id);
      }
      const targets = await prisma.user.findMany({ where: { id: { in: ids }, role: "USER" }, select: { id: true, username: true } });
      // Quedan ocultas y, al entrar, se les pide verificarse (con correo).
      for (const t of targets) {
        await holdAccount(t.id, { reviewed: true, reason: "Retenida por el equipo" });
      }
      const names = targets.map((t) => `@${t.username}`).join(", ");
      await prisma.adminUserNote.createMany({
        data: targets.map((t) => ({
          userId: t.id,
          authorId: adminId,
          source: "panel",
          text:
            action === "block_linked"
              ? `Riesgo revisado: retenida junto con sus cuentas vinculadas (${names}).`
              : "Riesgo revisado: retenida, debe verificarse.",
        })),
      });
      return res.json({ ok: true, updated: targets.map((t) => t.username) });
    }

    return res.status(400).json({ error: "VALIDATION", message: "Acción inválida." });
  }),
);

/**
 * Retener una cuenta a mano por su usuario (o id): queda oculta y al entrar
 * se le pide la verificación facial (se le avisa por correo).
 */
riskAdminRouter.post(
  "/risk/hold",
  asyncHandler(async (req, res) => {
    const raw = String(req.body?.username || "").trim().replace(/^@/, "");
    if (!raw) return res.status(400).json({ error: "VALIDATION", message: "Escribe el usuario." });
    const user = await prisma.user.findFirst({
      where: { OR: [{ username: raw }, ...(/^[0-9a-f-]{36}$/i.test(raw) ? [{ id: raw }] : [])] },
      select: { id: true, username: true, role: true },
    });
    if (!user) return res.status(404).json({ error: "NOT_FOUND", message: "No existe ese usuario." });
    if (user.role !== "USER") return res.status(400).json({ error: "VALIDATION", message: "No se puede retener una cuenta del equipo." });
    const reason = String(req.body?.reason || "").trim().slice(0, 200) || "Retenida manualmente por el equipo";
    const newly = await holdAccount(user.id, { reviewed: true, reason });
    await prisma.adminUserNote.create({
      data: { userId: user.id, authorId: req.session.userId!, source: "panel", text: `Retenida por riesgo: ${reason}.` },
    });
    res.json({ ok: true, username: user.username, alreadyHeld: !newly });
  }),
);
