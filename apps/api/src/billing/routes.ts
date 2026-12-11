import { Router } from "express";
import { prisma } from "../db";
import { requireAuth, requireAdmin } from "../auth/middleware";
import { config } from "../config";
import { asyncHandler } from "../lib/asyncHandler";
import {
  getBillingSettings,
  updateBillingSettings,
  graceEndsAt,
  membershipRenewalBase,
  isBillingEnforced,
  remainingAccessDays,
  pacTrialDays,
  cardTrialEndsAt,
  hasPacCharge,
  markPacCharge,
  markPacTrial,
  getPacTrial,
  userHasActivePlan,
  countLockedProfileViews,
  expiredGreyUntil,
  PAID_PROFILE_TYPES,
  trialChoiceData,
  pendingTrialChoice,
  getBillingSettingsSync,
  trialActiveWhere,
  trialEndedByContacts,
} from "../lib/billingSettings";
import { ensureFlowPlanForPrice } from "../lib/flowPlan";
import { trialContactCount } from "../lib/trialContacts";
import { getMarketSettings, publicTransferData, transferDataComplete } from "../market/settings";
import {
  createFlowCustomer,
  registerFlowCustomer,
  getFlowRegisterStatus,
  createFlowSubscription,
  getFlowSubscription,
  listFlowSubscriptions,
  cancelFlowSubscription,
  createFlowPayment,
  getFlowPaymentStatus,
} from "../khipu/client";

export const billingRouter = Router();

const BILLING_DISABLED = {
  error: "BILLING_DISABLED",
  message: "Por ahora publicar en UZEED es gratis. No necesitas pagar nada.",
};

// Public payment status by intent reference (used by /pago/exitoso after Flow return)
/**
 * Intentos de pago con tarjeta (PAC). El PAC no crea PaymentIntent hasta que
 * Flow cobra, así que sin esto no se sabía quién lo intentó y se arrepintió.
 * Va en UserAction ("billing_pac_attempt") con el paso en metadata; nunca
 * rompe el flujo de pago.
 */
async function logPacAttempt(userId: string, step: string, extra: Record<string, unknown> = {}) {
  await prisma.userAction
    .create({ data: { action: "billing_pac_attempt", userId, metadata: { step, ...extra } as any } })
    .catch((err: any) => console.error("[billing] pac attempt log failed", err?.message || err));
}

billingRouter.get("/billing/status", asyncHandler(async (req, res) => {
  const ref = String(req.query.ref || "").trim();
  if (!ref) {
    return res.json({ status: "error", paid: false, reason: "MISSING_REF" });
  }

  // Check PaymentIntent first (regular payments)
  const intent = await prisma.paymentIntent.findUnique({
    where: { id: ref },
    select: { id: true, status: true, paidAt: true, amount: true, createdAt: true, providerPaymentId: true }
  });

  if (intent) {
    if (intent.status === "PAID") return res.json({ status: "paid", paid: true, intent });
    if (intent.status === "FAILED" || intent.status === "EXPIRED") return res.json({ status: "failed", paid: false, intent });

    // PENDING: actively check Flow
    if (intent.status === "PENDING" && intent.providerPaymentId) {
      try {
        const flowPayment = await getFlowPaymentStatus(intent.providerPaymentId);
        if (flowPayment.status === 3 || flowPayment.status === 4) {
          await prisma.paymentIntent.update({
            where: { id: intent.id },
            data: { status: "FAILED", providerPaymentId: intent.providerPaymentId },
          });
          return res.json({ status: "failed", paid: false });
        }
      } catch {
        // Flow check failed — fall through to pending
      }
    }
    return res.json({ status: "pending", paid: false, intent });
  }

  // Check PendingGoldRegistration (Gold plan — ref is pending ID)
  const pending = await prisma.pendingGoldRegistration.findUnique({ where: { id: ref } });
  if (pending) {
    if (pending.status === "PAID") return res.json({ status: "paid", paid: true });
    if (pending.status === "FAILED") return res.json({ status: "failed", paid: false });

    // PENDING: actively check Flow
    if (pending.status === "PENDING" && pending.flowToken) {
      try {
        const flowPayment = await getFlowPaymentStatus(pending.flowToken);
        if (flowPayment.status === 3 || flowPayment.status === 4) {
          await prisma.pendingGoldRegistration.update({
            where: { id: pending.id },
            data: { status: "FAILED" },
          });
          return res.json({ status: "failed", paid: false });
        }
      } catch {
        // Flow check failed
      }
    }
    return res.json({ status: "pending", paid: false });
  }

  return res.json({ status: "error", paid: false, reason: "INTENT_NOT_FOUND" });
}));

// Precio y días de prueba vigentes, sin sesión: home, registro y /planes los
// leen de aquí para que en ningún lugar quede un número escrito a mano.
billingRouter.get("/billing/public", asyncHandler(async (_req, res) => {
  const s = await getBillingSettings();
  res.setHeader("Cache-Control", "public, max-age=60");
  return res.json({
    enabled: s.enabled,
    priceClp: s.priceClp,
    trialDays: s.trialDays,
    cardTrialDays: Math.max(s.cardTrialDays, s.trialDays),
    trialChoiceEnabled: s.trialChoiceEnabled,
    trialContactLimit: s.trialContactLimit,
  });
}));

// ── Flow one-time payment ──────────────────────────────────────────────────────

