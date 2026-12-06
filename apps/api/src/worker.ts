import "dotenv/config";
import { runStatsAlerts } from "./mcp/stats/alerts";
import { sendWeeklyReport, weeklyConfig } from "./mcp/stats/weekly";
import cron from "node-cron";
import { syncStaleCafes } from "./cafes/service";
import { prisma } from "./db";
import { sendBillingNoticeEmail, sendExpiryEmail, smtpEnabled } from "./worker/email";
import { tickPlanOffNotices } from "./worker/planOffNotices";
import { PAID_PROFILE_TYPES, getBillingSettings, graceEndsAt, hasPacCharge, trialEndMs, trialOverWhere } from "./lib/billingSettings";
import { tickTrialContacts } from "./worker/trialContacts";
import { getFlowSubscription } from "./khipu/client";
import { config } from "./config";
import {
  sendNoPhotoReminder,
  sendInactiveProfileReminder,
  sendVideocallConfigReminder,
  sendReferralCampaignEmail,
  sendUnreadMessagesEmail,
} from "./lib/notificationEmail";
import { buildUnsubscribeUrl } from "./lib/emailPrefsToken";
import { sendInAppAndPush } from "./lib/sendReminder";
import { expireEncounterRequests } from "./encounters/service";
import { randomBytes } from "crypto";
import { calculateReferralPayout } from "./referral/payout";
import { validatePendingRedemptions } from "./referral/redeem";
import { releaseExpiredHolds, warnUpcomingReleases } from "./market/orders";

function cryptoSuffix(len: number): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(len);
  let result = "";
  for (let i = 0; i < len; i++) {
    result += chars[bytes[i] % chars.length];
  }
  return result;
}

/* ─── Mutex: prevent concurrent ticks ─── */

let tickRunning = false;

/* ─── Anti-spam: DB-backed deduplication ─── */

async function wasReminderSent(userId: string, type: string): Promise<boolean> {
  const existing = await prisma.reminderLog.findUnique({
    where: { userId_type: { userId, type } },
  });
  return !!existing;
}

async function markReminderSent(userId: string, type: string): Promise<void> {
  await prisma.reminderLog.upsert({
    where: { userId_type: { userId, type } },
    update: { createdAt: new Date() },
    create: { userId, type },
  });
}

/* ─── Safe send: wraps email + push, always marks as sent ─── */

async function safeSend(
  userId: string,
  reminderType: string,
  label: string,
  emailFn: () => Promise<void>,
  pushOpts: { type: string; title: string; body: string; url: string },
) {
  // Double-check right before sending (DB is the source of truth)
  if (await wasReminderSent(userId, reminderType)) return;

  // Mark FIRST to prevent duplicates from concurrent/crashed ticks
  await markReminderSent(userId, reminderType);

  try {
    await Promise.allSettled([
      emailFn(),
      sendInAppAndPush(userId, pushOpts),
    ]);
    console.log(`[worker] ${label} sent`);
  } catch (err) {
    console.error(`[worker] ${label} failed`, err);
    // Already marked — won't retry. Better 0 emails than infinite retries.
  }
}

/* ─── 1. Membership expiry (3 days before) ─── */
/* Uses type key with month+year so renewals get a fresh reminder */

async function tickMembershipExpiry() {
  if (!smtpEnabled()) return;
  // Con el cobro apagado no hay nada que renovar.
  if (!(await getBillingSettings()).enabled) return;

  const now = new Date();
  const in3 = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);

  const soon = await prisma.user.findMany({
    where: {
      membershipExpiresAt: {
        gte: new Date(in3.getTime() - 12 * 60 * 60 * 1000),
        lte: new Date(in3.getTime() + 12 * 60 * 60 * 1000),
      },
    },
    select: { id: true, email: true, membershipExpiresAt: true },
    take: 200,
  });

  for (const u of soon) {
    // Include expiry month in type key so renewals get a new reminder
    const expiryKey = `membership_expiry_${u.membershipExpiresAt!.toISOString().slice(0, 7)}`;
    if (await wasReminderSent(u.id, expiryKey)) continue;

    await markReminderSent(u.id, expiryKey);
    try {
      await sendExpiryEmail(u.email, u.membershipExpiresAt!);
      console.log(`[worker] membership expiry sent to ${u.email}`);
    } catch (err) {
      console.error(`[worker] membership expiry failed for ${u.email}`, err);
    }
  }
}

/* ─── 2. No photos (5h–7 days after registration) ─── */
/* Only nudge recent signups, not people from months ago */

async function tickNoPhotoReminder() {
  const now = new Date();
  const fiveHoursAgo = new Date(now.getTime() - 5 * 60 * 60 * 1000);
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

  const professionals = await prisma.user.findMany({
    where: {
      profileType: "PROFESSIONAL",
      isActive: true,
      createdAt: { gte: sevenDaysAgo, lte: fiveHoursAgo },
      avatarUrl: null,
      coverUrl: null,
    },
    select: { id: true, email: true, displayName: true },
    take: 100,
  });

  for (const p of professionals) {
    if (await wasReminderSent(p.id, "no_photo")) continue;

    // Also check gallery media
    const mediaCount = await prisma.profileMedia.count({
      where: { ownerId: p.id, type: "IMAGE" },
    });
    if (mediaCount > 0) {
      // Has gallery photos — mark as sent so we never check again
      await markReminderSent(p.id, "no_photo");
      continue;
    }

    await safeSend(
      p.id,
      "no_photo",
      `no-photo reminder to ${p.email}`,
      () => sendNoPhotoReminder(p.email, p.displayName),
      {
        type: "REMINDER_NO_PHOTO",
        title: "¡Sube tu primera foto!",
        body: "Los perfiles con fotos reciben hasta 10x más visitas. Sube tu primera foto ahora.",
        url: "/dashboard/services",
      },
    );
  }
}

