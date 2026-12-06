import crypto from "crypto";
import { Router } from "express";
import { prisma } from "../db";
import { canMessage } from "../messages/canMessage";
import { sendToUser } from "../realtime/sse";
import { emitAdminEvent } from "../lib/adminEvents";
import { getWhatsAppProvider, normalizePhoneForWhatsApp, sendCloudReaction, sendCloudText } from "./whatsapp";
import { ACCEPT_PAYLOAD, REJECT_PAYLOAD, respondToRequest } from "../encounters/service";

/**
 * Webhook de la Cloud API de Meta: la profesional responde desde WhatsApp y
 * su respuesta se envía como mensaje en el chat de UZEED.
 *
 * A qué chat va: si responde deslizando un aviso, al chat de ese aviso; si
 * escribe sin citar, al chat del último aviso que recibió. Los avisos que no
 * son de un chat (videollamadas, reservas...) no enrutan respuestas.
 *
 * Configuración en Meta: Callback URL https://<api>/webhooks/whatsapp, el
 * Verify token de WHATSAPP_WEBHOOK_VERIFY_TOKEN y el campo "messages".
 * WHATSAPP_APP_SECRET valida la firma de cada entrega.
 * Setup completo: docs/WHATSAPP_BOT.md
 */

export const whatsappWebhookRouter = Router();

const CHAT_URL = process.env.WHATSAPP_NOTIFY_URL || "https://uzeed.cl/chats";
/* Sin citar un aviso, la respuesta va al último chat solo si es reciente. */
const LAST_RELAY_MAX_AGE_MS = 48 * 60 * 60 * 1000;

whatsappWebhookRouter.get("/webhooks/whatsapp", (req, res) => {
  const expected = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
  if (
    expected &&
    req.query["hub.mode"] === "subscribe" &&
    req.query["hub.verify_token"] === expected
  ) {
    return res.status(200).send(String(req.query["hub.challenge"] ?? ""));
  }
  return res.sendStatus(403);
});