billingRouter.post("/billing/payment/flow", requireAuth, asyncHandler(async (req, res) => {
  const billing = await getBillingSettings();
  if (!billing.enabled) return res.status(409).json(BILLING_DISABLED);
  const userId = req.session.userId!;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, displayName: true, username: true, profileType: true, membershipExpiresAt: true, shopTrialEndsAt: true, trialContactCapAt: true }
  });
  if (!user) return res.status(404).json({ error: "USER_NOT_FOUND" });

  if (!["PROFESSIONAL", "ESTABLISHMENT", "SHOP"].includes(user.profileType)) {
    return res.status(400).json({ error: "NOT_REQUIRED", message: "Este tipo de perfil no requiere suscripción" });
  }

  // Prevent duplicate payment if PAID membership is still active (more than 3 days remaining)
  // Allow payment if user is on free trial (even if membershipExpiresAt is set from legacy data)
  const now = new Date();
  // Con el tope de contactos, la prueba puede terminar antes de su fecha.
  const trialActive = user.shopTrialEndsAt
    ? user.shopTrialEndsAt.getTime() > now.getTime() && !trialEndedByContacts(user)
    : false;
  if (user.membershipExpiresAt && !trialActive) {
    const msRemaining = user.membershipExpiresAt.getTime() - now.getTime();
    const daysRemaining = msRemaining / (1000 * 60 * 60 * 24);
    if (daysRemaining > 3) {
      return res.status(400).json({
        error: "MEMBERSHIP_STILL_ACTIVE",
        message: `Tu plan está activo hasta el ${user.membershipExpiresAt.toLocaleDateString("es-CL")}. Puedes renovar cuando falten 3 días o menos.`,
        membershipExpiresAt: user.membershipExpiresAt.toISOString(),
        daysRemaining: Math.ceil(daysRemaining)
      });
    }
  }

  // Check for recent pending payment to avoid creating duplicate intents
  const recentPending = await prisma.paymentIntent.findFirst({
    where: {
      subscriberId: userId,
      purpose: "MEMBERSHIP_PLAN",
      method: "FLOW",
      status: "PENDING",
      createdAt: { gte: new Date(now.getTime() - 30 * 60 * 1000) } // last 30 minutes
    }
  });
  if (recentPending) {
    return res.status(400).json({
      error: "PAYMENT_ALREADY_PENDING",
      message: "Ya tienes un pago en proceso. Espera unos minutos o intenta de nuevo más tarde.",
      intentId: recentPending.id
    });
  }

  const email = (user.email || "").trim().toLowerCase();
  if (!email) return res.status(400).json({ error: "EMAIL_REQUIRED", message: "Se requiere email para procesar el pago" });

  if (!config.flowApiKey) {
    return res.status(503).json({ error: "PAYMENT_UNAVAILABLE", message: "El pago con Flow no está configurado" });
  }

  // Create pending PaymentIntent first
  const intent = await prisma.paymentIntent.create({
    data: {
      subscriberId: userId,
      purpose: "MEMBERSHIP_PLAN",
      method: "FLOW",
      status: "PENDING",
      amount: billing.priceClp
    }
  });

  const appUrl = config.appUrl.replace(/\/$/, "");
  const apiUrl = config.apiUrl.replace(/\/$/, "");

  // Create Flow payment
  const payment = await createFlowPayment({
    commerceOrder: intent.id,
    subject: "Suscripción mensual profesional",
    currency: "CLP",
    amount: billing.priceClp,
    email,
    urlConfirmation: `${apiUrl}/webhooks/flow/payment`,
    urlReturn: `${appUrl}/pago/exitoso?ref=${intent.id}`
  });

  // Store token
  await prisma.paymentIntent.update({
    where: { id: intent.id },
    data: { paymentUrl: payment.url, providerPaymentId: payment.token }
  });

  // Full redirect URL for Flow payment page
  const redirectUrl = `${payment.url}?token=${payment.token}`;

  console.log("[billing] Flow payment created", { userId, intentId: intent.id });
  return res.json({ url: redirectUrl, token: payment.token, intentId: intent.id });
}));

// ── Bank transfer payment submission ──────────────────────────────────────────

billingRouter.post("/billing/payment/transfer", requireAuth, asyncHandler(async (req, res) => {
  const billing = await getBillingSettings();
  if (!billing.enabled) return res.status(409).json(BILLING_DISABLED);
  const userId = req.session.userId!;
  const { bank, notes } = req.body;
  // Por WhatsApp no hay folio que escribir: el comprobante llega por el chat.
  const viaWhatsapp = req.body?.channel === "whatsapp";
  const folio = viaWhatsapp ? "whatsapp" : req.body?.folio;

  if (!folio) return res.status(400).json({ error: "FOLIO_REQUIRED", message: "Debes ingresar el número de folio o comprobante de la transferencia" });

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, profileType: true, membershipExpiresAt: true, shopTrialEndsAt: true, trialContactCapAt: true }
  });
  if (!user) return res.status(404).json({ error: "USER_NOT_FOUND" });

  if (!["PROFESSIONAL", "ESTABLISHMENT", "SHOP"].includes(user.profileType)) {
    return res.status(400).json({ error: "NOT_REQUIRED" });
  }

  // Prevent duplicate payment if PAID membership is still active (more than 3 days remaining)
  // Allow payment if user is on free trial
  const now = new Date();
  // Con el tope de contactos, la prueba puede terminar antes de su fecha.
  const trialActive = user.shopTrialEndsAt
    ? user.shopTrialEndsAt.getTime() > now.getTime() && !trialEndedByContacts(user)
    : false;
  if (user.membershipExpiresAt && !trialActive) {
    const msRemaining = user.membershipExpiresAt.getTime() - now.getTime();
    const daysRemaining = msRemaining / (1000 * 60 * 60 * 24);
    if (daysRemaining > 3) {
      return res.status(400).json({
        error: "MEMBERSHIP_STILL_ACTIVE",
        message: `Tu plan está activo hasta el ${user.membershipExpiresAt.toLocaleDateString("es-CL")}. Puedes renovar cuando falten 3 días o menos.`,
        membershipExpiresAt: user.membershipExpiresAt.toISOString(),
        daysRemaining: Math.ceil(daysRemaining)
      });
    }
  }

  // Volver a tocar "enviar por WhatsApp" no duplica el pago pendiente.
  if (viaWhatsapp) {
    const pending = await prisma.paymentIntent.findFirst({
      where: {
        subscriberId: userId,
        purpose: "MEMBERSHIP_PLAN",
        method: "TRANSFER",
        status: "PENDING",
        createdAt: { gte: new Date(now.getTime() - 24 * 60 * 60 * 1000) },
      },
      select: { id: true },
    });
    if (pending) {
      return res.json({ ok: true, intentId: pending.id, message: "Envía el comprobante por WhatsApp. El equipo lo revisará en 24 horas hábiles." });
    }
  }

  const notesParts: string[] = [];
  if (viaWhatsapp) notesParts.push("Comprobante por WhatsApp");
  if (bank) notesParts.push(`Banco: ${bank}`);
  notesParts.push(`Folio/ref: ${folio}`);
  if (notes) notesParts.push(notes);

  const intent = await prisma.paymentIntent.create({
    data: {
      subscriberId: userId,
      purpose: "MEMBERSHIP_PLAN",
      method: "TRANSFER",
      status: "PENDING",
      amount: billing.priceClp,
      providerPaymentId: String(folio).trim(),
      notes: notesParts.join(" | ").slice(0, 500)
    }
  });

  console.log("[billing] bank transfer submitted", { userId, intentId: intent.id, folio });
  return res.json({ ok: true, intentId: intent.id, message: "Tu comprobante fue enviado. El equipo lo revisará en 24 horas hábiles." });
}));

