import { prisma } from "../db";
import { sendToUser } from "../realtime/sse";
import {
  getWhatsAppProvider,
  isServiceWindowOpen,
  normalizePhoneForWhatsApp,
  saveRelay,
  sendCloudButtons,
  sendCloudQuickReplyTemplate,
  sendCloudText,
} from "../notifications/whatsapp";

/**
 * Solicitudes de encuentro: el cliente la arma en el chat de UZEED, a la
 * profesional le llega por WhatsApp con botones Aceptar / Rechazar y la
 * respuesta vuelve al chat como una tarjeta.
 *
 * En el chat se guardan como mensajes con cuerpo especial:
 *   ENCOUNTER_REQUEST:<id>  (cliente → profesional)
 *   ENCOUNTER_RESULT:<id>   (profesional → cliente, al responder o vencer)
 */

export const REQUEST_PREFIX = "ENCOUNTER_REQUEST:";
export const RESULT_PREFIX = "ENCOUNTER_RESULT:";
export const ACCEPT_PAYLOAD = "ENC_ACCEPT:";
export const REJECT_PAYLOAD = "ENC_REJECT:";

/** Plantilla UTILITY en Meta con {{1}}..{{5}} y dos botones de respuesta rápida. */
const REQUEST_TEMPLATE = process.env.WHATSAPP_REQUEST_TEMPLATE_NAME || "uzeed_solicitud";
const CHAT_BASE = (process.env.WHATSAPP_NOTIFY_URL || "https://uzeed.cl/chats").replace(/\/chats?$/, "");

export const ASAP_TTL_MIN = 15;
export const SCHEDULED_TTL_MIN = 60;

export type EncounterStatus = "PENDING" | "ACCEPTED" | "REJECTED" | "EXPIRED" | "CANCELLED";

export type EncounterView = {
  id: string;
  clientId: string;
  professionalId: string;
  status: EncounterStatus;
  asap: boolean;
  date: string | null;
  time: string | null;
  place: string;
  comuna: string | null;
  comment: string | null;
  expiresAt: string;
  respondedAt: string | null;
  respondedVia: string | null;
  createdAt: string;
  /** Sólo al cliente y sólo si la profesional aceptó. */
  phone?: string | null;
};

/* ── Fechas en hora de Chile ── */

export function chileToday(offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(d);
}

/** "Lo antes posible", "Hoy a las 22:30", "Mañana a las 14:00" o "sáb 12-12 a las 20:00". */
export function whenText(r: { asap: boolean; date: string | null; time: string | null }): string {
  if (r.asap || !r.date) return "Lo antes posible";
  const at = r.time ? ` a las ${r.time}` : "";
  if (r.date === chileToday()) return `Hoy${at}`;
  if (r.date === chileToday(1)) return `Mañana${at}`;
  const [y, m, d] = r.date.split("-").map(Number);
  const day = new Intl.DateTimeFormat("es-CL", { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d)));
  return `${day} ${String(d).padStart(2, "0")}-${String(m).padStart(2, "0")}${at}`;
}

export function whereText(r: { place: string; comuna: string | null }): string {
  if (r.place === "DOMICILIO") return r.comuna ? `A domicilio (${r.comuna})` : "A domicilio";
  return "En su lugar";
}

/** Teléfono para mostrar: +56 9 1234 5678. */
export function displayPhone(raw: string | null | undefined): string | null {
  const n = normalizePhoneForWhatsApp(raw);
  if (!n) return null;
  if (/^569\d{8}$/.test(n)) return `+56 9 ${n.slice(3, 7)} ${n.slice(7)}`;
  return `+${n}`;
}

function toView(r: any, viewerId: string, proPhone?: string | null): EncounterView {
  return {
    id: r.id,
    clientId: r.clientId,
    professionalId: r.professionalId,
    status: r.status,
    asap: r.asap,
    date: r.date,
    time: r.time,
    place: r.place,
    comuna: r.comuna,
    comment: r.comment,
    expiresAt: r.expiresAt.toISOString(),
    respondedAt: r.respondedAt ? r.respondedAt.toISOString() : null,
    respondedVia: r.respondedVia,
    createdAt: r.createdAt.toISOString(),
    phone: r.status === "ACCEPTED" && viewerId === r.clientId ? displayPhone(proPhone) : undefined,
  };
}