/* ─── 3. Inactive profiles (48h–30 days without login) ─── */
/* Only nudge recent inactivity, not abandoned accounts */

async function tickInactiveReminder() {
  const now = new Date();
  const fortyEightHoursAgo = new Date(now.getTime() - 48 * 60 * 60 * 1000);
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

  const inactive = await prisma.user.findMany({
    where: {
      profileType: "PROFESSIONAL",
      isActive: true,
      OR: [
        { lastSeen: { gte: thirtyDaysAgo, lt: fortyEightHoursAgo } },
        { lastSeen: null, createdAt: { gte: thirtyDaysAgo, lt: fortyEightHoursAgo } },
      ],
    },
    select: { id: true, email: true, displayName: true },
    take: 100,
  });

  for (const p of inactive) {
    if (await wasReminderSent(p.id, "inactive_48h")) continue;

    await safeSend(
      p.id,
      "inactive_48h",
      `inactive reminder to ${p.email}`,
      () => sendInactiveProfileReminder(p.email, p.displayName),
      {
        type: "REMINDER_INACTIVE",
        title: "Te extrañamos en UZEED",
        body: "Hace más de 48h que no ingresas. Tus clientes te están buscando.",
        url: "/",
      },
    );
  }
}

/* ─── 4. Videocall tag but not configured ─── */

async function tickVideocallConfigReminder() {
  const professionals = await prisma.user.findMany({
    where: {
      profileType: "PROFESSIONAL",
      isActive: true,
      OR: [
        { serviceTags: { hasSome: ["videollamada", "videollamadas", "Videollamada", "Videollamadas"] } },
        { profileTags: { hasSome: ["videollamada", "videollamadas", "Videollamada", "Videollamadas"] } },
      ],
    },
    select: { id: true, email: true, displayName: true },
    take: 100,
  });

  for (const p of professionals) {
    if (await wasReminderSent(p.id, "videocall_config")) continue;

    const vcConfig = await prisma.videocallConfig.findUnique({
      where: { professionalId: p.id },
    });

    const isConfigured =
      vcConfig &&
      vcConfig.pricePerMinute > 0 &&
      vcConfig.isActive &&
      Array.isArray(vcConfig.availableSlots) &&
      (vcConfig.availableSlots as unknown[]).length > 0;

    if (isConfigured) {
      // Already configured — mark so we never check again
      await markReminderSent(p.id, "videocall_config");
      continue;
    }

    await safeSend(
      p.id,
      "videocall_config",
      `videocall config reminder to ${p.email}`,
      () => sendVideocallConfigReminder(p.email, p.displayName),
      {
        type: "REMINDER_VIDEOCALL_CONFIG",
        title: "Configura tus videollamadas",
        body: "Agregaste videollamadas pero no configuraste horarios ni precios.",
        url: "/videocall",
      },
    );
  }
}

/* ─── 5. Expire stale PENDING payment intents ─── */
/* Flow payments that were never completed (user abandoned checkout) */

async function tickExpireStalePendingIntents() {
  const now = new Date();
  // Expire PENDING Flow payment intents older than 2 hours
  const twoHoursAgo = new Date(now.getTime() - 2 * 60 * 60 * 1000);

  const expired = await prisma.paymentIntent.updateMany({
    where: {
      status: "PENDING",
      method: "FLOW",
      createdAt: { lt: twoHoursAgo },
    },
    data: { status: "EXPIRED" },
  });

  if (expired.count > 0) {
    console.log(`[worker] expired ${expired.count} stale PENDING payment intents`);
  }

  // Clean up stale PendingGoldRegistration records (never completed payment)
  const staleGold = await prisma.pendingGoldRegistration.updateMany({
    where: {
      status: "PENDING",
      createdAt: { lt: twoHoursAgo },
    },
    data: { status: "EXPIRED" },
  });

  if (staleGold.count > 0) {
    console.log(`[worker] expired ${staleGold.count} stale PendingGoldRegistration records`);
  }
}

/**
 * Catch missed PAC webhooks for U-Mate direct subscriptions: if the period is
 * about to end (or already ended), query Flow to see whether the recurring
 * charge succeeded. If it did, extend `currentPeriodEnd` by 30 days and credit
 * the creator. If the Flow subscription was cancelled/completed, mark it EXPIRED.
 */