// ── Datos para pagar por transferencia (comprobante por WhatsApp) ─────────────
// ── ¿La app está bloqueada por falta de pago? ───────────────────────────────
// La consulta la web en cada cambio de página de una profesional, así que no
// llama a Flow: usa el mismo filtro que oculta el perfil del sitio. Si el
// perfil no se muestra por falta de plan, la cuenta queda bloqueada y lo único
// que puede hacer en la app es pagar.
billingRouter.get("/billing/access", requireAuth, asyncHandler(async (req, res) => {
  const userId = req.session.userId!;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      profileType: true, role: true, adminManaged: true, membershipExpiresAt: true, flowSubscriptionId: true,
      needsTrialChoice: true, shopTrialEndsAt: true, trialContactCapAt: true, createdAt: true,
    },
  });
  if (!user) return res.status(404).json({ error: "USER_NOT_FOUND" });

  const paid = (PAID_PROFILE_TYPES as readonly string[]).includes(user.profileType);
  if (!paid || user.role !== "USER" || user.adminManaged) return res.json({ blocked: false });

  const billing = await getBillingSettings();
  // Perfil nuevo sin elegir su prueba: la app le pide elegir (con tarjeta o
  // sin tarjeta) y el perfil queda apagado hasta entonces.
  // (Si igual pagó un mes, por ejemplo con pago único, ya no hay nada que elegir.)
  const hasMembership = Boolean(user.membershipExpiresAt && user.membershipExpiresAt.getTime() > Date.now());
  if (pendingTrialChoice(user, billing) && !hasMembership) {
    return res.json({
      blocked: true,
      needsTrialChoice: true,
      priceClp: billing.priceClp,
      trialDays: billing.trialDays,
      cardTrialDays: Math.max(billing.cardTrialDays, billing.trialDays),
      expiredAt: null,
    });
  }

  const blocked = !(await userHasActivePlan(userId));
  // "Tu plan venció el …" sólo si alguna vez pagó; si no (p. ej. la tarjeta
  // falló al terminar la prueba con PAC), es una prueba que terminó.
  let paidBefore = false;
  if (blocked && user.membershipExpiresAt) {
    paidBefore =
      (await prisma.paymentIntent.count({
        where: { subscriberId: userId, purpose: { in: ["MEMBERSHIP_PLAN", "SHOP_PLAN"] }, status: "PAID" },
      })) > 0 ||
      (user.flowSubscriptionId ? await hasPacCharge(userId, user.flowSubscriptionId) : false);
  }
  // Clientes que intentaron abrir su ficha bloqueada (tarjeta en gris) en los
  // últimos 30 días: es lo que se le muestra para que active su plan.
  const lockedViews = blocked ? await countLockedProfileViews(userId) : 0;
  // Vencida: sale en gris en el directorio hasta esta fecha; después
  // desaparece hasta que pague.
  const greyUntil = blocked && user.profileType === "PROFESSIONAL" ? expiredGreyUntil(user, billing) : null;
  return res.json({
    blocked,
    greyUntil: greyUntil ? greyUntil.toISOString() : null,
    priceClp: billing.priceClp,
    expiredAt: paidBefore ? user.membershipExpiresAt?.toISOString() ?? null : null,
    // Prueba terminada por el tope de contactos: cuántos clientes la contactaron.
    trialContacts: blocked && !paidBefore && trialEndedByContacts(user, billing) ? billing.trialContactLimit : null,
    lockedViews,
  });
}));

// Perfil nuevo que elige empezar la prueba sin tarjeta (la corta).
billingRouter.post("/billing/trial/start-free", requireAuth, asyncHandler(async (req, res) => {
  const userId = req.session.userId!;
  const billing = await getBillingSettings();
  if (!billing.enabled || !billing.trialChoiceEnabled) return res.json({ ok: true, alreadyChosen: true });
  const updated = await prisma.user.updateMany({
    where: { id: userId, needsTrialChoice: true },
    data: trialChoiceData(new Date(), billing),
  });
  if (!updated.count) return res.json({ ok: true, alreadyChosen: true });
  console.log("[billing] trial started without card", { userId, trialDays: billing.trialDays });
  return res.json({ ok: true, trialDays: billing.trialDays });
}));

billingRouter.get("/billing/transfer-info", requireAuth, asyncHandler(async (_req, res) => {
  const [billing, market] = await Promise.all([getBillingSettings(), getMarketSettings()]);
  // Misma cuenta de UZEED que usa el marketplace para las transferencias.
  const bankReady = transferDataComplete(market);
  return res.json({
    available: billing.enabled && bankReady && Boolean(billing.receiptWhatsapp),
    priceClp: billing.priceClp,
    whatsapp: billing.receiptWhatsapp || null,
    transferData: bankReady ? publicTransferData(market) : null,
  });
}));

// ── Admin: interruptor de cobro y tarifa ─────────────────────────────────────

async function billingImpact() {
  const now = new Date();
  const base = { profileType: { in: ["PROFESSIONAL", "ESTABLISHMENT", "SHOP"] as any }, isActive: true };
  const [total, paying, inTrial, pac] = await Promise.all([
    prisma.user.count({ where: base }),
    prisma.user.count({ where: { ...base, membershipExpiresAt: { gt: now } } }),
    prisma.user.count({
      where: {
        ...base,
        // Ojo con NULL: `NOT (x > now)` descarta las filas sin fecha, así que
        // "sin membresía vigente" se escribe explícito.
        AND: [
          { OR: [{ membershipExpiresAt: null }, { membershipExpiresAt: { lte: now } }] },
          trialActiveWhere(now),
          ...(getBillingSettingsSync().trialChoiceEnabled ? [{ needsTrialChoice: false }] : []),
        ],
      },
    }),
    prisma.user.count({ where: { ...base, flowSubscriptionId: { not: null } } }),
  ]);
  return { total, paying, inTrial, withoutPlan: Math.max(0, total - paying - inTrial), pac };
}

