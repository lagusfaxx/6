import { prisma } from "../db";

/** Perfiles que publican en UZEED (no clientes). */
const NON_CLIENT_TYPES = new Set(["PROFESSIONAL", "ESTABLISHMENT", "SHOP", "CREATOR"]);

/**
 * ¿Puede `viewerId` abrir y escribir el chat con `targetId`?
 *
 * Además de las reglas por tipo de perfil:
 * - Bloqueo: si una de las dos bloqueó a la otra, ninguna escribe (quien
 *   bloqueó igual puede abrir el chat para desbloquear: ver blockState).
 * - Entre perfiles publicados: una profesional, local, tienda o creadora no
 *   puede iniciar un chat con una profesional; sólo responderle si ella le
 *   escribió primero. Había perfiles "hombre" escribiéndole a profesionales
 *   y mandándoles fotos sin su consentimiento.
 */
export async function canMessage(viewerId: string, targetId: string): Promise<boolean> {
  if (!viewerId || !targetId) return false;
  if (viewerId === targetId) return true;

  const [target, viewer] = await Promise.all([
    prisma.user.findUnique({
      where: { id: targetId },
      select: { profileType: true, allowFreeMessages: true },
    }),
    prisma.user.findUnique({
      where: { id: viewerId },
      select: { profileType: true, role: true },
    }),
  ]);
  if (!target || !viewer) return false;

  const staff = viewer.role === "ADMIN" || viewer.role === "MODERATOR";
  if (!staff && (await isBlockedEitherWay(viewerId, targetId))) {
    // Quien bloqueó puede abrir el chat (para desbloquear); quien fue bloqueado no.
    const iBlocked = await prisma.userBlock.findUnique({
      where: { blockerId_blockedId: { blockerId: viewerId, blockedId: targetId } },
      select: { id: true },
    });
    if (!iBlocked) return false;
  }

  if (
    !staff &&
    target.profileType === "PROFESSIONAL" &&
    NON_CLIENT_TYPES.has(String(viewer.profileType))
  ) {
    return hasWrittenTo(targetId, viewerId);
  }

  if (target.profileType === "SHOP" || target.profileType === "PROFESSIONAL") return true;

  if (target.profileType === "CREATOR") {
    if (target.allowFreeMessages) return true;
    const subscription = await prisma.profileSubscription.findFirst({
      where: {
        subscriberId: viewerId,
        profileId: targetId,
        status: "ACTIVE",
        expiresAt: { gt: new Date() }
      },
      select: { id: true }
    });
    return !!subscription;
  }

  const existingConversation = await prisma.message.findFirst({
    where: {
      OR: [
        { fromId: viewerId, toId: targetId },
        { fromId: targetId, toId: viewerId }
      ]
    },
    select: { id: true }
  });
  return !!existingConversation;
}

/** ¿`fromId` le escribió alguna vez a `toId`? */
export async function hasWrittenTo(fromId: string, toId: string): Promise<boolean> {
  // Las tarjetas de solicitud de encuentro no cuentan como respuesta.
  const m = await prisma.message.findFirst({
    where: { fromId, toId, NOT: { body: { startsWith: "ENCOUNTER_" } } },
    select: { id: true },
  });
  return Boolean(m);
}

async function isBlockedEitherWay(a: string, b: string): Promise<boolean> {
  const row = await prisma.userBlock.findFirst({
    where: { OR: [{ blockerId: a, blockedId: b }, { blockerId: b, blockedId: a }] },
    select: { id: true },
  });
  return Boolean(row);
}

/** Estado de bloqueo entre `me` y `other`, para la pantalla del chat y para enviar. */
export async function blockState(me: string, other: string): Promise<{ iBlocked: boolean; theyBlocked: boolean }> {
  const rows = await prisma.userBlock.findMany({
    where: { OR: [{ blockerId: me, blockedId: other }, { blockerId: other, blockedId: me }] },
    select: { blockerId: true },
  });
  return {
    iBlocked: rows.some((r) => r.blockerId === me),
    theyBlocked: rows.some((r) => r.blockerId === other),
  };
}