async function tickSyncUmatePacSubscriptions() {
  const now = new Date();
  const twoDaysFromNow = new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000);
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

  const subs = await prisma.umateDirectSubscription.findMany({
    where: {
      flowSubscriptionId: { not: null },
      status: { in: ["ACTIVE", "CANCELLED", "PAST_DUE"] },
      currentPeriodEnd: { gte: sevenDaysAgo, lte: twoDaysFromNow },
    },
    select: {
      id: true, creatorId: true, userId: true, priceCLP: true,
      status: true, cancelAtPeriodEnd: true,
      flowSubscriptionId: true, currentPeriodEnd: true,
    },
    take: 100,
  });

  if (subs.length === 0) return;

  // Load economics config once
  const platformCfg = await prisma.platformConfig.findMany({
    where: { key: { in: ["umate_platform_commission_pct", "umate_iva_pct"] } },
  });
  const platformCommPct = Number(platformCfg.find((c) => c.key === "umate_platform_commission_pct")?.value ?? "15");
  const ivaPct = Number(platformCfg.find((c) => c.key === "umate_iva_pct")?.value ?? "19");

  for (const sub of subs) {
    try {
      const flowSub = await getFlowSubscription(sub.flowSubscriptionId!);
      const statusNum = Number(flowSub.status);
      // 0=trial, 1=active, 2=past_due, 3=cancelled, 4=completed

      if (statusNum === 3 || statusNum === 4) {
        // Flow says the subscription is over — expire the U-Mate row if its period already ended
        if (sub.currentPeriodEnd && sub.currentPeriodEnd.getTime() < now.getTime() && sub.status !== "EXPIRED") {
          await prisma.umateDirectSubscription.update({
            where: { id: sub.id },
            data: { status: "EXPIRED" },
          });
          await prisma.umateCreator.update({
            where: { id: sub.creatorId },
            data: { subscriberCount: { decrement: 1 } },
          }).catch(() => {});
          console.log("[worker] umate direct sub expired", { subId: sub.id });
        }
        continue;
      }

      if (statusNum === 2 && sub.status !== "PAST_DUE") {
        await prisma.umateDirectSubscription.update({
          where: { id: sub.id },
          data: { status: "PAST_DUE" },
        });
        console.log("[worker] umate direct sub past_due", { subId: sub.id });
        continue;
      }

      // Status 1: Flow reports active charge. If the local period already ended or is about to,
      // the webhook may have been missed — extend now.
      if (statusNum === 1 && sub.currentPeriodEnd && sub.currentPeriodEnd.getTime() < now.getTime()) {
        const gross = sub.priceCLP;
        const ivaAmount = Math.round(gross * ivaPct / (100 + ivaPct));
        const netAfterIva = gross - ivaAmount;
        const platformFee = Math.round(netAfterIva * platformCommPct / 100);
        const creatorPayout = netAfterIva - platformFee;
        const newPeriodEnd = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

        await prisma.$transaction(async (tx) => {
          await tx.umateDirectSubscription.update({
            where: { id: sub.id },
            data: {
              currentPeriodStart: now,
              currentPeriodEnd: newPeriodEnd,
              status: "ACTIVE",
            },
          });
          await tx.umateCreator.update({
            where: { id: sub.creatorId },
            data: {
              pendingBalance: { increment: creatorPayout },
              totalEarned: { increment: creatorPayout },
            },
          });
          await tx.umateLedgerEntry.create({
            data: {
              creatorId: sub.creatorId,
              type: "SLOT_ACTIVATION",
              grossAmount: gross,
              platformFee,
              ivaAmount,
              creatorPayout,
              netAmount: creatorPayout,
              description: `Renovación PAC (sync worker) — $${gross.toLocaleString("es-CL")} CLP`,
              referenceId: sub.id,
              referenceType: "direct_subscription",
            },
          });
          await tx.notification.create({
            data: {
              userId: sub.userId,
              type: "SUBSCRIPTION_RENEWED",
              data: { umateDirectSubscriptionId: sub.id, source: "umate_pac_sync_worker" },
            },
          });
        });
        console.log("[worker] umate direct sub renewed (missed webhook)", { subId: sub.id, newPeriodEnd: newPeriodEnd.toISOString() });
      }
    } catch (err: any) {
      console.error("[worker] umate PAC sync failed for sub", { subId: sub.id, err: err?.message });
    }
  }
}

/**
 * Catch missed PAC webhooks: for users with active Flow subscriptions
 * whose membership is about to expire or already expired, verify with
 * Flow and extend if the subscription is still alive.
 */
async function tickSyncPacSubscriptions() {
  const now = new Date();
  // Check users whose membership expires within 2 days or already expired (up to 7 days ago)
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const twoDaysFromNow = new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000);

  const users = await prisma.user.findMany({
    where: {
      flowSubscriptionId: { not: null },
      membershipExpiresAt: { gte: sevenDaysAgo, lte: twoDaysFromNow },
    },
    select: { id: true, flowSubscriptionId: true, membershipExpiresAt: true },
    take: 50,
  });

  if (users.length === 0) return;

  for (const user of users) {
    try {
      const flowSub = await getFlowSubscription(user.flowSubscriptionId!);
      const statusNum = Number(flowSub.status);
      // Antes del primer cobro (PAC en prueba, p. ej. con el bono por tarjeta)
      // no se regala un mes: si Flow no logró cobrar al terminar la prueba, el
      // perfil deja de mostrarse hasta que llegue el webhook del pago.
      if (!(await hasPacCharge(user.id, user.flowSubscriptionId!))) continue;
      // If subscription is alive (not canceled/completed) and membership already expired or about to
      if (statusNum !== 3 && statusNum !== 4 && user.membershipExpiresAt && user.membershipExpiresAt.getTime() < now.getTime()) {
        // Membership expired but PAC is alive — webhook was missed, extend now
        const base = now;
        const expiresAt = new Date(base.getTime() + config.membershipDays * 24 * 60 * 60 * 1000);
        await prisma.user.update({
          where: { id: user.id },
          data: { membershipExpiresAt: expiresAt },
        });
        await prisma.notification.create({
          data: {
            userId: user.id,
            type: "SUBSCRIPTION_RENEWED",
            data: { subscriptionId: user.flowSubscriptionId, source: "pac_sync_worker", previousExpiry: user.membershipExpiresAt.toISOString() },
          },
        });
        console.log("[worker] PAC sync: extended membership (missed webhook)", { userId: user.id, newExpiry: expiresAt.toISOString() });
      }
    } catch (err: any) {
      console.error("[worker] PAC sync failed for user", { userId: user.id, error: err?.message });
    }
  }
}