function serializeSettings(s: Awaited<ReturnType<typeof getBillingSettings>>) {
  const grace = graceEndsAt(s);
  return {
    enabled: s.enabled,
    enabledAt: s.enabledAt?.toISOString() ?? null,
    priceClp: s.priceClp,
    graceDays: s.graceDays,
    trialDays: s.trialDays,
    cardTrialDays: s.cardTrialDays,
    trialChoiceEnabled: s.trialChoiceEnabled,
    graceEndsAt: grace?.toISOString() ?? null,
    enforced: isBillingEnforced(s),
    flowPlanId: s.flowPlanPriceClp === s.priceClp ? s.flowPlanId : null,
    receiptWhatsapp: s.receiptWhatsapp,
    trialContactLimit: s.trialContactLimit,
    trialContactSince: s.trialContactSince?.toISOString() ?? null,
  };
}

billingRouter.get("/admin/billing/settings", requireAdmin, asyncHandler(async (_req, res) => {
  const s = await getBillingSettings(true);
  return res.json({
    settings: serializeSettings(s),
    impact: await billingImpact(),
    flowConfigured: Boolean(config.flowApiKey),
  });
}));

billingRouter.put("/admin/billing/settings", requireAdmin, asyncHandler(async (req, res) => {
  const body = req.body ?? {};
  const patch: Parameters<typeof updateBillingSettings>[0] = {};
  const bad = (message: string) => res.status(400).json({ error: "VALIDATION", message });

  if (body.enabled !== undefined) patch.enabled = body.enabled === true;
  if (body.priceClp !== undefined) {
    const n = Number(body.priceClp);
    if (!Number.isInteger(n) || n < 500 || n > 1_000_000) return bad("La tarifa debe ser un monto entero entre $500 y $1.000.000.");
    patch.priceClp = n;
  }
  if (body.graceDays !== undefined) {
    const n = Number(body.graceDays);
    if (!Number.isInteger(n) || n < 0 || n > 90) return bad("Los días de gracia deben estar entre 0 y 90.");
    patch.graceDays = n;
  }
  if (body.receiptWhatsapp !== undefined) {
    const digits = String(body.receiptWhatsapp ?? "").replace(/\D/g, "");
    if (digits && (digits.length < 8 || digits.length > 15)) {
      return bad("El WhatsApp debe ir con código de país, por ejemplo 56912345678.");
    }
    patch.receiptWhatsapp = digits;
  }
  if (body.trialDays !== undefined) {
    const n = Number(body.trialDays);
    if (!Number.isInteger(n) || n < 0 || n > 365) return bad("Los días de prueba deben estar entre 0 y 365.");
    patch.trialDays = n;
  }
  if (body.trialChoiceEnabled !== undefined) patch.trialChoiceEnabled = body.trialChoiceEnabled === true;
  if (body.cardTrialDays !== undefined) {
    const n = Number(body.cardTrialDays);
    if (!Number.isInteger(n) || n < 0 || n > 365) return bad("Los días de prueba con tarjeta deben estar entre 0 y 365.");
    patch.cardTrialDays = n;
  }

  if (body.trialContactLimit !== undefined) {
    const n = Number(body.trialContactLimit);
    if (!Number.isInteger(n) || n < 0 || n > 1000) return bad("El tope de contactos debe estar entre 0 (sin tope) y 1000.");
    patch.trialContactLimit = n;
  }

  const before = await getBillingSettings(true);
  const s = await updateBillingSettings(patch);
  console.log("[billing] configuración de cobro actualizada", {
    by: (req as any).user?.email,
    before: serializeSettings(before),
    after: serializeSettings(s),
  });

  // Con cobro activo, el plan de Flow para el PAC tiene que tener la tarifa
  // nueva. Si Flow falla, se reintenta solo cuando alguien active el PAC.
  let flowPlan: { ok: boolean; planId?: string; message?: string } | null = null;
  if (s.enabled && config.flowApiKey && s.flowPlanPriceClp !== s.priceClp) {
    try {
      flowPlan = { ok: true, planId: await ensureFlowPlanForPrice(s.priceClp) };
    } catch (err: any) {
      console.error("[billing] no se pudo preparar el plan de Flow", err?.message || err);
      flowPlan = { ok: false, message: "No se pudo crear el plan en Flow ahora; se reintentará cuando una profesional active el pago automático." };
    }
  }

  const fresh = await getBillingSettings(true);
  return res.json({ settings: serializeSettings(fresh), impact: await billingImpact(), flowPlan });
}));

// ── Admin: list pending transfers ──────────────────────────────────────────────

billingRouter.get("/admin/billing/transfers", requireAdmin, asyncHandler(async (_req, res) => {
  const transfers = await prisma.paymentIntent.findMany({
    where: { method: "TRANSFER", status: "PENDING", purpose: "MEMBERSHIP_PLAN" },
    include: {
      subscriber: {
        select: { id: true, username: true, email: true, displayName: true, profileType: true }
      }
    },
    orderBy: { createdAt: "asc" }
  });
  return res.json(transfers);
}));

// ── Admin: approve transfer ────────────────────────────────────────────────────

billingRouter.post("/admin/billing/transfers/:id/approve", requireAdmin, asyncHandler(async (req, res) => {
  const { id } = req.params;
  const adminId = req.session.userId!;

  const intent = await prisma.paymentIntent.findUnique({ where: { id } });
  if (!intent) return res.status(404).json({ error: "NOT_FOUND" });
  if (intent.method !== "TRANSFER") return res.status(400).json({ error: "NOT_A_TRANSFER" });
  if (intent.status === "PAID") return res.json({ ok: true, idempotent: true });

  function addDays(base: Date, days: number): Date {
    const d = new Date(base.getTime());
    d.setUTCDate(d.getUTCDate() + days);
    return d;
  }

  await prisma.$transaction(async (tx) => {
    await tx.paymentIntent.update({
      where: { id },
      data: { status: "PAID", paidAt: new Date(), reviewedBy: adminId, reviewedAt: new Date() }
    });

    const now = new Date();
    const current = await tx.user.findUnique({
      where: { id: intent.subscriberId },
      select: { membershipExpiresAt: true }
    });

    const base = membershipRenewalBase(current?.membershipExpiresAt, now);
    const expiresAt = addDays(base, config.membershipDays);

    await tx.user.update({
      where: { id: intent.subscriberId },
      data: { membershipExpiresAt: expiresAt }
    });

    await tx.notification.create({
      data: {
        userId: intent.subscriberId,
        type: "SUBSCRIPTION_RENEWED",
        data: { intentId: intent.id, source: "transfer", approvedBy: adminId }
      }
    });
  });

  console.log("[admin] transfer approved", { intentId: id, userId: intent.subscriberId, adminId });
  return res.json({ ok: true, intentId: id });
}));

