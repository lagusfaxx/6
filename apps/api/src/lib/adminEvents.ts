import { config } from "../config";
import { prisma } from "./prisma";
import { sendPushToUsers } from "../notifications/push";
import { sendToUser } from "../realtime/sse";

export type AdminEventType =
  | "deposit_submitted"
  | "withdrawal_requested"
  | "profile_verification_requested"
  | "content_reported"
  | "deletion_requested"
  | "phone_change_requested"
  | "face_verification_submitted"
  | "mcp_authorized"
  | "stats_alert"
  | "whatsapp_prospect_replied"
  | "account_risk_flag";

type AdminEventInput = {
  type: AdminEventType;
  user?: string | null;
  amount?: number;
  contentType?: "profile" | "message" | "forum";
  targetId?: string;
};

const ADMIN_EVENT_CONFIG: Record<
  AdminEventType,
  { title: string; body: string; url: string }
> = {
  deposit_submitted: {
    title: "Nuevo depósito pendiente",
    body: "Un usuario envió un comprobante de depósito.",
    url: "/admin/deposits",
  },
  withdrawal_requested: {
    title: "Solicitud de retiro recibida",
    body: "Un profesional solicitó un retiro de tokens.",
    url: "/admin/withdrawals",
  },
  profile_verification_requested: {
    title: "Perfil solicitó verificación",
    body: "Un perfil profesional quedó pendiente de verificación.",
    url: "/admin/verifications",
  },
  content_reported: {
    title: "Contenido reportado",
    body: "Se reportó contenido para moderación.",
    url: "/admin/moderation",
  },
  deletion_requested: {
    title: "Solicitud de eliminación",
    body: "Un usuario solicitó eliminar su cuenta o datos.",
    url: "/admin/privacy-requests",
  },
  phone_change_requested: {
    title: "Cambio de número solicitado",
    body: "Una profesional pidió cambiar su número de WhatsApp.",
    url: "/admin/phone-changes",
  },
  whatsapp_prospect_replied: {
    title: "Respondió un contacto de WhatsApp",
    body: "Un contacto sin cuenta respondió al mensaje de WhatsApp. Escríbele para ayudarle a registrarse.",
    url: "/admin/whatsapp",
  },
  stats_alert: {
    title: "Alerta de estadísticas",
    body: "Se cumplió una alerta configurada. Revisa el detalle con Claude o en el panel.",
    url: "/admin/estadisticas",
  },
  mcp_authorized: {
    title: "Claude autorizado en el panel",
    body: "Se conectó Claude (MCP) con una cuenta del equipo. Si no fuiste tú, revoca el acceso.",
    url: "/admin",
  },
  account_risk_flag: {
    title: "Perfil sospechoso detectado",
    body: "Un perfil nuevo parece falso o creado en serie (mismo aparato, correo o texto que otros). Sigue publicado: revísalo y decide si retenerlo.",
    url: "/admin/riesgo",
  },
  face_verification_submitted: {
    title: "Verificación facial recibida",
    body: "Una profesional envió sus fotos de verificación.",
    url: "/admin/verification",
  },
};

async function getAdminIds() {
  const admins = await prisma.user.findMany({
    where: {
      OR: [
        { role: "ADMIN" },
        ...(config.adminEmail ? [{ email: config.adminEmail }] : []),
      ],
    },
    select: { id: true },
  });
  return [...new Set(admins.map((a) => a.id))];
}

export async function emitAdminEvent(input: AdminEventInput) {
  const meta = ADMIN_EVENT_CONFIG[input.type];
  const adminIds = await getAdminIds();
  if (!adminIds.length) return;

  const payload = {
    type: input.type,
    user: input.user || undefined,
    amount: input.amount,
    contentType: input.contentType,
    targetId: input.targetId,
    title: meta.title,
    // Un reporte sin el detalle no sirve: el aviso dice quién reportó a quién y por qué.
    body: input.type === "content_reported" && input.user ? input.user : meta.body,
    url: meta.url,
    timestamp: Date.now(),
  };

  for (const adminId of adminIds) {
    sendToUser(adminId, "admin_event", payload);
  }

  await prisma.notification.createMany({
    data: adminIds.map((adminId) => ({
      userId: adminId,
      type: "ADMIN_EVENT",
      data: payload,
    })),
  }).catch((err) => {
    console.error("[adminEvents] Failed to create admin notifications:", err?.message || err);
  });

  await sendPushToUsers(prisma as any, adminIds, {
    title: meta.title,
    body: payload.body,
    data: payload,
    tag: `admin-${input.type}-${Date.now()}`,
  }).catch((err) => {
    console.error("[adminEvents] Failed to send push to admins:", err?.message || err);
  });
}