/* ─── 6. Gold plan renewal reminder (24h before expiry) ─── */

/* ─── Cobro recién encendido: aviso a quienes no tienen plan ───
   Uno al encender (cuánta gracia tienen) y otro cuando faltan menos de 48 h.
   Las claves llevan la fecha de encendido: si se apaga y se vuelve a encender,
   se avisa de nuevo. */
async function tickBillingNotices() {
  const s = await getBillingSettings();
  const grace = graceEndsAt(s);
  if (!s.enabled || !s.enabledAt || !grace) return;
  const now = new Date();
  if (grace.getTime() <= now.getTime()) return;

  const lastCall = grace.getTime() - now.getTime() < 48 * 60 * 60 * 1000;
  const key = `${lastCall ? "billing_lastcall" : "billing_start"}_${s.enabledAt.toISOString().slice(0, 16)}`;
  const graceText = grace.toLocaleDateString("es-CL", { day: "numeric", month: "long", timeZone: "America/Santiago" });
  const price = `$${s.priceClp.toLocaleString("es-CL")}`;

  const users = await prisma.user.findMany({
    where: {
      profileType: { in: [...PAID_PROFILE_TYPES] },
      isActive: true,
      // Sin plan vigente. No se usa NOT: con columnas NULL, `NOT (x > now)`
      // descarta justo a quienes nunca pagaron.
      AND: [
        { OR: [{ membershipExpiresAt: null }, { membershipExpiresAt: { lte: now } }] },
        trialOverWhere(now, s),
      ],
    },
    select: { id: true, email: true },
    take: 1000,
  });

  const title = lastCall ? "Último aviso: activa tu plan" : "Comienza el cobro de membresías";
  const body = lastCall
    ? `Tu perfil deja de mostrarse el ${graceText} si no activas tu plan (${price}/mes).`
    : `Desde ahora publicar cuesta ${price} al mes. Tu perfil sigue visible hasta el ${graceText}: activa tu plan antes para no dejar de aparecer.`;

  let sent = 0;
  for (const u of users) {
    if (await wasReminderSent(u.id, key)) continue;
    await markReminderSent(u.id, key);
    try {
      await sendInAppAndPush(u.id, { type: "SUBSCRIPTION_STARTED", title, body, url: "/pago", tag: key });
      if (u.email) {
        await sendBillingNoticeEmail(u.email, {
          subject: title,
          text: `${body}\n\nActívalo aquí: ${config.appUrl.replace(/\/$/, "")}/pago`,
        });
      }
      sent++;
    } catch (err) {
      console.error(`[worker] billing notice failed for ${u.id}`, err);
    }
  }
  if (sent) console.log(`[worker] billing notices (${key}) sent: ${sent}`);
}

/* ─── Prueba gratis por terminar (cobro encendido) ───
   Sin esto, un perfil en prueba dejaba de mostrarse el día que vencía sin
   que nadie le avisara. Se avisa 3 días antes y el día que vence, en la app,
   por push y por correo. El fin real es el mayor entre shopTrialEndsAt,
   createdAt + días de prueba y el fin de la gracia general. */