// ── Admin: reject transfer ─────────────────────────────────────────────────────

billingRouter.post("/admin/billing/transfers/:id/reject", requireAdmin, asyncHandler(async (req, res) => {
  const { id } = req.params;
  const adminId = req.session.userId!;
  const { reason } = req.body;

  const intent = await prisma.paymentIntent.findUnique({ where: { id } });
  if (!intent) return res.status(404).json({ error: "NOT_FOUND" });
  if (intent.status !== "PENDING") return res.status(400).json({ error: "NOT_PENDING" });

  await prisma.paymentIntent.update({
    where: { id },
    data: {
      status: "FAILED",
      reviewedBy: adminId,
      reviewedAt: new Date(),
      notes: intent.notes ? `${intent.notes} | RECHAZADO: ${reason || "Sin motivo"}` : `RECHAZADO: ${reason || "Sin motivo"}`
    }
  });

  // Notify the user their transfer was rejected
  await prisma.notification.create({
    data: {
      userId: intent.subscriberId,
      type: "TRANSFER_REJECTED",
      data: { intentId: intent.id, reason: reason || "Sin motivo especificado" }
    }
  });

  console.log("[admin] transfer rejected", { intentId: id, userId: intent.subscriberId, adminId, reason });
  return res.json({ ok: true, intentId: id });
}));

// ── PAC Flow: Step 1 — Register card (creates customer + redirects to Flow card enrollment) ──

billingRouter.post("/billing/subscription/register-card", requireAuth, asyncHandler(async (req, res) => {
  const billing = await getBillingSettings();
  if (!billing.enabled) return res.status(409).json(BILLING_DISABLED);
  const userId = req.session.userId!;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true, email: true, displayName: true, username: true,
      profileType: true, flowCustomerId: true
    }
  });
  if (!user) return res.status(404).json({ error: "USER_NOT_FOUND" });

  if (!["PROFESSIONAL", "ESTABLISHMENT", "SHOP"].includes(user.profileType)) {
    return res.status(400).json({ error: "NOT_REQUIRED", message: "Este tipo de perfil no requiere suscripción" });
  }

  if (!config.flowApiKey) {
    return res.status(503).json({ error: "PAYMENT_UNAVAILABLE", message: "El pago con Flow no está configurado" });
  }

  await logPacAttempt(userId, "register_card");

  const name = (user.displayName || user.username || "").trim();
  const email = (user.email || "").trim().toLowerCase();
  if (!email || !name) {
    return res.status(400).json({ error: "MISSING_CUSTOMER_DATA", message: "Se requiere nombre y email para crear el cliente de pago" });
  }

  // 1) Ensure Flow customer exists
  let customerId = user.flowCustomerId;

  if (!customerId) {
    const customer = await createFlowCustomer({ name, email, externalId: userId });
    customerId = customer.customerId;
    await prisma.user.update({
      where: { id: userId },
      data: { flowCustomerId: customerId }
    });
  }

  // 2) Try to register card; if "Customer not found", recreate customer and retry
  const appUrl = config.appUrl.replace(/\/$/, "");

  const tryRegister = async (custId: string): Promise<{ url: string; token: string }> => {
    // Get registration token from Flow.
    // We embed the token in url_return so the frontend can read it via useSearchParams(),
    // since Flow may POST the token in the body only (not as query param).
    // The url_return is where Flow redirects the user AFTER card enrollment.
    const returnBase = `${appUrl}/pago/tarjeta-registrada`;
    const registration = await registerFlowCustomer(custId, returnBase);
    return {
      url: `${registration.url}?token=${registration.token}`,
      token: registration.token
    };
  };

  let result;
  try {
    result = await tryRegister(customerId);
  } catch (err: any) {
    // If "Customer not found" (code 7002), the stored customerId is stale — recreate
    if (err?.payload?.code === 7002 || err?.message?.includes("7002") || err?.message?.includes("Customer not found")) {
      console.log("[billing] stale flowCustomerId, recreating customer", { userId, oldCustomerId: customerId });
      const customer = await createFlowCustomer({ name, email, externalId: userId });
      customerId = customer.customerId;
      await prisma.user.update({
        where: { id: userId },
        data: { flowCustomerId: customerId, flowSubscriptionId: null } // also clear stale subscription
      });
      result = await tryRegister(customerId);
    } else {
      throw err;
    }
  }

  console.log("[billing] card registration started", { userId, customerId });
  return res.json(result);
}));

// ── PAC Flow: Step 2 — Check card registration status ────────────────────────

billingRouter.get("/billing/subscription/register-status", requireAuth, asyncHandler(async (req, res) => {
  const token = String(req.query.token || "").trim();
  if (!token) return res.status(400).json({ error: "MISSING_TOKEN" });

  const rawStatus = await getFlowRegisterStatus(token);
  console.log("[billing] getRegisterStatus response", JSON.stringify(rawStatus));

  // Flow may return status as number or string. Normalize.
  const statusNum = Number(rawStatus.status);
  // status: 0=pending, 1=registered, 2=rejected
  const registered = statusNum === 1;
  if (req.session.userId) await logPacAttempt(req.session.userId, "card_status", { status: statusNum, registered });

  // Save card info to user when card is registered (may fail if migration hasn't run)
  if (registered && (rawStatus.creditCardType || rawStatus.last4CardDigits)) {
    const userId = req.session.userId!;
    try {
      await prisma.user.update({
        where: { id: userId },
        data: {
          flowCardType: rawStatus.creditCardType || null,
          flowCardLast4: rawStatus.last4CardDigits || null,
        }
      });
    } catch {
      // Migration for card fields hasn't run yet — skip
    }
  }

  return res.json({
    registered,
    status: statusNum,
    creditCardType: rawStatus.creditCardType || null,
    last4CardDigits: rawStatus.last4CardDigits || null,
    customerId: rawStatus.customerId
  });
}));

// ── PAC Flow: Step 3 — Create subscription (only after card is registered) ───