function validSignature(rawBody: Buffer | undefined, header: string | undefined): boolean {
  const secret = process.env.WHATSAPP_APP_SECRET;
  if (!secret || !rawBody || !header?.startsWith("sha256=")) return false;
  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  const given = header.slice("sha256=".length);
  if (given.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

whatsappWebhookRouter.post("/webhooks/whatsapp", (req, res) => {
  if (!validSignature((req as any).rawBody, req.get("x-hub-signature-256"))) {
    return res.sendStatus(401);
  }
  // Meta reintenta si no recibe 200 rápido: se responde primero y se procesa después.
  res.sendStatus(200);

  for (const entry of req.body?.entry ?? []) {
    for (const change of entry?.changes ?? []) {
      for (const message of change?.value?.messages ?? []) {
        handleIncoming(message).catch((err) =>
          console.error("[whatsapp:webhook] error:", err?.message || err),
        );
      }
    }
  }
});

/* Meta puede entregar el mismo mensaje más de una vez. */
const seen = new Map<string, number>();

function alreadySeen(id: string): boolean {
  const now = Date.now();
  if (seen.has(id)) return true;
  if (seen.size > 2000) {
    for (const [k, t] of seen) if (now - t > 60 * 60 * 1000) seen.delete(k);
  }
  seen.set(id, now);
  return false;
}

const PROSPECT_URL = process.env.WHATSAPP_PROSPECT_URL || "https://uzeed.cl/publicate";
const OPT_OUT_RE = /^\s*(stop|baja|detener|cancelar|no\s+(quiero|gracias|me\s+interesa))\b/i;
/* Un aviso al equipo por contacto cada 12 h, aunque escriba varias veces. */
const PROSPECT_NOTIFY_EVERY_MS = 12 * 60 * 60 * 1000;

/**
 * Respuesta de un contacto sin cuenta (WhatsAppProspect). STOP/BAJA lo saca de
 * los envíos; cualquier otra cosa recibe el link para publicarse y avisa al
 * equipo. Devuelve false si el número no es un contacto de estos.
 */
async function handleProspectReply(from: string, message: any): Promise<boolean> {
  const prospect = await prisma.whatsAppProspect.findUnique({ where: { waId: from } });
  if (!prospect) return false;
  const text = typeof message?.text?.body === "string" ? message.text.body : "";
  const quickReply = typeof message?.button?.text === "string" ? message.button.text : "";

  if (OPT_OUT_RE.test(text) || OPT_OUT_RE.test(quickReply)) {
    await prisma.whatsAppProspect.update({ where: { waId: from }, data: { optedOutAt: new Date() } });
    await sendCloudText(from, "Listo, no te enviaremos más mensajes. ¡Gracias!");
    return true;
  }

  const notify = !prospect.repliedAt || Date.now() - prospect.repliedAt.getTime() > PROSPECT_NOTIFY_EVERY_MS;
  await prisma.whatsAppProspect.update({ where: { waId: from }, data: { repliedAt: new Date() } });
  if (notify) {
    await sendCloudText(
      from,
      `¡Hola${prospect.name ? ` ${prospect.name}` : ""}! Gracias por responder 🙌 Puedes crear tu perfil en UZEED aquí: ${PROSPECT_URL}\n\nAlguien del equipo te va a escribir para ayudarte. Si no quieres recibir más mensajes, responde BAJA.`,
    );
    await emitAdminEvent({
      type: "whatsapp_prospect_replied",
      user: `${prospect.name || "Sin nombre"} (+${from}): ${(text || quickReply || `[${message?.type || "mensaje"}]`).slice(0, 200)}`,
    }).catch(() => {});
  }
  return true;
}

/* Registro para /admin/whatsapp: qué llegó, de quién y en qué terminó. Un
   fallo al guardarlo no puede frenar la respuesta. */
async function logReply(data: {
  waId: string;
  userId?: string | null;
  peerId?: string | null;
  messageId?: string | null;
  kind: string;
  body?: string | null;
  status: "SENT" | "NO_CHAT" | "NOT_TEXT" | "BLOCKED" | "TEST";
}) {
  await prisma.whatsAppReply
    .create({ data: { ...data, body: data.body?.slice(0, 2000) ?? null } })
    .catch((err) => console.error("[whatsapp:webhook] reply log failed:", err?.message || err));
}

/**
 * Botones de la solicitud de encuentro: llegan como "button" (plantilla) o
 * "interactive" (mensaje con botones). Devuelve false si no es uno de esos.
 */
async function handleEncounterButton(from: string, wamid: string, message: any): Promise<boolean> {
  const payload: string =
    message?.type === "button"
      ? String(message?.button?.payload || "")
      : message?.type === "interactive"
        ? String(message?.interactive?.button_reply?.id || "")
        : "";
  const accept = payload.startsWith(ACCEPT_PAYLOAD);
  if (!accept && !payload.startsWith(REJECT_PAYLOAD)) return false;
  const id = payload.slice((accept ? ACCEPT_PAYLOAD : REJECT_PAYLOAD).length);

  const request = /^[0-9a-f-]{36}$/i.test(id)
    ? await prisma.encounterRequest.findUnique({
        where: { id },
        select: { professionalId: true, professional: { select: { phone: true } } },
      })
    : null;
  // Sólo vale si el botón lo apretó el número de la profesional de esa solicitud.
  if (!request || normalizePhoneForWhatsApp(request.professional.phone) !== from) {
    await sendCloudText(from, `No encontré esa solicitud. Revisa tus chats en ${CHAT_URL}`);
    return true;
  }
  const out = await respondToRequest(id, request.professionalId, accept, "WHATSAPP");
  if (out.ok) {
    await sendCloudText(
      from,
      accept
        ? `✅ Listo, aceptaste la solicitud de ${out.clientName}. Le dimos tu número para que te contacte.`
        : `Rechazaste la solicitud de ${out.clientName}. Le dijimos que te escriba para conocer tus horarios.`,
    );
    await sendCloudReaction(from, wamid, accept ? "✅" : "👌");
  } else if (out.reason === "EXPIRED") {
    await sendCloudText(from, `⌛ Esta solicitud ya venció. ${out.clientName} puede escribirte por el chat: ${CHAT_URL}`);
  } else if (out.reason === "NOT_PENDING") {
    const was =
      out.status === "ACCEPTED" ? "aceptada" : out.status === "REJECTED" ? "rechazada" : out.status === "CANCELLED" ? "cancelada por el cliente" : "vencida";
    await sendCloudText(from, `Esta solicitud ya estaba ${was}.`);
  }
  return true;
}

async function handleIncoming(message: any): Promise<void> {
  const from = String(message?.from || "");
  const wamid = String(message?.id || "");
  if (!from || !wamid || alreadySeen(wamid)) return;
  if (getWhatsAppProvider() !== "cloud") return;

  // Abre la ventana de 24 h en que se le puede escribir sin plantilla.
  await prisma.whatsAppContact.upsert({
    where: { waId: from },
    create: { waId: from, lastInboundAt: new Date() },
    update: { lastInboundAt: new Date() },
  });

  // Botón Aceptar / Rechazar de una solicitud de encuentro.
  if (await handleEncounterButton(from, wamid, message)) return;

  const contextId = typeof message?.context?.id === "string" ? message.context.id : null;
  const relay = contextId
    ? await prisma.whatsAppRelay.findUnique({ where: { wamid: contextId } })
    : await prisma.whatsAppRelay.findFirst({
        where: { waId: from, createdAt: { gt: new Date(Date.now() - LAST_RELAY_MAX_AGE_MS) } },
        orderBy: { createdAt: "desc" },
      });

  const kind = String(message?.type || "unknown");
  const textBody = typeof message?.text?.body === "string" ? message.text.body.trim() : null;

  // Contacto sin cuenta que responde a una plantilla enviada desde el MCP.
  if (!relay && (await handleProspectReply(from, message))) return;

  // El aviso citado tiene que haber sido enviado a este mismo número.
  if (!relay || relay.waId !== from || !relay.peerId) {
    /* Sin chat no hay destinatario, pero sí se sabe quién escribió: el último
       aviso que se le mandó a ese número. */
    const owner = await prisma.whatsAppRelay.findFirst({
      where: { waId: from },
      orderBy: { createdAt: "desc" },
      select: { userId: true },
    });
    await logReply({ waId: from, userId: owner?.userId ?? null, kind, body: textBody, status: "NO_CHAT" });
    await sendCloudText(
      from,
      `No encontré a qué chat corresponde tu respuesta. Para contestar, desliza el mensaje del cliente y responde, o entra a ${CHAT_URL}`,
    );
    return;
  }

  if (message?.type !== "text" || typeof message?.text?.body !== "string") {
    await logReply({ waId: from, userId: relay.userId, peerId: relay.peerId, kind, status: "NOT_TEXT" });
    await sendCloudText(from, `Por ahora solo puedo enviar mensajes de texto. Para fotos o audios entra a ${CHAT_URL}`);
    return;
  }

  const body = message.text.body.trim().slice(0, 5000);
  if (!body) return;

  // Aviso de prueba del admin (/admin/whatsapp → "Probar chat completo"):
  // se confirma la respuesta sin crear ningún mensaje real.
  if (relay.peerId === relay.userId) {
    await logReply({ waId: from, userId: relay.userId, kind, body, status: "TEST" });
    await sendCloudText(
      from,
      `✅ Prueba correcta: recibimos tu respuesta "${body.slice(0, 200)}". En un chat real le habría llegado al cliente en UZEED.`,
    );
    await sendCloudReaction(from, wamid, "✅");
    return;
  }

  const me = relay.userId;
  const other = relay.peerId;
  const user = await prisma.user.findUnique({
    where: { id: me },
    select: { id: true, isActive: true, displayName: true, username: true, avatarUrl: true, profileType: true, city: true },
  });
  if (!user?.isActive || !(await canMessage(me, other))) {
    await logReply({ waId: from, userId: me, peerId: other, kind, body, status: "BLOCKED" });
    await sendCloudText(from, `No se pudo enviar tu respuesta. Entra a ${CHAT_URL}`);
    return;
  }

  const created = await prisma.message.create({ data: { fromId: me, toId: other, body } });
  await logReply({ waId: from, userId: me, peerId: other, messageId: created.id, kind, body, status: "SENT" });
  // Respondió: lo que el cliente le había escrito queda leído.
  await prisma.message.updateMany({
    where: { fromId: other, toId: me, readAt: null, createdAt: { lte: created.createdAt } },
    data: { readAt: new Date() },
  });
  await prisma.notification
    .create({
      data: {
        userId: other,
        type: "MESSAGE_RECEIVED",
        data: { title: "Nuevo mensaje", body: body.slice(0, 100), fromId: me, messageId: created.id, url: `/chat/${me}` },
      },
    })
    .catch((err) => console.error("[whatsapp:webhook] notification failed:", err?.message || err));

  const { isActive: _isActive, ...sender } = user;
  sendToUser(other, "message", { message: created, from: sender });

  await sendCloudReaction(from, wamid, "✅");
  console.log(`[whatsapp:webhook] reply user=${me} to=${other} msg=${created.id}`);
}