export async function tickTrialEnding() {
  const s = await getBillingSettings();
  if (!s.enabled) return;
  const now = new Date();
  const DAY = 24 * 60 * 60 * 1000;
  const horizon = new Date(now.getTime() + 3 * DAY);
  const trialMs = s.trialDays * DAY;
  const grace = graceEndsAt(s);

  const candidates = await prisma.user.findMany({
    where: {
      profileType: { in: [...PAID_PROFILE_TYPES] },
      isActive: true,
      // Quien no eligió su prueba recibe otros avisos (worker/planOffNotices).
      ...(s.trialChoiceEnabled ? { needsTrialChoice: false } : {}),
      OR: [{ membershipExpiresAt: null }, { membershipExpiresAt: { lte: now } }],
      // Si la prueba ya terminó por contactos, el aviso es el de planOffNotices.
      ...(s.trialContactLimit > 0 ? { trialContactCapAt: null } : {}),
      AND: [
        {
          OR: [
            { shopTrialEndsAt: { gt: now, lte: horizon } },
            { createdAt: { gt: new Date(now.getTime() - trialMs), lte: new Date(horizon.getTime() - trialMs) } },
          ],
        },
      ],
    },
    select: { id: true, email: true, shopTrialEndsAt: true, trialContactCapAt: true, createdAt: true, trialStartedAt: true, flowSubscriptionId: true },
    take: 1000,
  });

  const price = `$${s.priceClp.toLocaleString("es-CL")}`;
  const appUrl = config.appUrl.replace(/\/$/, "");
  for (const u of candidates) {
    const end = new Date(
      Math.max(trialEndMs(u, s), grace?.getTime() ?? 0),
    );
    const left = end.getTime() - now.getTime();
    if (left <= 0 || left > 3 * DAY) continue;
    const lastDay = left <= DAY;
    const key = `trial_ending_${lastDay ? "last" : "3d"}_${end.toISOString().slice(0, 10)}`;
    if (await wasReminderSent(u.id, key)) continue;
    await markReminderSent(u.id, key);
    const when = end.toLocaleDateString("es-CL", { day: "numeric", month: "long", timeZone: "America/Santiago" });
    const title = lastDay ? "Tu prueba gratis termina hoy" : "Tu prueba gratis termina pronto";
    // Si todavía le sirve el bono por registrar la tarjeta (PAC), se le ofrece:
    // sigue gratis hasta el fin de la prueba con tarjeta y el cobro es automático.
    const cardEnd = s.trialChoiceEnabled && s.cardTrialDays > s.trialDays && !u.flowSubscriptionId
      ? new Date((u.trialStartedAt ?? u.createdAt).getTime() + s.cardTrialDays * DAY)
      : null;
    const offerCard = Boolean(cardEnd && cardEnd.getTime() - end.getTime() >= DAY);
    const cardWhen = cardEnd?.toLocaleDateString("es-CL", { day: "numeric", month: "long", timeZone: "America/Santiago" });
    const body = offerCard
      ? `Tu perfil se oculta el ${when}. Si registras tu tarjeta, sigues gratis hasta el ${cardWhen}. Recién ese día parte el cobro de ${price} al mes.`
      : `Tu perfil deja de mostrarse el ${when} si no activas tu plan (desde ${price} al mes).`;
    const path = offerCard ? "/pago" : "/planes";
    await sendInAppAndPush(u.id, { type: "SUBSCRIPTION_RENEWED", title, body, url: path, tag: key }).catch(() => undefined);
    if (u.email) {
      await sendBillingNoticeEmail(u.email, {
        subject: title,
        text: `${body}\n\nActívalo aquí: ${appUrl}${path}`,
      }).catch(() => undefined);
    }
  }
}

/* ─── 7. Auto-send referral campaign email 2h after creator registration ─── */

async function tickReferralWelcomeEmail() {
  const now = new Date();
  const twoHoursAgo = new Date(now.getTime() - 2 * 60 * 60 * 1000);

  // Fetch creators/professionals registered 2h+ ago who haven't received the email.
  // No date floor: covers both new and existing users. The ReminderLog
  // ("referral_welcome_2h") persists in DB so redeploys never re-send.
  // Processes 50 per tick to spread the load across hours.
  const creators = await prisma.user.findMany({
    where: {
      profileType: { in: ["CREATOR", "PROFESSIONAL"] },
      isActive: true,
      email: { not: "" },
      createdAt: { lte: twoHoursAgo },
    },
    select: {
      id: true,
      email: true,
      username: true,
      displayName: true,
      creatorReferralCode: { select: { code: true } },
    },
    take: 50,
  });

  for (const user of creators) {
    if (await wasReminderSent(user.id, "referral_welcome_2h")) continue;

    // Auto-generate referral code if needed
    let code = user.creatorReferralCode?.code;
    if (!code) {
      const clean = (user.username || "REF")
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "")
        .slice(0, 4);
      code = `${clean}${cryptoSuffix(4)}`;

      // Ensure uniqueness
      let attempts = 0;
      while (attempts < 10) {
        const existing = await prisma.creatorReferralCode.findUnique({ where: { code } });
        if (!existing) break;
        code = `${clean}${cryptoSuffix(5)}`;
        attempts++;
      }

      const refCode = await prisma.creatorReferralCode.create({
        data: { creatorId: user.id, code },
      });

      // Create initial cycle
      await prisma.referralCycle.create({
        data: {
          referralCodeId: refCode.id,
          cycleStart: now,
          cycleEnd: new Date(now.getTime() + 20 * 24 * 60 * 60 * 1000),
          status: "ACTIVE",
        },
      });
    }

    await safeSend(
      user.id,
      "referral_welcome_2h",
      `referral welcome to ${user.email}`,
      () => sendReferralCampaignEmail(user.email, {
        displayName: user.displayName,
        referralCode: code!,
      }),
      {
        type: "REFERRAL_WELCOME" as any,
        title: "Gana dinero invitando creadoras",
        body: `Tu codigo de referido es ${code}. Gana hasta $650.000 por ciclo.`,
        url: "/dashboard/referidos",
      },
    );
  }
}

/* ─── 7. Validate pending referral redemptions ─── */

async function tickReferralValidation() {
  const count = await validatePendingRedemptions();
  if (count > 0) {
    console.log(`[worker/referral] validated ${count} pending redemptions`);
  }
}