billingRouter.post("/billing/subscription/start", requireAuth, asyncHandler(async (req, res) => {
  const billing = await getBillingSettings();
  if (!billing.enabled) return res.status(409).json(BILLING_DISABLED);
  const userId = req.session.userId!;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true, profileType: true, flowCustomerId: true, flowSubscriptionId: true,
      membershipExpiresAt: true, shopTrialEndsAt: true, trialContactCapAt: true, createdAt: true,
      needsTrialChoice: true, trialStartedAt: true,
    }
  });
  if (!user) return res.status(404).json({ error: "USER_NOT_FOUND" });
  // Si es la elección de prueba de un perfil nuevo, los días se calculan como
  // si ya hubiera elegido hoy; se graba recién cuando Flow crea la suscripción.
  const choice = pendingTrialChoice(user, billing) ? trialChoiceData() : null;
  const effectiveUser = choice ? { ...user, ...choice } : user;

  if (!["PROFESSIONAL", "ESTABLISHMENT", "SHOP"].includes(user.profileType)) {
    return res.status(400).json({ error: "NOT_REQUIRED", message: "Este tipo de perfil no requiere suscripción" });
  }

  if (!user.flowCustomerId) {
    return res.status(400).json({ error: "CARD_NOT_REGISTERED", message: "Primero debes registrar tu tarjeta. Usa /billing/subscription/register-card" });
  }

  // If already has an active subscription, don't create another
  if (user.flowSubscriptionId) {
    try {
      const existing = await getFlowSubscription(user.flowSubscriptionId);
      if (Number(existing.status) === 1) { // 1 = active
        return res.status(400).json({ error: "SUBSCRIPTION_ALREADY_ACTIVE", message: "Ya tienes una suscripción activa" });
      }
    } catch {
      // Subscription not found in Flow — allow creating a new one
    }
  }

  // Plan de Flow con la tarifa vigente (se crea si cambió el precio).
  const planId = await ensureFlowPlanForPrice(billing.priceClp);
  // El primer cargo llega cuando se acaba el acceso que ya tiene (prueba,
  // gracia o mes pagado) o, si es más tarde, cuando se cumple la prueba con
  // tarjeta (`cardTrialDays` desde el registro): no se cobra dos veces el mismo
  // periodo y el bono por activar el PAC se da una sola vez.
  const { trialDays, bonusDays } = pacTrialDays(effectiveUser);

  let subscription;
  try {
    subscription = await createFlowSubscription({
      planId,
      customerId: user.flowCustomerId,
      ...(trialDays > 0 ? { trial_period_days: trialDays } : {}),
    });
  } catch (err: any) {
    // If "Customer not found" (7002), the stored customerId is stale
    if (err?.payload?.code === 7002 || err?.message?.includes("7002") || err?.message?.includes("Customer not found")) {
      console.error("[billing] stale flowCustomerId in /start, cannot auto-fix — user must re-register card", { userId });
      return res.status(400).json({ error: "CARD_NOT_REGISTERED", message: "Tu tarjeta ya no está registrada. Debes registrarla nuevamente." });
    }
    throw err;
  }

  // Eligió la prueba con tarjeta: parte hoy (y si después cancela el PAC,
  // le queda la prueba sin tarjeta contada desde hoy).
  if (choice) {
    await prisma.user.update({ where: { id: userId }, data: choice });
  }

  // Check subscription status from Flow to determine activation
  let flowSubStatus = 0; // 0=trial/created, 1=active (charged), 2=past_due, 3=cancelled
  let trialEnd: Date | null = null;
  try {
    const subDetails = await getFlowSubscription(subscription.subscriptionId);
    flowSubStatus = Number(subDetails.status);
    if (subDetails.trial_end) {
      trialEnd = new Date(subDetails.trial_end);
    }
  } catch {
    // Could not verify — don't activate, wait for webhook
  }

  function addDays(d: Date, days: number): Date {
    const r = new Date(d.getTime());
    r.setUTCDate(r.getUTCDate() + days);
    return r;
  }

  const now = new Date();
  // Si Flow no devuelve `trial_end`, el acceso igual dura los días de prueba
  // que le pasamos: sin esto, quien activa el PAC con bono perdería la
  // visibilidad al terminar la prueba normal aunque Flow cobre más adelante.
  if (!trialEnd && trialDays > 0) {
    trialEnd = new Date(now.getTime() + trialDays * 24 * 60 * 60 * 1000);
  }

  // Si le pedimos días de prueba a Flow, no cobró nada todavía aunque informe
  // la suscripción como activa: no se da el mes ni se marca como cobrada.
  if (flowSubStatus === 1 && trialDays === 0) {
    // Status 1 = active: Flow already charged successfully.
    // Safe to activate full membership period.
    await prisma.$transaction(async (tx) => {
      const current = await tx.user.findUnique({
        where: { id: userId },
        select: { membershipExpiresAt: true }
      });

      const base = current?.membershipExpiresAt && current.membershipExpiresAt.getTime() > now.getTime()
        ? current.membershipExpiresAt
        : now;
      const expiresAt = addDays(base, config.membershipDays);

      await tx.user.update({
        where: { id: userId },
        data: { flowSubscriptionId: subscription.subscriptionId, membershipExpiresAt: expiresAt }
      });

      await tx.notification.create({
        data: {
          userId,
          type: "SUBSCRIPTION_RENEWED",
          data: { subscriptionId: subscription.subscriptionId, source: "flow_pac_charged" }
        }
      });
      await markPacCharge(userId, subscription.subscriptionId, tx);
    });

    console.log("[billing] Flow PAC subscription active (charged) — full membership activated", { userId, subscriptionId: subscription.subscriptionId });
  } else if (trialEnd && flowSubStatus !== 3 && flowSubStatus !== 4) {
    // Status 0 with trial: subscription in trial period.
    // Only grant access until trial ends — full membership activates via webhook
    // when Flow successfully charges after trial.
    await prisma.$transaction(async (tx) => {
      const current = await tx.user.findUnique({
        where: { id: userId },
        select: { membershipExpiresAt: true }
      });

      // Only set trial expiry if user doesn't already have a longer membership
      const currentExpiry = current?.membershipExpiresAt?.getTime() ?? 0;
      if (trialEnd!.getTime() > currentExpiry) {
        await tx.user.update({
          where: { id: userId },
          data: { flowSubscriptionId: subscription.subscriptionId, membershipExpiresAt: trialEnd }
        });
      } else {
        await tx.user.update({
          where: { id: userId },
          data: { flowSubscriptionId: subscription.subscriptionId }
        });
      }

      await tx.notification.create({
        data: {
          userId,
          type: "SUBSCRIPTION_RENEWED",
          data: {
            subscriptionId: subscription.subscriptionId,
            source: "flow_pac_trial",
            trialEnd: trialEnd!.toISOString(),
            bonusDays,
            previousExpiry: current?.membershipExpiresAt?.toISOString() ?? null,
          }
        }
      });
      // Para deshacer el bono si cancela antes del primer cobro.
      if (bonusDays > 0) {
        await markPacTrial(userId, subscription.subscriptionId, bonusDays, current?.membershipExpiresAt ?? null, tx);
      }
    });

    console.log("[billing] Flow PAC subscription in trial — access until trial end", { userId, subscriptionId: subscription.subscriptionId, trialEnd: trialEnd.toISOString(), bonusDays });
  } else {
    // Status 0 without trial, or status 2/3/4 — just save subscription ID.
    // Full activation happens when Flow webhook confirms payment.
    await prisma.user.update({
      where: { id: userId },
      data: { flowSubscriptionId: subscription.subscriptionId }
    });

    console.log("[billing] Flow PAC subscription created — waiting for webhook confirmation", { userId, subscriptionId: subscription.subscriptionId, flowSubStatus });
  }

  await logPacAttempt(userId, "subscription_created", { flowSubStatus: String(flowSubStatus ?? "") });
  return res.json({ subscriptionId: subscription.subscriptionId, subscription, trialDays, bonusDays });
}));

