import { config } from "../config";
import { prisma } from "../db";
import {
  PAID_PROFILE_TYPES,
  getBillingSettings,
  isBillingEnforced,
  trialActiveWhere,
} from "../lib/billingSettings";
import { sendInAppAndPush } from "../lib/sendReminder";
import { trialContactCounts, trialContactWarnAt } from "../lib/trialContacts";
import { getWhatsAppProvider, logDelivery, normalizePhoneForWhatsApp, sendWhatsAppNotification } from "../notifications/whatsapp";
import { sendBillingNoticeEmail, smtpEnabled } from "./email";

/*
 * Tope de contactos de la prueba gratis (billing_trial_contact_limit).
 *
 * Cada hora cuenta los clientes distintos que contactaron a cada perfil en
 * prueba. Al llegar al aviso (70 % del tope) le dice cuántos le quedan; al
 * llegar al tope marca `trialContactCapAt` y desde ahí el perfil sigue el
 * camino de cualquier prueba vencida: se oculta, la app pide pagar y
 * planOffNotices le avisa ("10 clientes te contactaron…").
 *
 * No aplica a quien registró su tarjeta (PAC): Flow le cobra solo al final de
 * su prueba, así que ya está comprometida.
 */

const MAX_WHATSAPP_PER_TICK = 60;

export async function tickTrialContacts() {
  const s = await getBillingSettings();
  const now = new Date();
  const limit = s.trialContactLimit;
  if (limit <= 0 || !s.enabled || !isBillingEnforced(s, now)) return;

  const users = await prisma.user.findMany({
    where: {
      profileType: { in: [...PAID_PROFILE_TYPES] },
      role: "USER",
      adminManaged: false,
      isActive: true,
      flowSubscriptionId: null,
      trialContactCapAt: null,
      ...(s.trialChoiceEnabled ? { needsTrialChoice: false } : {}),
      AND: [
        { OR: [{ membershipExpiresAt: null }, { membershipExpiresAt: { lte: now } }] },
        trialActiveWhere(now, s),
      ],
    },
    select: { id: true, email: true, phone: true, displayName: true, username: true, createdAt: true, trialStartedAt: true },
    take: 2000,
  });
  if (!users.length) return;

  const counts = await trialContactCounts(users, s);
  const warnAt = trialContactWarnAt(limit);
  const price = `$${s.priceClp.toLocaleString("es-CL")}`;
  const canWhatsApp = getWhatsAppProvider() !== null;
  const canEmail = smtpEnabled();
  let capped = 0;
  let warned = 0;
  let whatsapps = 0;

  for (const u of users) {
    const n = counts.get(u.id) ?? 0;

    if (n >= limit) {
      // El aviso de "se terminó" lo manda planOffNotices en este mismo tick.
      const r = await prisma.user.updateMany({
        where: { id: u.id, trialContactCapAt: null },
        data: { trialContactCapAt: now },
      });
      if (r.count) {
        capped++;
        console.log(`[trialContacts] prueba terminada por contactos: ${u.username} (${n}/${limit})`);
      }
      continue;
    }

    if (n < warnAt || limit - n <= 0) continue;
    const key = `trial_contacts_warn_${limit}`;
    const done = await prisma.reminderLog.findUnique({ where: { userId_type: { userId: u.id, type: key } }, select: { id: true } });
    if (done) continue;
    await prisma.reminderLog.create({ data: { userId: u.id, type: key } }).catch(() => null);
    warned++;

    const left = limit - n;
    const leftText = left === 1 ? "te queda 1 contacto" : `te quedan ${left} contactos`;
    const name = String(u.displayName || "").trim().split(/\s+/)[0] || u.username;
    const body = `Ya te contactaron ${n} clientes por UZEED. En tu prueba gratis ${leftText}: activa tu plan (${price} al mes) para seguir apareciendo.`;

    await sendInAppAndPush(u.id, {
      type: "SUBSCRIPTION_RENEWED",
      title: `${n} clientes te contactaron`,
      body,
      url: "/pago",
      tag: key,
    }).catch(() => undefined);

    if (canEmail && u.email) {
      await sendBillingNoticeEmail(u.email, {
        subject: `${n} clientes te contactaron en UZEED`,
        text: [
          `Hola ${name}:`,
          `En tu prueba gratis ya ${n} clientes distintos abrieron tu WhatsApp desde UZEED.`,
          `La prueba incluye ${limit} contactos y ${leftText}. Después tu perfil deja de aparecer hasta que actives tu plan (${price} al mes).`,
          `Actívalo acá y no pierdes ningún cliente: ${config.appUrl.replace(/\/$/, "")}/pago`,
        ].join("\n\n"),
      }).catch(() => undefined);
    }

    if (canWhatsApp && whatsapps < MAX_WHATSAPP_PER_TICK && normalizePhoneForWhatsApp(u.phone)) {
      whatsapps++;
      const result = await sendWhatsAppNotification(
        u.phone!,
        name,
        `ya te contactaron ${n} clientes por UZEED y en tu prueba gratis ${leftText}. Activa tu plan por ${price} al mes en uzeed.cl/pago para seguir recibiendo clientes`,
      ).catch((err: any) => ({ ok: false, error: String(err?.message || err) }));
      await logDelivery(prisma, { userId: u.id, channel: "WHATSAPP", type: "TRIAL_CONTACTS_WARN", result });
    }
  }

  if (capped || warned) console.log(`[trialContacts] avisos: ${warned}, pruebas terminadas: ${capped} (whatsapp: ${whatsapps})`);
}