/* ─── 7. Referral cycle expiry (20-day cycles) ─── */

async function tickReferralCycles() {
  const now = new Date();

  // Find ACTIVE cycles whose cycleEnd has passed
  const expiredCycles = await prisma.referralCycle.findMany({
    where: {
      status: "ACTIVE",
      cycleEnd: { lt: now },
    },
    include: {
      referralCode: {
        select: { id: true, creatorId: true },
      },
    },
    take: 100,
  });

  for (const cycle of expiredCycles) {
    // Count only VALIDATED redemptions for this cycle
    const referralCount = await prisma.referralRedemption.count({
      where: { cycleId: cycle.id, status: "VALIDATED" },
    });

    const payout = calculateReferralPayout(referralCount);

    if (payout.qualifies) {
      // Mark as PENDING_PAYMENT with calculated amounts
      await prisma.referralCycle.update({
        where: { id: cycle.id },
        data: {
          status: "PENDING_PAYMENT",
          totalReferrals: referralCount,
          baseAmount: payout.baseAmount,
          bonusAmount: payout.bonusAmount,
          totalAmount: payout.totalAmount,
        },
      });

      console.log(
        `[worker/referral] cycle ${cycle.id} → PENDING_PAYMENT: ${referralCount} referrals, $${payout.totalAmount} CLP`,
      );
    } else {
      // Did not meet minimum — mark as EXPIRED
      await prisma.referralCycle.update({
        where: { id: cycle.id },
        data: {
          status: "EXPIRED",
          totalReferrals: referralCount,
          baseAmount: 0,
          bonusAmount: 0,
          totalAmount: 0,
        },
      });

      console.log(
        `[worker/referral] cycle ${cycle.id} → EXPIRED: only ${referralCount} referrals (min 10)`,
      );
    }

    // Create a new ACTIVE cycle for the creator (day 21 = fresh start)
    const newCycleEnd = new Date(now.getTime() + 20 * 24 * 60 * 60 * 1000);
    await prisma.referralCycle.create({
      data: {
        referralCodeId: cycle.referralCode.id,
        cycleStart: now,
        cycleEnd: newCycleEnd,
        status: "ACTIVE",
      },
    });
  }

  if (expiredCycles.length > 0) {
    console.log(`[worker/referral] processed ${expiredCycles.length} expired cycles`);
  }
}

/* ─── Marketplace: liberar pagos retenidos vencidos ─── */
/* Si la clienta nunca marca "recibido", la vendedora igual cobra pasados los
   días de retención configurados en el panel. */

async function tickMarketAutoRelease() {
  // Primero el aviso: quien no recibió su pedido tiene que enterarse antes de
  // que el dinero deje de estar retenido, no después.
  const warned = await warnUpcomingReleases();
  if (warned > 0) console.log(`[worker/market] ${warned} aviso(s) de liberación próxima`);

  const released = await releaseExpiredHolds();
  if (released > 0) console.log(`[worker/market] ${released} pago(s) liberados automáticamente`);
}

/* ─── Estadísticas: alertas configurables e informe semanal ─── */

async function tickStatsAlerts() {
  const fired = await runStatsAlerts();
  if (fired > 0) console.log(`[worker/stats] ${fired} alerta(s) disparada(s)`);
}

async function weeklyStatsReportTick() {
  const cfg = await weeklyConfig();
  if (!cfg.enabled) return;
  const result = await sendWeeklyReport();
  console.log(`[worker/stats] informe semanal enviado a ${result.enviados.length} destinatario(s)`);
}

/* ─── Main tick: runs all checks independently ─── */

/**
 * Compras de tokens con Flow que se empezaron y nunca se pagaron (la persona
 * cerró el pago, o eran pruebas): quedaban PENDIENTES para siempre, sumaban
 * al contador de "depósitos pendientes" del admin y no se podían rechazar
 * (Flow es automático). Pasados 2 días el pago ya no puede llegar: se cierran.
 */
async function tickStaleFlowDeposits() {
  const cutoff = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
  const { count } = await prisma.tokenDeposit.updateMany({
    where: { method: "FLOW", status: "PENDING", createdAt: { lt: cutoff } },
    data: { status: "REJECTED", reviewedAt: new Date(), rejectReason: "Pago con Flow no completado" },
  });
  if (count) console.log(`[worker] ${count} Flow deposits closed (never paid)`);
}

async function tick() {
  if (tickRunning) {
    console.log("[worker] tick already running, skipping");
    return;
  }
  tickRunning = true;
  console.log("[worker] tick started at", new Date().toISOString());

  try {
    // Each task runs independently — one failure doesn't block others
    const tasks = [
      { name: "membershipExpiry", fn: tickMembershipExpiry },
      { name: "staleFlowDeposits", fn: tickStaleFlowDeposits },
      { name: "billingNotices", fn: tickBillingNotices },
      { name: "trialContacts", fn: tickTrialContacts },
      { name: "trialEnding", fn: tickTrialEnding },
      { name: "planOffNotices", fn: tickPlanOffNotices },
      { name: "noPhotoReminder", fn: tickNoPhotoReminder },
      { name: "inactiveReminder", fn: tickInactiveReminder },
      { name: "videocallConfig", fn: tickVideocallConfigReminder },
      { name: "expireStalePendingIntents", fn: tickExpireStalePendingIntents },
      { name: "syncPacSubscriptions", fn: tickSyncPacSubscriptions },
      { name: "syncUmatePacSubscriptions", fn: tickSyncUmatePacSubscriptions },
      { name: "referralWelcomeEmail", fn: tickReferralWelcomeEmail },
      { name: "referralValidation", fn: tickReferralValidation },
      { name: "referralCycles", fn: tickReferralCycles },
      { name: "marketAutoRelease", fn: tickMarketAutoRelease },
      { name: "statsAlerts", fn: tickStatsAlerts },
    ];

    for (const task of tasks) {
      try {
        await task.fn();
      } catch (err) {
        console.error(`[worker] ${task.name} failed`, err);
      }
    }
  } finally {
    console.log("[worker] tick completed");
    tickRunning = false;
  }
}