/** Solicitudes entre dos personas, para pintar las tarjetas del chat. */
export async function encountersBetween(me: string, other: string): Promise<Record<string, EncounterView>> {
  const rows = await prisma.encounterRequest.findMany({
    where: {
      OR: [
        { clientId: me, professionalId: other },
        { clientId: other, professionalId: me },
      ],
    },
    orderBy: { createdAt: "desc" },
    take: 50,
    include: { professional: { select: { phone: true } } },
  });
  const out: Record<string, EncounterView> = {};
  for (const r of rows) out[r.id] = toView(r, me, r.professional?.phone);
  return out;
}

export async function encounterView(id: string, viewerId: string): Promise<EncounterView | null> {
  const r = await prisma.encounterRequest.findUnique({
    where: { id },
    include: { professional: { select: { phone: true } } },
  });
  return r ? toView(r, viewerId, r.professional?.phone) : null;
}

/* ── WhatsApp a la profesional ── */

/**
 * Manda la solicitud a la profesional. Con la ventana de 24 h abierta va como
 * mensaje con botones; si no, por la plantilla aprobada. Devuelve false si no
 * se pudo (sin teléfono, sin Cloud API o plantilla no aprobada) para que quien
 * llama use el aviso genérico.
 */
export async function sendRequestToProfessional(requestId: string): Promise<boolean> {
  if (getWhatsAppProvider() !== "cloud") return false;
  const r = await prisma.encounterRequest.findUnique({
    where: { id: requestId },
    include: {
      client: { select: { displayName: true, username: true } },
      professional: { select: { phone: true, displayName: true, username: true } },
    },
  });
  if (!r) return false;
  const to = normalizePhoneForWhatsApp(r.professional.phone);
  if (!to) return false;

  const proName = r.professional.displayName || r.professional.username || "";
  const clientName = r.client.displayName || r.client.username || "Un cliente";
  const when = whenText(r);
  const where = whereText(r);
  const comment = (r.comment || "").replace(/\s+/g, " ").trim();
  const ttl = r.asap ? ASAP_TTL_MIN : SCHEDULED_TTL_MIN;

  let result;
  if (await isServiceWindowOpen(prisma, to)) {
    const text =
      `📅 *Nueva solicitud de encuentro*\n\n` +
      `👤 Cliente: *${clientName}*\n` +
      `🕒 Cuándo: *${when}*\n` +
      `📍 Dónde: *${where}*\n` +
      (comment ? `💬 "${comment.slice(0, 300)}"\n` : "") +
      `\nSi aceptas, le daremos tu número para que te contacte. Tienes ${ttl} min para responder.`;
    result = await sendCloudButtons(to, text, [
      { id: `${ACCEPT_PAYLOAD}${r.id}`, title: "✅ Aceptar" },
      { id: `${REJECT_PAYLOAD}${r.id}`, title: "❌ Rechazar" },
    ]);
  }
  if (!result?.ok) {
    result = await sendCloudQuickReplyTemplate(
      to,
      REQUEST_TEMPLATE,
      [proName || "hola", clientName, when, where, comment || "Sin comentarios"],
      [`${ACCEPT_PAYLOAD}${r.id}`, `${REJECT_PAYLOAD}${r.id}`],
    );
  }
  if (!result.ok) {
    console.error(`[encounters] whatsapp failed req=${r.id}: ${result.error}`);
    return false;
  }
  await prisma.encounterRequest.update({ where: { id: r.id }, data: { waMessageId: result.messageId ?? null } });
  // Si después escribe texto deslizando este aviso, va al chat con el cliente.
  await saveRelay(prisma as any, result.messageId, r.professionalId, r.clientId, to);
  return true;
}

/* ── Responder ── */

export type RespondOutcome =
  | { ok: true; request: any; clientName: string }
  | { ok: false; reason: "NOT_FOUND" | "NOT_PENDING" | "EXPIRED"; status?: string; clientName?: string };

/**
 * Acepta o rechaza (desde WhatsApp o desde la app). Crea la tarjeta de
 * resultado en el chat y avisa al cliente.
 */
