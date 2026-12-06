import { prisma } from "../db";
import { type BillingSettings, getBillingSettingsSync } from "./billingSettings";

/*
 * Contactos de la prueba gratis: clientes distintos que tocaron el botón de
 * WhatsApp de la profesional (UserAction "whatsapp_click") desde que empezó su
 * prueba, o desde que se encendió el tope si su prueba empezó antes.
 *
 * Un cliente cuenta una sola vez aunque toque el botón muchas veces o vuelva
 * otro día. No cuentan sus propios clicks ni los del equipo.
 */

type TrialStart = { id: string; createdAt: Date; trialStartedAt: Date | null };

/** Cuántos contactos lleva cada perfil en su prueba (los que no tienen, no salen). */
export async function trialContactCounts(
  users: TrialStart[],
  s: BillingSettings = getBillingSettingsSync(),
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!users.length) return out;
  const since = s.trialContactSince ?? new Date(0);
  const rows = await prisma.$queryRaw<{ id: string; contacts: bigint }[]>`
    SELECT u.id::text AS id, COUNT(DISTINCT COALESCE(a."userId"::text, a."visitorId", a."sessionId"))::bigint AS contacts
    FROM "User" u
    JOIN "UserAction" a
      ON a."targetId"::text = u.id::text
     AND a.action = 'whatsapp_click'
     AND a."createdAt" >= GREATEST(COALESCE(u."trialStartedAt", u."createdAt"), ${since})
     AND COALESCE(a."userId"::text, a."visitorId", a."sessionId") IS NOT NULL
     AND (a."userId" IS NULL OR (
           a."userId"::text <> u.id::text
           AND NOT EXISTS (SELECT 1 FROM "User" t WHERE t.id::text = a."userId"::text AND t.role <> 'USER')
         ))
    WHERE u.id::text = ANY(${users.map((u) => u.id)}::text[])
    GROUP BY u.id
  `;
  for (const r of rows) out.set(r.id, Number(r.contacts));
  return out;
}

/** Contactos de un perfil (0 si el tope está apagado). */
export async function trialContactCount(user: TrialStart): Promise<number> {
  const s = getBillingSettingsSync();
  if (s.trialContactLimit <= 0) return 0;
  return (await trialContactCounts([user], s)).get(user.id) ?? 0;
}

/** Con cuántos contactos se le avisa que le quedan pocos (7 de 10). */
export function trialContactWarnAt(limit: number): number {
  return Math.max(1, Math.ceil(limit * 0.7));
}