/**
 * Start the worker cron jobs.
 * Can be called from the main API process or run standalone.
 */
export function startWorker() {
  // Solicitudes de encuentro sin respuesta: vencen y el cliente recibe la tarjeta.
  cron.schedule("* * * * *", () => {
    expireEncounterRequests().catch((err) => console.error("[worker] encounters expiry failed:", err?.message || err));
  });
  console.log("[worker] started");

  cron.schedule("0 * * * *", () => {
    tick().catch((e) => console.error("[worker] tick error", e));
  });

  // Avisos de mensajes sin leer: cada 5 minutos. El aviso pierde valor si
  // llega una hora tarde, así que no puede ir en el tick horario.
  cron.schedule("*/5 * * * *", () => {
    unreadMessageEmailTick().catch((e) =>
      console.error("[worker] unread message email tick error", e),
    );
  });

  // Informe semanal de estadísticas: lunes 09:00 hora de Chile (si está activado).
  cron.schedule(
    "0 9 * * 1",
    () => {
      weeklyStatsReportTick().catch((e) => console.error("[worker] weekly stats report error", e));
    },
    { timezone: "America/Santiago" },
  );

  // Café con piernas: refresco de los datos de Google (rating, reseñas, fotos).
  cron.schedule(
    "40 4 * * *",
    () => {
      syncStaleCafes().catch((e) => console.error("[worker] cafes sync error", e));
    },
    { timezone: "America/Santiago" },
  );

  // U-Mate: expire subscriptions and move pending→available every hour
  cron.schedule("15 * * * *", () => {
    umateSubscriptionTick().catch((e) => console.error("[worker] umate tick error", e));
  });

  // Run once on startup (delayed 10s to let the API finish booting)
  setTimeout(() => {
    tick().catch((e) => console.error("[worker] initial tick error", e));
  }, 10_000);
}

/* ─── Avisos por correo de mensajes sin leer ─── */

/* Margen antes de avisar: si el destinatario está con el chat abierto lo lee
   en el momento y el correo sobra. Solo se avisa de lo que siguió sin leer. */
const UNREAD_GRACE_MINUTES = 3;
/* Un correo por persona como máximo cada media hora, por muchos mensajes que
   le lleguen: si no, una conversación activa dispara una avalancha. */
const UNREAD_EMAIL_COOLDOWN_MINUTES = 30;
/* Nunca se avisa de conversaciones viejas: si lleva días sin leer, un correo
   no lo va a cambiar y parece spam. */
const UNREAD_MAX_AGE_HOURS = 48;
const UNREAD_REMINDER_TYPE = "unread_messages_email";

let unreadTickRunning = false;