export async function respondToRequest(
  requestId: string,
  professionalId: string,
  accept: boolean,
  via: "WHATSAPP" | "APP",
): Promise<RespondOutcome> {
  const r = await prisma.encounterRequest.findUnique({
    where: { id: requestId },
    include: { client: { select: { displayName: true, username: true } } },
  });
  if (!r || r.professionalId !== professionalId) return { ok: false, reason: "NOT_FOUND" };
  const clientName = r.client.displayName || r.client.username || "el cliente";
  if (r.status !== "PENDING") return { ok: false, reason: "NOT_PENDING", status: r.status, clientName };
  if (r.expiresAt.getTime() < Date.now()) {
    await finish(r.id, "EXPIRED", null);
    return { ok: false, reason: "EXPIRED", clientName };
  }
  const updated = await finish(r.id, accept ? "ACCEPTED" : "REJECTED", via);
  if (!updated) return { ok: false, reason: "NOT_PENDING", clientName };
  return { ok: true, request: updated, clientName };
}

/**
 * Cierra una solicitud PENDING (sólo una vez aunque lleguen dos respuestas a
 * la vez), deja la tarjeta de resultado en el chat y avisa a ambos.
 */
export async function finish(
  requestId: string,
  status: Exclude<EncounterStatus, "PENDING">,
  via: "WHATSAPP" | "APP" | null,
) {
  const { count } = await prisma.encounterRequest.updateMany({
    where: { id: requestId, status: "PENDING" },
    data: { status, respondedAt: new Date(), respondedVia: via },
  });
  if (!count) return null;
  const r = await prisma.encounterRequest.findUnique({
    where: { id: requestId },
    include: { professional: { select: { displayName: true, username: true, avatarUrl: true, phone: true } } },
  });
  if (!r) return null;

  // Una cancelación del cliente no deja tarjeta: la de la solicitud ya lo muestra.
  if (status !== "CANCELLED") {
    const msg = await prisma.message.create({
      data: { fromId: r.professionalId, toId: r.clientId, body: `${RESULT_PREFIX}${r.id}` },
    });
    const proName = r.professional.displayName || r.professional.username || "La profesional";
    const title =
      status === "ACCEPTED"
        ? `${proName} aceptó tu solicitud 🎉`
        : status === "REJECTED"
          ? `${proName} no puede en ese horario`
          : `${proName} no alcanzó a responder`;
    const body =
      status === "ACCEPTED"
        ? "Entra al chat para ver su número y contactarla."
        : "Contáctala para conocer sus horarios.";
    await prisma.notification
      .create({
        data: {
          userId: r.clientId,
          type: "BOOKING_UPDATE",
          data: { title, body, url: `/chat/${r.professionalId}`, tag: `encounter-${r.id}`, fromId: r.professionalId, messageId: msg.id },
        },
      })
      .catch((err) => console.error("[encounters] notify client failed:", err?.message || err));
    const { phone: _p, ...from } = r.professional;
    sendToUser(r.clientId, "message", { message: msg, from: { id: r.professionalId, ...from } });
  }
  sendToUser(r.clientId, "encounter", { id: r.id, status });
  sendToUser(r.professionalId, "encounter", { id: r.id, status });
  return r;
}

/* ── Vencimiento (cron cada minuto) ── */

export async function expireEncounterRequests(): Promise<number> {
  const due = await prisma.encounterRequest.findMany({
    where: { status: "PENDING", expiresAt: { lt: new Date() } },
    select: { id: true, professionalId: true, waMessageId: true, professional: { select: { phone: true } } },
    take: 100,
  });
  for (const r of due) {
    const done = await finish(r.id, "EXPIRED", null).catch(() => null);
    // Si alcanzó a ver el aviso, que sepa que ya no vale.
    const to = normalizePhoneForWhatsApp(r.professional.phone);
    if (done && to && r.waMessageId && (await isServiceWindowOpen(prisma, to))) {
      await sendCloudText(to, "⌛ Una solicitud de encuentro venció sin respuesta. El cliente puede escribirte por el chat de UZEED.").catch(() => {});
    }
  }
  return due.length;
}

export function chatUrl(peerId: string): string {
  return `${CHAT_BASE}/chat/${peerId}`;
}