// Get subscription status for current user
billingRouter.get("/billing/subscription/status", requireAuth, asyncHandler(async (req, res) => {
  const userId = req.session.userId!;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      profileType: true,
      membershipExpiresAt: true,
      shopTrialEndsAt: true, trialContactCapAt: true,
      flowCustomerId: true,
      flowSubscriptionId: true,
      createdAt: true,
      needsTrialChoice: true,
      trialStartedAt: true,
    }
  });

  if (!user) return res.status(404).json({ error: "USER_NOT_FOUND" });

  // Try to get card info (may fail if migration hasn't run yet)
  let flowCardType: string | null = null;
  let flowCardLast4: string | null = null;
  try {
    const cardInfo = await prisma.user.findUnique({
      where: { id: userId },
      select: { flowCardType: true, flowCardLast4: true }
    });
    flowCardType = cardInfo?.flowCardType || null;
    flowCardLast4 = cardInfo?.flowCardLast4 || null;
  } catch {
    // Migration hasn't run yet — skip card info
  }

  const requiresPayment = ["PROFESSIONAL", "ESTABLISHMENT", "SHOP"].includes(user.profileType);
  
  if (!requiresPayment) {
    return res.json({
      requiresPayment: false,
      isActive: true,
      profileType: user.profileType
    });
  }

  const billing = await getBillingSettings();
  if (!billing.enabled) {
    // Cobro apagado desde el panel: nadie paga y todos los perfiles se ven.
    return res.json({
      requiresPayment: false,
      billingEnabled: false,
      isActive: true,
      profileType: user.profileType,
      subscriptionPrice: billing.priceClp,
    });
  }

  const now = new Date();
  const membershipActive = user.membershipExpiresAt ? user.membershipExpiresAt.getTime() > now.getTime() : false;
  // Con el tope de contactos, la prueba puede terminar antes de su fecha.
  const trialActive = user.shopTrialEndsAt
    ? user.shopTrialEndsAt.getTime() > now.getTime() && !trialEndedByContacts(user)
    : false;

  // Legacy fix: users registered before the trial fix have membershipExpiresAt set
  // but no shopTrialEndsAt. Detect them by checking if they ever had a PAID payment.
  const hasPaidPayment = await prisma.paymentIntent.count({
    where: {
      subscriberId: userId,
      purpose: { in: ["MEMBERSHIP_PLAN", "SHOP_PLAN"] },
      status: "PAID",
    },
  });
  // Con el PAC en prueba (tarjeta registrada, Flow todavía no cobra) la
  // membresía llega hasta el primer cobro, pero sigue siendo prueba.
  const pacInTrial = membershipActive && hasPaidPayment === 0 && Boolean(user.flowSubscriptionId)
    && !(await hasPacCharge(userId, user.flowSubscriptionId!));
  const isLegacyTrial = (membershipActive && !trialActive && hasPaidPayment === 0) || pacInTrial;
  const effectiveTrialActive = trialActive || isLegacyTrial;
  const effectiveMembershipActive = isLegacyTrial ? false : membershipActive;
  // Además de membresía y prueba, cuenta la gracia general que se da al
  // encender el cobro y los días de prueba desde que se creó el perfil.
  const accessDays = remainingAccessDays(user, now);
  const isActive = effectiveMembershipActive || effectiveTrialActive || accessDays > 0;
  const grace = graceEndsAt(billing);
  const inGrace = !isBillingEnforced(billing, now);

  // Calculate days remaining
  let daysRemaining = 0;
  if (membershipActive && user.membershipExpiresAt) {
    daysRemaining = Math.ceil((user.membershipExpiresAt.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
  } else if (trialActive && user.shopTrialEndsAt) {
    daysRemaining = Math.ceil((user.shopTrialEndsAt.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
  } else {
    daysRemaining = accessDays;
  }

  // Get recent payment intents
  const recentPayments = await prisma.paymentIntent.findMany({
    where: {
      subscriberId: userId,
      purpose: { in: ["MEMBERSHIP_PLAN", "SHOP_PLAN"] }
    },
    orderBy: { createdAt: "desc" },
    take: 5,
    select: {
      id: true,
      status: true,
      amount: true,
      paidAt: true,
      createdAt: true
    }
  });

  // If flowSubscriptionId is missing but flowCustomerId exists, try to find subscription in Flow
  let resolvedSubscriptionId = user.flowSubscriptionId;
  if (!resolvedSubscriptionId && user.flowCustomerId && billing.flowPlanId) {
    try {
      const subs = await listFlowSubscriptions({ planId: billing.flowPlanId, status: 1 });
      const activeSub = subs.data?.find((s) => s.customerId === user.flowCustomerId);
      if (activeSub) {
        console.log("[billing] found Flow subscription via list fallback", { userId, subscriptionId: activeSub.subscriptionId, customerId: user.flowCustomerId });
        resolvedSubscriptionId = activeSub.subscriptionId;
        // Store it so we don't need the fallback next time
        await prisma.user.update({
          where: { id: userId },
          data: { flowSubscriptionId: activeSub.subscriptionId }
        });
      }
    } catch (err: any) {
      console.error("[billing] subscription list fallback failed", { error: err?.message });
    }
  }

  // Check Flow subscription status if available
  let flowSubscriptionStatus: string | null = null;
  if (resolvedSubscriptionId) {
    try {
      const flowSub = await getFlowSubscription(resolvedSubscriptionId);
      const statusNum = Number(flowSub.status);
      // Flow statuses: 0=created/trial, 1=active, 2=past_due, 3=cancelled, 4=completed
      // Only 3 (cancelled) and 4 (completed) mean PAC is truly off.
      // 0 (trial), 1 (active), 2 (past_due) all mean the subscription is still alive.
      flowSubscriptionStatus = (statusNum === 3 || statusNum === 4) ? "canceled" : "active";
    } catch (err: any) {
      console.error("[billing] getFlowSubscription failed, assuming active", { subscriptionId: resolvedSubscriptionId, error: err?.message });
      // Fail-open: if we have a subscriptionId stored, assume it's active
      // rather than hiding PAC status due to a transient API error
      flowSubscriptionStatus = "active";
    }
  }

  return res.json({
    requiresPayment: true,
    isActive,
    membershipActive: effectiveMembershipActive,
    trialActive: effectiveTrialActive,
    daysRemaining,
    membershipExpiresAt: user.membershipExpiresAt?.toISOString() || null,
    shopTrialEndsAt: user.shopTrialEndsAt?.toISOString() || null,
    profileType: user.profileType,
    subscriptionPrice: billing.priceClp,
    billingEnabled: true,
    inGrace,
    graceEndsAt: inGrace && grace ? grace.toISOString() : null,
    recentPayments,
    flowCustomerId: user.flowCustomerId || null,
    flowSubscriptionId: resolvedSubscriptionId || null,
    flowSubscriptionStatus,
    flowCardType,
    flowCardLast4,
    needsTrialChoice: pendingTrialChoice(user, billing),
    // Tope de contactos de la prueba (null si no aplica: sin tope, pagada o con tarjeta).
    trialContacts:
      billing.trialContactLimit > 0 && !effectiveMembershipActive && !user.flowSubscriptionId
        ? {
            used: trialEndedByContacts(user, billing)
              ? billing.trialContactLimit
              : Math.min(await trialContactCount(user), billing.trialContactLimit),
            limit: billing.trialContactLimit,
            endedAt: trialEndedByContacts(user, billing) ? user.trialContactCapAt!.toISOString() : null,
          }
        : null,
    // Bono por activar el PAC: días extra de prueba que gana hoy si registra
    // la tarjeta (0 si ya no le suma nada) y hasta cuándo quedaría.
    cardTrial: (() => {
      const end = cardTrialEndsAt(user);
      const { bonusDays, bonusEndsAt } = pacTrialDays(user, now);
      return {
        days: billing.trialChoiceEnabled && billing.cardTrialDays > billing.trialDays ? billing.cardTrialDays : 0,
        trialDays: billing.trialDays,
        endsAt: end?.toISOString() ?? null,
        bonusDays: flowSubscriptionStatus === "active" ? 0 : bonusDays,
        bonusEndsAt: flowSubscriptionStatus === "active" ? null : bonusEndsAt?.toISOString() ?? null,
      };
    })(),
  });
}));

// ── Cancel Flow subscription (PAC) ──────────────────────────────────────────

billingRouter.post("/billing/subscription/cancel", requireAuth, asyncHandler(async (req, res) => {
  const userId = req.session.userId!;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, flowSubscriptionId: true }
  });
  if (!user) return res.status(404).json({ error: "USER_NOT_FOUND" });
  if (!user.flowSubscriptionId) {
    return res.status(400).json({ error: "NO_SUBSCRIPTION", message: "No tienes una suscripción activa para cancelar" });
  }

  // Si cancela antes del primer cobro, pierde el bono de prueba por tarjeta:
  // vuelve a la prueba normal (o a la membresía que tenía antes de activar).
  // Así no se puede registrar la tarjeta, cancelar al tiro y quedarse con los
  // días extra. En ese caso se cancela de inmediato en Flow (no hay nada pagado
  // que conservar): así puede volver a activarlo y la app no lo muestra activo.
  const subscriptionId = user.flowSubscriptionId;
  const pacTrial = await getPacTrial(userId, subscriptionId);
  const removeBonus = Boolean(pacTrial && pacTrial.bonusDays > 0 && !(await hasPacCharge(userId, subscriptionId)));

  try {
    // Cancel at period end so the user keeps access until expiry
    await cancelFlowSubscription(user.flowSubscriptionId, !removeBonus);
  } catch (err: any) {
    // If already canceled or not found, treat as success (idempotent)
    const errMsg = err?.message || "";
    const alreadyCanceled = errMsg.includes("canceled") || errMsg.includes("cancelled") || err?.payload?.code === 7003;
    if (!alreadyCanceled) {
      console.error("[billing] cancel subscription failed", { userId, subscriptionId: user.flowSubscriptionId, error: errMsg });
      return res.status(500).json({ error: "CANCEL_FAILED", message: "No se pudo cancelar la suscripción. Intenta de nuevo." });
    }
    console.log("[billing] subscription already canceled (idempotent)", { userId, subscriptionId: user.flowSubscriptionId });
  }

  if (removeBonus) {
    const previous = pacTrial!.previousExpiry;
    await prisma.user.update({ where: { id: userId }, data: { membershipExpiresAt: previous, flowSubscriptionId: null } });
    console.log("[billing] PAC canceled during card trial — bonus removed", { userId, subscriptionId, restoredExpiry: previous?.toISOString() ?? null });
    return res.json({
      ok: true,
      bonusRemoved: true,
      message: "Listo, cancelaste el pago automático y no se te cobró nada. Como fue antes del primer cobro, vuelves a tu prueba normal.",
    });
  }

  console.log("[billing] subscription canceled", { userId, subscriptionId });
  return res.json({ ok: true, message: "Tu suscripción se canceló. Mantendrás acceso hasta el fin del periodo actual." });
}));