async function unreadMessageEmailTick() {
  // El cron corre cada 5 min; una pasada lenta no debe solaparse con la siguiente.
  if (unreadTickRunning) {
    console.log("[worker/unread-email] pasada anterior en curso, se omite");
    return;
  }
  unreadTickRunning = true;
  try {
    const now = Date.now();
    const readyBefore = new Date(now - UNREAD_GRACE_MINUTES * 60_000);
    const notOlderThan = new Date(now - UNREAD_MAX_AGE_HOURS * 3_600_000);

    const pending = await prisma.message.findMany({
      where: {
        readAt: null,
        createdAt: { lt: readyBefore, gt: notOlderThan },
      },
      select: {
        toId: true,
        fromId: true,
        createdAt: true,
        from: { select: { displayName: true, username: true } },
      },
      orderBy: { createdAt: "asc" },
    });
    if (!pending.length) return;

    // Agrupar por destinatario y, dentro de cada uno, por remitente. La clave
    // es el id y no el nombre: dos personas distintas pueden llamarse igual.
    const byRecipient = new Map<
      string,
      { total: number; senders: Map<string, { name: string; count: number }>; newest: Date }
    >();
    for (const m of pending) {
      const entry = byRecipient.get(m.toId) ?? {
        total: 0,
        senders: new Map<string, { name: string; count: number }>(),
        newest: m.createdAt,
      };
      entry.total += 1;
      const sender = entry.senders.get(m.fromId);
      if (sender) {
        sender.count += 1;
      } else {
        entry.senders.set(m.fromId, {
          name: m.from?.displayName || m.from?.username || "Alguien",
          count: 1,
        });
      }
      if (m.createdAt > entry.newest) entry.newest = m.createdAt;
      byRecipient.set(m.toId, entry);
    }

    const recipients = await prisma.user.findMany({
      where: {
        id: { in: [...byRecipient.keys()] },
        isActive: true,
        emailOnNewMessage: true,
      },
      select: { id: true, email: true, displayName: true },
    });

    // Un solo query para saber cuándo se avisó por última vez a cada uno.
    const logs = await prisma.reminderLog.findMany({
      where: {
        userId: { in: recipients.map((r) => r.id) },
        type: UNREAD_REMINDER_TYPE,
      },
      select: { userId: true, createdAt: true },
    });
    const lastSentByUser = new Map(logs.map((l) => [l.userId, l.createdAt]));

    let sent = 0;
    for (const user of recipients) {
      const entry = byRecipient.get(user.id);
      if (!entry || !user.email) continue;

      const lastSent = lastSentByUser.get(user.id);
      if (lastSent) {
        const cooldownOver =
          now - lastSent.getTime() >= UNREAD_EMAIL_COOLDOWN_MINUTES * 60_000;
        if (!cooldownOver) continue;
        // Dentro del cooldown ya se avisó de estos mensajes: solo se vuelve a
        // avisar si llegó algo nuevo después del último correo.
        if (entry.newest <= lastSent) continue;
      }

      // Se marca antes de enviar: si el envío falla, se prefiere perder un
      // aviso a arriesgar un bucle de reenvíos cada 5 minutos.
      await prisma.reminderLog.upsert({
        where: { userId_type: { userId: user.id, type: UNREAD_REMINDER_TYPE } },
        update: { createdAt: new Date() },
        create: { userId: user.id, type: UNREAD_REMINDER_TYPE },
      });

      const senders = [...entry.senders.values()]
        .sort((a, b) => b.count - a.count)
        .slice(0, 5);

      try {
        await sendUnreadMessagesEmail(user.email, {
          displayName: user.displayName,
          senders,
          totalMessages: entry.total,
          unsubscribeUrl: buildUnsubscribeUrl(user.id),
        });
        sent += 1;
      } catch (err) {
        console.error("[worker/unread-email] envío fallido", { userId: user.id, err });
      }
    }

    if (sent > 0) console.log(`[worker/unread-email] ${sent} avisos enviados`);
  } finally {
    unreadTickRunning = false;
  }
}

/* ─── U-Mate subscription expiry & balance release ─── */

async function umateSubscriptionTick() {
  const now = new Date();

  // 1. Expire active subscriptions past their cycleEnd
  const expired = await prisma.umateSubscription.updateMany({
    where: { status: "ACTIVE", cycleEnd: { lt: now } },
    data: { status: "EXPIRED" },
  });
  if (expired.count > 0) {
    console.log(`[worker/umate] expired ${expired.count} subscriptions`);
  }

  // 2. Move pending balance → available for active creators
  // This represents the monthly settlement: funds held in pendingBalance
  // become available once the subscription cycle confirms the subscriber stayed.
  const creatorsWithPending = await prisma.umateCreator.findMany({
    where: { status: "ACTIVE", pendingBalance: { gt: 0 } },
    select: { id: true, pendingBalance: true },
  });

  for (const creator of creatorsWithPending) {
    // Only release if creator has had the pending balance for at least 7 days
    // (safety period for chargebacks/disputes)
    const oldestPendingEntry = await prisma.umateLedgerEntry.findFirst({
      where: {
        creatorId: creator.id,
        type: "SLOT_ACTIVATION",
        createdAt: { lt: new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000) },
      },
      orderBy: { createdAt: "asc" },
    });

    if (oldestPendingEntry) {
      await prisma.umateCreator.update({
        where: { id: creator.id },
        data: {
          availableBalance: { increment: creator.pendingBalance },
          pendingBalance: 0,
        },
      });
      console.log(`[worker/umate] released $${creator.pendingBalance} CLP for creator ${creator.id}`);
    }
  }

  // 3. Clean up expired creator subscriptions (UmateCreatorSub)
  // and decrement subscriber counts for creators that lost subs
  const expiredCreatorSubs = await prisma.umateCreatorSub.findMany({
    where: { expiresAt: { lt: now } },
    select: { id: true, creatorId: true },
  });

  if (expiredCreatorSubs.length > 0) {
    // Group by creator to batch decrement
    const countByCreator = new Map<string, number>();
    for (const sub of expiredCreatorSubs) {
      countByCreator.set(sub.creatorId, (countByCreator.get(sub.creatorId) || 0) + 1);
    }

    await prisma.umateCreatorSub.deleteMany({
      where: { id: { in: expiredCreatorSubs.map((s) => s.id) } },
    });

    for (const [creatorId, count] of countByCreator) {
      const creator = await prisma.umateCreator.findUnique({ where: { id: creatorId }, select: { subscriberCount: true } });
      if (creator) {
        await prisma.umateCreator.update({
          where: { id: creatorId },
          data: { subscriberCount: Math.max(0, creator.subscriberCount - count) },
        });
      }
    }

    console.log(`[worker/umate] cleaned ${expiredCreatorSubs.length} expired creator subs`);
  }
}

// Allow standalone execution: `node dist/worker.js`
const isMain =
  typeof require !== "undefined" && require.main === module;
if (isMain) {
  startWorker();
}
