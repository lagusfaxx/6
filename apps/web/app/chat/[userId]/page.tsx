"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  useParams,
  usePathname,
  useRouter,
  useSearchParams,
} from "next/navigation";
import {
  apiFetch,
  API_URL,
  isAuthError,
  resolveMediaUrl,
} from "../../../lib/api";
import { connectRealtime } from "../../../lib/realtime";
import Avatar from "../../../components/Avatar";
import {
  ENCOUNTER_REQUEST_PREFIX,
  ENCOUNTER_RESULT_PREFIX,
  EncounterRequestCard,
  EncounterResultCard,
  EncounterSheet,
  type Encounter,
  type EncounterDraft,
  type EncounterOptions,
} from "../../../components/chat/Encounter";
import { ChatMenu, ReportSheet, type ChatState } from "../../../components/chat/ChatSafety";
import {
  AlertTriangle,
  ArrowLeft,
  MapPin,
  Send,
  X,
  AlertCircle,
  Hotel,
  DollarSign,
  Zap,
  CalendarHeart,
  Ban,
  ImageOff,
  ImagePlus,
  BadgeCheck,
  Check,
  CheckCheck,
  ChevronRight,
} from "lucide-react";

type Message = {
  id: string;
  fromId: string;
  toId: string;
  body: string;
  createdAt: string;
  readAt?: string | null;
};

type ChatUser = {
  id: string;
  displayName: string | null;
  username: string;
  avatarUrl: string | null;
  profileType: string;
  city: string | null;
  phone?: string | null;
  isVerified?: boolean;
  isOnline?: boolean;
  lastSeen?: string | null;
  /** Retenida por actividad sospechosa: se le advierte al cliente. */
  accountHold?: boolean;
};

/** Pregunta rápida de la profesional (la respuesta llega como mensaje). */
type QuickReplyTopic = {
  key: string;
  label: string;
  question: string;
};

type ConversationResponse = {
  messages: Message[];
  other: ChatUser;
  quickReplies?: QuickReplyTopic[];
  chat?: ChatState;
  encounters?: Record<string, Encounter>;
};

type MotelBooking = {
  id: string;
  status: string;
  durationType: string;
  startAt?: string | null;
  note?: string | null;
  priceClp?: number | null;
  basePriceClp?: number | null;
  discountClp?: number | null;
  confirmationCode?: string | null;
  roomName?: string | null;
  establishmentAddress?: string | null;
  establishmentCity?: string | null;
};

type MeResponse = {
  user: {
    id: string;
    displayName: string | null;
    username: string;
    profileType: string | null;
  } | null;
};

function profileLabel(type: string) {
  if (type === "PROFESSIONAL") return "Experiencia";
  if (type === "SHOP") return "Tienda";
  if (type === "ESTABLISHMENT") return "Lugar";
  return "Perfil";
}

/** Perfil público de la otra persona; los clientes no tienen. */
function publicProfileHref(u: ChatUser): string | null {
  if (u.profileType === "PROFESSIONAL") return `/profesional/${u.id}`;
  if (u.profileType === "ESTABLISHMENT") return `/establecimiento/${u.id}`;
  if (u.profileType === "SHOP") return `/sexshop/${u.username}`;
  if (u.profileType === "CREATOR") return `/profile/${u.username}`;
  return null;
}

function HeaderIdentity({ href, avatar, children }: { href: string | null; avatar: React.ReactNode; children: React.ReactNode }) {
  const cls = "flex min-w-0 flex-1 items-center gap-3 rounded-2xl py-0.5 pr-2 text-left";
  const inner = (
    <>
      {avatar}
      <span className="min-w-0 flex-1">{children}</span>
    </>
  );
  return href ? (
    <Link href={href} className={`${cls} transition hover:bg-white/[0.04]`} aria-label="Ver perfil">
      {inner}
    </Link>
  ) : (
    <div className={cls}>{inner}</div>
  );
}

function formatTime(dateStr: string) {
  return new Date(dateStr).toLocaleTimeString("es-CL", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatDate(dateStr: string) {
  const d = new Date(dateStr);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);

  if (d.toDateString() === today.toDateString()) return "Hoy";
  if (d.toDateString() === yesterday.toDateString()) return "Ayer";
  return d.toLocaleDateString("es-CL", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
}

export default function ChatPage() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const pathname = usePathname() || "/chats";
  const userId = String(params.userId || "");

  const [me, setMe] = useState<MeResponse["user"] | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [other, setOther] = useState<ChatUser | null>(null);
  const [quickTopics, setQuickTopics] = useState<QuickReplyTopic[]>([]);
  const [quickBusy, setQuickBusy] = useState<string | null>(null);
  /* "Escribiendo…" de la otra persona: hasta cuándo mostrarlo. Llega por el
     canal en tiempo real (y lo fija también la respuesta rápida pendiente). */
  const [typingUntil, setTypingUntil] = useState(0);
  const lastTypingSentRef = useRef(0);
  const [body, setBody] = useState("");
  const [attachment, setAttachment] = useState<File | null>(null);
  const [attachmentPreview, setAttachmentPreview] = useState<string | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /* Avisos que no deben tapar el chat (no se pudo enviar, foto sin permiso...). */
  const [toast, setToast] = useState<string | null>(null);
  const [chatState, setChatState] = useState<ChatState>({ iBlocked: false, theyBlocked: false, canSendImages: true });
  const [encounters, setEncounters] = useState<Record<string, Encounter>>({});
  const [encOptions, setEncOptions] = useState<EncounterOptions | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [encBusy, setEncBusy] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [lightbox, setLightbox] = useState<string | null>(null);

  const [activeBooking, setActiveBooking] = useState<MotelBooking | null>(null);
  const [bookingBusy, setBookingBusy] = useState(false);
  const [lastRealtimeAt, setLastRealtimeAt] = useState(0);
  const fallbackStepsMs = [2000, 5000, 10000, 20000] as const;
  const fallbackStepRef = useRef(0);
  const fallbackInFlightRef = useRef(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);

  function scrollToBottom(smooth = true) {
    if (messagesContainerRef.current) {
      messagesContainerRef.current.scrollTop = messagesContainerRef.current.scrollHeight;
    }
  }

  // Use useLayoutEffect to scroll before paint on initial load (prevents flash)
  useLayoutEffect(() => {
    if (!loading) {
      scrollToBottom(false);
    }
  }, [loading]);

  useEffect(() => {
    scrollToBottom();
  }, [messages.length]);

  async function loadBookingState(profile: MeResponse["user"] | null) {
    if (
      !profile ||
      !["CLIENT", "ESTABLISHMENT"].includes(
        String(profile.profileType || "").toUpperCase(),
      )
    ) {
      setActiveBooking(null);
      return;
    }
    try {
      const res = await apiFetch<{ booking: MotelBooking | null }>(
        `/motel/bookings/with/${userId}`,
      );
      setActiveBooking(res.booking || null);
    } catch {
      setActiveBooking(null);
    }
  }

  async function load() {
    const [meResp, msgResp] = await Promise.all([
      apiFetch<MeResponse>("/auth/me"),
      apiFetch<ConversationResponse>(`/messages/${userId}`),
    ]);
    setMe(meResp.user);
    applyConversation(msgResp);
    await loadBookingState(meResp.user);
    await loadEncounterOptions(meResp.user, msgResp.other);
  }

  function applyConversation(msgResp: ConversationResponse) {
    setMessages(msgResp.messages);
    setOther(msgResp.other);
    setQuickTopics(msgResp.quickReplies || []);
    if (msgResp.chat) setChatState(msgResp.chat);
    setEncounters(msgResp.encounters || {});
  }

  /** El botón "Solicitar encuentro" es sólo para clientes en el chat con una profesional. */
  async function loadEncounterOptions(profile: MeResponse["user"] | null, peer: ChatUser | null) {
    const type = String(profile?.profileType || "").toUpperCase();
    if (!peer || peer.profileType !== "PROFESSIONAL" || !["CLIENT", "VIEWER"].includes(type)) {
      setEncOptions(null);
      return;
    }
    try {
      setEncOptions(await apiFetch<EncounterOptions>(`/encounters/options/${userId}`));
    } catch {
      setEncOptions(null);
    }
  }

  function showToast(text: string) {
    setToast(text);
    window.setTimeout(() => setToast((t) => (t === text ? null : t)), 4500);
  }

  function errorText(e: any, fallback: string): string {
    return e?.body?.message || (typeof e?.message === "string" && !/^[A-Z_]+/.test(e.message) ? e.message : "") || fallback;
  }

  async function submitEncounter(draft: EncounterDraft): Promise<string | null> {
    try {
      const res = await apiFetch<{ message: Message; encounter: Encounter }>("/encounters", {
        method: "POST",
        body: JSON.stringify({ professionalId: userId, ...draft }),
      });
      setMessages((prev) => (prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]));
      setEncounters((prev) => ({ ...prev, [res.encounter.id]: res.encounter }));
      setEncOptions((o) => (o ? { ...o, pendingId: res.encounter.id } : o));
      setSheetOpen(false);
      return null;
    } catch (e: any) {
      return errorText(e, "No se pudo enviar la solicitud. Intenta de nuevo.");
    }
  }

  async function respondEncounter(id: string, accept: boolean) {
    setEncBusy(id);
    try {
      const res = await apiFetch<{ encounter: Encounter }>(`/encounters/${id}/${accept ? "accept" : "reject"}`, { method: "POST" });
      setEncounters((prev) => ({ ...prev, [id]: res.encounter }));
      await refreshConversationSilently();
    } catch (e: any) {
      showToast(errorText(e, "No se pudo responder la solicitud."));
      await refreshConversationSilently();
    } finally {
      setEncBusy(null);
    }
  }

  async function cancelEncounter(id: string) {
    setEncBusy(id);
    try {
      const res = await apiFetch<{ encounter: Encounter }>(`/encounters/${id}/cancel`, { method: "POST" });
      setEncounters((prev) => ({ ...prev, [id]: res.encounter }));
      setEncOptions((o) => (o ? { ...o, pendingId: null } : o));
    } catch (e: any) {
      showToast(errorText(e, "No se pudo cancelar."));
      await refreshConversationSilently();
    } finally {
      setEncBusy(null);
    }
  }

  async function setBlocked(block: boolean, reason?: string) {
    try {
      await apiFetch(`/messages/${userId}/block`, {
        method: block ? "POST" : "DELETE",
        ...(block ? { body: JSON.stringify(reason ? { report: true, reason } : {}) } : {}),
      });
      setChatState((s) => ({ ...s, iBlocked: block }));
      showToast(
        reason
          ? "Gracias por avisarnos. Lo bloqueamos y el equipo revisará el caso."
          : block
            ? "Bloqueado. No podrá escribirte."
            : "Desbloqueado.",
      );
    } catch (e: any) {
      showToast(errorText(e, "No se pudo completar la acción."));
    }
  }

  useEffect(() => {
    load()
      .catch((e: any) => {
        if (isAuthError(e)) {
          router.replace(`/login?next=${encodeURIComponent(pathname)}`);
          return;
        }
        if (e?.status === 403) {
          setError(
            "No puedes iniciar chat con este perfil. Suscríbete o espera a que habilite mensajes.",
          );
        } else {
          setError(e?.message || "Error");
        }
      })
      .finally(() => setLoading(false));
  }, [pathname, router, userId]);

  useEffect(() => {
    const draft = searchParams.get("draft");
    if (draft && !body) setBody(draft);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  async function refreshConversationSilently() {
    try {
      const msgResp = await apiFetch<ConversationResponse>(
        `/messages/${userId}`,
      );
      applyConversation(msgResp);
      await loadBookingState(me);
      if (encOptions) await loadEncounterOptions(me, msgResp.other);
    } catch {
      // silent polling
    }
  }

  async function applyBookingAction(
    action: "ACCEPT" | "REJECT" | "CONFIRM" | "CANCEL" | "FINISH",
  ) {
    if (!activeBooking) return;
    setBookingBusy(true);
    try {
      const payload: Record<string, any> = { action };
      if (action === "REJECT") {
        payload.rejectReason = "OTRO";
        payload.rejectNote = "No disponible";
      }
      const res = await apiFetch<{ booking: MotelBooking }>(
        `/motel/bookings/${activeBooking.id}/action`,
        {
          method: "POST",
          body: JSON.stringify(payload),
        },
      );
      setActiveBooking(res.booking || null);
      await refreshConversationSilently();
    } catch (e: any) {
      setError(e?.message || "No se pudo actualizar la reserva");
    } finally {
      setBookingBusy(false);
    }
  }

  // Se apaga solo al vencer, o cuando llega un mensaje suyo.
  useEffect(() => {
    if (!typingUntil) return;
    const t = setTimeout(() => setTypingUntil(0), Math.max(0, typingUntil - Date.now()));
    return () => clearTimeout(t);
  }, [typingUntil]);

  const lastMessageFromId = messages[messages.length - 1]?.fromId;
  const lastMessageId = messages[messages.length - 1]?.id;
  useEffect(() => {
    if (lastMessageFromId === userId) setTypingUntil(0);
  }, [lastMessageId, lastMessageFromId, userId]);

  const otherTyping = typingUntil > Date.now();

  useEffect(() => {
    if (otherTyping) scrollToBottom();
  }, [otherTyping]);

  /** Avisa al otro que estoy escribiendo (como mucho cada 3 segundos). */
  function notifyTyping() {
    const now = Date.now();
    if (now - lastTypingSentRef.current < 3000) return;
    lastTypingSentRef.current = now;
    apiFetch(`/messages/${userId}/typing`, { method: "POST" }).catch(() => {});
  }

  useEffect(() => {
    const disconnect = connectRealtime((event) => {
      if (event.type === "typing" && event.data?.fromId === userId) {
        setTypingUntil(Date.now() + Math.min(Number(event.data?.ms) || 5000, 10000));
        return;
      }
      if (
        ["connected", "hello", "ping", "message"].includes(
          event.type,
        )
      ) {
        fallbackStepRef.current = 0;
        setLastRealtimeAt(Date.now());
      }
      if (
        [
          "message",
          "encounter",
          "booking:new",
          "booking:update",
        ].includes(event.type)
      ) {
        refreshConversationSilently();
      }
    });

    return () => disconnect();
  }, [userId, me?.profileType]);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const schedule = (delayMs: number) => {
      timer = setTimeout(tick, delayMs);
    };

    const tick = () => {
      if (cancelled) return;

      const realtimeRecentlyActive = Date.now() - lastRealtimeAt < 6000;
      if (realtimeRecentlyActive) {
        fallbackStepRef.current = 0;
        schedule(fallbackStepsMs[0]);
        return;
      }

      if (fallbackInFlightRef.current) {
        const currentDelay =
          fallbackStepsMs[
            Math.min(fallbackStepRef.current, fallbackStepsMs.length - 1)
          ];
        schedule(currentDelay);
        return;
      }

      fallbackInFlightRef.current = true;
      refreshConversationSilently().finally(() => {
        fallbackInFlightRef.current = false;
        fallbackStepRef.current = Math.min(
          fallbackStepRef.current + 1,
          fallbackStepsMs.length - 1,
        );
        const nextDelay = fallbackStepsMs[fallbackStepRef.current];
        schedule(nextDelay);
      });
    };

    schedule(
      fallbackStepsMs[
        Math.min(fallbackStepRef.current, fallbackStepsMs.length - 1)
      ],
    );

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [userId, me?.profileType, lastRealtimeAt]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!body.trim() && !attachment) return;
    try {
      if (attachment) {
        const form = new FormData();
        form.append("file", attachment);
        const res = await fetch(`${API_URL}/messages/${userId}/attachment`, {
          method: "POST",
          credentials: "include",
          body: form,
        });
        if (!res.ok) {
          const j: any = await res.json().catch(() => ({}));
          if (j?.error === "IMAGE_NEEDS_REPLY") setChatState((s) => ({ ...s, canSendImages: false }));
          setAttachment(null);
          setAttachmentPreview(null);
          throw { body: { message: j?.message || "No se pudo enviar la foto." } };
        }
        const payload = (await res.json()) as { message: Message };
        setMessages((prev) => [...prev, payload.message]);
        setAttachment(null);
        setAttachmentPreview(null);
      }
      if (body.trim()) {
        const msg = await apiFetch<{ message: Message }>(
          `/messages/${userId}`,
          {
            method: "POST",
            body: JSON.stringify({ body }),
          },
        );
        setMessages((prev) => [...prev, msg.message]);
        setBody("");
      }
    } catch (e: any) {
      if (e?.body?.error === "CHAT_BLOCKED") await refreshConversationSilently();
      showToast(errorText(e, "No se pudo enviar el mensaje"));
    }
  }

  // El cliente toca "Tarifa", "Servicios"...: queda su pregunta en el chat y,
  // tras unos segundos de "escribiendo…", la respuesta que dejó la profesional.
  async function askQuick(topic: QuickReplyTopic) {
    if (quickBusy) return;
    setQuickBusy(topic.key);
    let waitMs = 0;
    try {
      const res = await apiFetch<{ messages: Message[]; replyInMs?: number }>(
        `/messages/${userId}/quick-reply`,
        {
          method: "POST",
          body: JSON.stringify({ topic: topic.key }),
        },
      );
      setMessages((prev) => {
        const known = new Set(prev.map((m) => m.id));
        return [...prev, ...res.messages.filter((m) => !known.has(m.id))];
      });
      waitMs = Math.min(Number(res.replyInMs) || 0, 10000);
      if (waitMs) setTypingUntil(Date.now() + waitMs + 1500);
    } catch (e: any) {
      setError(e?.body?.message || e?.message || "No se pudo enviar la pregunta");
    } finally {
      // Los botones quedan en pausa hasta que llega la respuesta; si el
      // tiempo real no la trae, se recarga la conversación.
      setTimeout(() => {
        setQuickBusy(null);
        if (waitMs) refreshConversationSilently();
      }, waitMs ? waitMs + 700 : 0);
    }
  }

  const isMotelOwnerChat =
    String(me?.profileType || "").toUpperCase() === "ESTABLISHMENT";
  const isClientChat = String(me?.profileType || "").toUpperCase() === "CLIENT";
  const hasMotelBooking = Boolean(activeBooking);
  const otherProfileHref = other ? publicProfileHref(other) : null;
  const otherOnline = Boolean(
    other?.isOnline && other.lastSeen && Date.now() - new Date(other.lastSeen).getTime() < 5 * 60 * 1000,
  );
  const canRequestEncounter =
    Boolean(encOptions?.enabled) && !encOptions?.pendingId && !chatState.iBlocked && !chatState.theyBlocked;

  const bookingMapsLink = activeBooking
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([activeBooking.establishmentAddress || "", activeBooking.establishmentCity || ""].join(" ").trim() || "motel")}`
    : "";

  // Group messages by date
  const groupedMessages = useMemo(() => {
    const groups: { date: string; messages: Message[] }[] = [];
    let currentDate = "";
    for (const m of messages) {
      const d = new Date(m.createdAt).toDateString();
      if (d !== currentDate) {
        currentDate = d;
        groups.push({ date: m.createdAt, messages: [m] });
      } else {
        groups[groups.length - 1].messages.push(m);
      }
    }
    return groups;
  }, [messages]);

  /* ── Loading ── */
  if (loading) {
    return (
      <div className="mx-auto flex h-[70vh] w-full max-w-3xl flex-col px-4 md:px-0">
        <div className="flex items-center gap-3 p-4">
          <div className="h-10 w-10 animate-pulse rounded-full bg-white/10" />
          <div className="space-y-2">
            <div className="h-4 w-32 animate-pulse rounded bg-white/10" />
            <div className="h-3 w-20 animate-pulse rounded bg-white/10" />
          </div>
        </div>
        <div className="flex-1 space-y-3 p-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className={`flex ${i % 2 === 0 ? "justify-end" : ""}`}>
              <div
                className={`h-12 animate-pulse rounded-2xl bg-white/10 ${i % 2 === 0 ? "w-2/5" : "w-3/5"}`}
              />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 md:px-0">
        <div className="flex items-center gap-3 p-4">
          <Link
            href="/chat"
            className="flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-white/5 text-white/70 transition hover:bg-white/10"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <span className="text-sm text-white/70">Volver</span>
        </div>
        <div className="mx-4 rounded-2xl border border-red-500/20 bg-red-500/10 p-6">
          <div className="flex items-center gap-3">
            <AlertCircle className="h-5 w-5 shrink-0 text-red-400" />
            <p className="text-sm text-red-200">{error}</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    /* En el teléfono la conversación ocupa la pantalla completa bajo la
       cabecera: sin bordes redondeados ni márgenes, como cualquier app de
       mensajería. En escritorio vuelve a ser la tarjeta centrada. */
    <div className="flex h-[calc(100dvh-76px)] w-full flex-col overflow-hidden bg-white/[0.02] md:mx-auto md:h-[calc(100vh-160px)] md:max-w-3xl md:rounded-3xl md:border md:border-white/10 md:bg-white/5 md:shadow-[0_10px_30px_rgba(0,0,0,0.35)] md:backdrop-blur-2xl">
      {/* ── Header ── */}
      <div className="relative z-20 flex shrink-0 items-center gap-2 border-b border-white/[0.07] bg-[#120c19]/80 px-2.5 py-2.5 backdrop-blur-xl sm:px-4">
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-fuchsia-400/30 to-transparent" />
        <Link
          href="/chat"
          aria-label="Volver a mis chats"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white/60 transition hover:bg-white/10 hover:text-white"
        >
          <ArrowLeft className="h-5 w-5" />
        </Link>

        {/* Foto y nombre llevan al perfil (si tiene perfil público). */}
        <HeaderIdentity
          href={otherProfileHref}
          avatar={
            <span className="relative shrink-0">
              <span className={`block rounded-full p-[2px] ${otherOnline ? "bg-gradient-to-br from-fuchsia-500 to-violet-500" : "bg-white/10"}`}>
                <span className="block rounded-full bg-[#120c19] p-[2px]">
                  <Avatar src={other?.avatarUrl} alt={other?.username} size={40} />
                </span>
              </span>
              {otherOnline && (
                <span className="absolute bottom-0.5 right-0.5 h-3 w-3 rounded-full border-2 border-[#120c19] bg-emerald-400" />
              )}
            </span>
          }
        >
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-[15px] font-semibold text-white">
              {other?.displayName || other?.username || "Chat"}
            </span>
            {other?.isVerified && <BadgeCheck className="h-4 w-4 shrink-0 text-sky-400" aria-label="Verificada" />}
            {otherProfileHref && <ChevronRight className="h-3.5 w-3.5 shrink-0 text-white/30" />}
          </span>
          <span className="block truncate text-[12px] text-white/45">
            {otherTyping ? (
              <span className="font-medium text-fuchsia-300">escribiendo…</span>
            ) : otherOnline ? (
              <span className="text-emerald-300/90">En línea</span>
            ) : (
              <>
                {other ? profileLabel(other.profileType) : ""}
                {other?.city ? ` · ${other.city}` : ""}
                {otherProfileHref ? " · Ver perfil" : ""}
              </>
            )}
          </span>
        </HeaderIdentity>

        {canRequestEncounter && (
          <button
            type="button"
            onClick={() => setSheetOpen(true)}
            className="flex shrink-0 items-center gap-1.5 rounded-full bg-gradient-to-r from-fuchsia-600 to-violet-600 px-3 py-2 text-[12px] font-semibold text-white shadow-[0_6px_18px_rgba(192,38,211,0.35)] transition hover:brightness-110"
          >
            <CalendarHeart className="h-4 w-4" />
            <span className="hidden min-[400px]:inline">Agendar</span>
          </button>
        )}
        {other && me?.id !== other.id && (
          <ChatMenu
            iBlocked={chatState.iBlocked}
            onBlock={() => setBlocked(true)}
            onUnblock={() => setBlocked(false)}
            onReport={() => setReportOpen(true)}
          />
        )}
      </div>

      {/* ── Booking card ── */}
      {hasMotelBooking && (
        <div className="shrink-0 space-y-2 border-b border-white/10 bg-white/[0.03] px-4 py-3">
          {/* Motel booking card */}
          {hasMotelBooking && (
            <div className="rounded-xl border border-fuchsia-500/20 bg-gradient-to-r from-fuchsia-500/[0.08] to-violet-500/[0.05] p-3">
              <div className="flex items-center gap-2">
                <Hotel className="h-4 w-4 text-fuchsia-400" />
                <span className="text-xs font-semibold text-fuchsia-300">
                  Reserva motel/hotel
                </span>
              </div>
              <div className="mt-2 grid gap-1 text-[11px] text-white/60">
                <div className="flex items-center gap-1.5">
                  <span className="text-white/40">Habitación:</span>{" "}
                  {activeBooking?.roomName || "Habitación"}
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-white/40">Tramo:</span>{" "}
                  {activeBooking?.durationType || "3H"}
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-white/40">Inicio:</span>{" "}
                  {activeBooking?.startAt
                    ? new Date(activeBooking.startAt).toLocaleString("es-CL")
                    : "por confirmar"}
                </div>
                {activeBooking?.basePriceClp &&
                  activeBooking.basePriceClp >
                    Number(activeBooking.priceClp || 0) && (
                    <div className="flex items-center gap-1.5">
                      <span className="text-white/40">Base:</span>{" "}
                      <span className="line-through">
                        $
                        {Number(activeBooking.basePriceClp).toLocaleString(
                          "es-CL",
                        )}
                      </span>
                    </div>
                  )}
                <div className="flex items-center gap-1.5">
                  <DollarSign className="h-3 w-3 text-white/40" />
                  <span className="font-medium text-white/80">
                    $
                    {Number(activeBooking?.priceClp || 0).toLocaleString(
                      "es-CL",
                    )}
                  </span>
                  {Number(activeBooking?.discountClp || 0) > 0 && (
                    <span className="text-emerald-400">
                      (-$
                      {Number(activeBooking?.discountClp || 0).toLocaleString(
                        "es-CL",
                      )}
                      )
                    </span>
                  )}
                </div>
                {activeBooking?.confirmationCode && (
                  <div className="flex items-center gap-1.5">
                    <span className="text-white/40">Código:</span>
                    <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white/90">
                      {activeBooking.confirmationCode}
                    </span>
                  </div>
                )}
              </div>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {isMotelOwnerChat && activeBooking?.status === "PENDIENTE" && (
                  <>
                    <button
                      className="rounded-lg bg-gradient-to-r from-fuchsia-600 to-violet-600 px-3 py-1.5 text-[11px] font-semibold transition hover:brightness-110"
                      disabled={bookingBusy}
                      onClick={() => applyBookingAction("ACCEPT")}
                    >
                      {bookingBusy ? "..." : "Aceptar"}
                    </button>
                    <button
                      className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-[11px] text-white/80 transition hover:bg-white/10"
                      disabled={bookingBusy}
                      onClick={() => applyBookingAction("REJECT")}
                    >
                      {bookingBusy ? "..." : "Rechazar"}
                    </button>
                  </>
                )}
                {isClientChat && activeBooking?.status === "ACEPTADA" && (
                  <button
                    className="rounded-lg bg-gradient-to-r from-fuchsia-600 to-violet-600 px-3 py-1.5 text-[11px] font-semibold transition hover:brightness-110"
                    disabled={bookingBusy}
                    onClick={() => applyBookingAction("CONFIRM")}
                  >
                    {bookingBusy ? "..." : "Confirmar"}
                  </button>
                )}
                {isClientChat &&
                  ["PENDIENTE", "ACEPTADA", "CONFIRMADA"].includes(
                    String(activeBooking?.status || ""),
                  ) && (
                    <button
                      className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-[11px] text-white/80 transition hover:bg-white/10"
                      disabled={bookingBusy}
                      onClick={() => applyBookingAction("CANCEL")}
                    >
                      {bookingBusy ? "..." : "Cancelar"}
                    </button>
                  )}
                {isMotelOwnerChat && activeBooking?.status === "CONFIRMADA" && (
                  <button
                    className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-[11px] text-white/80 transition hover:bg-white/10"
                    disabled={bookingBusy}
                    onClick={() => applyBookingAction("FINISH")}
                  >
                    {bookingBusy ? "..." : "Finalizar"}
                  </button>
                )}
                {activeBooking?.status === "CONFIRMADA" && (
                  <a
                    href={bookingMapsLink}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-[11px] text-white/80 transition hover:bg-white/10"
                  >
                    <MapPin className="mr-1 inline h-3 w-3" />
                    Maps
                  </a>
                )}
              </div>
            </div>
          )}

        </div>
      )}

      {/* Perfil retenido por actividad sospechosa: aviso fijo para el cliente. */}
      {other?.accountHold && me?.id !== other.id && (
        <div className="mx-4 mt-3 flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-100">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
          <p>
            <b>Perfil en revisión.</b> Esta cuenta fue marcada como sospechosa y está suspendida mientras verificamos su identidad.
            No transfieras dinero ni abonos por adelantado.
          </p>
        </div>
      )}

      {/* ── Messages ── */}
      <div
        ref={messagesContainerRef}
        className="relative flex-1 overflow-y-auto overscroll-contain bg-[radial-gradient(120%_60%_at_100%_0%,rgba(192,38,211,0.10),transparent_60%),radial-gradient(90%_50%_at_0%_100%,rgba(124,58,237,0.10),transparent_60%)] px-3 py-3 sm:px-5"
      >
        {!messages.length ? (
          <div className="flex h-full flex-col items-center justify-center px-6 text-center">
            <div className="relative mb-4">
              <div className="absolute inset-0 rounded-full bg-fuchsia-500/30 blur-2xl" />
              <div className="relative rounded-full bg-gradient-to-br from-fuchsia-500 to-violet-500 p-[2px]">
                <div className="rounded-full bg-[#120c19] p-1">
                  <Avatar src={other?.avatarUrl} alt={other?.username} size={72} />
                </div>
              </div>
            </div>
            <p className="text-base font-semibold text-white">{other?.displayName || other?.username}</p>
            <p className="mt-1 max-w-xs text-xs text-white/45">
              {quickTopics.length
                ? "Toca una pregunta para ver la respuesta al instante, o escribe tu mensaje."
                : "Saluda y cuéntale qué buscas. Sé respetuoso: los mensajes ofensivos se pueden reportar."}
            </p>
            {canRequestEncounter && (
              <button
                type="button"
                onClick={() => setSheetOpen(true)}
                className="mt-5 flex items-center gap-3 rounded-2xl border border-fuchsia-400/25 bg-gradient-to-br from-fuchsia-500/15 to-violet-500/10 px-4 py-3 text-left transition hover:from-fuchsia-500/25"
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-fuchsia-500/25">
                  <CalendarHeart className="h-5 w-5 text-fuchsia-100" />
                </span>
                <span>
                  <span className="block text-[13px] font-semibold text-white">Solicitar encuentro</span>
                  <span className="block text-[11px] text-white/50">Elige cuándo y dónde · responde por WhatsApp</span>
                </span>
              </button>
            )}
          </div>
        ) : (
          <div>
            {groupedMessages.map((group) => (
              <div key={group.date}>
                <div className="my-3 flex justify-center">
                  <span className="rounded-full border border-white/[0.08] bg-[#1a1222]/85 px-3 py-1 text-[11px] font-medium capitalize text-white/55 shadow-sm backdrop-blur-md">
                    {formatDate(group.date)}
                  </span>
                </div>

                {group.messages.map((m, idx) => {
                  const isMine = m.fromId === me?.id;
                  const isImage = m.body.startsWith("ATTACHMENT_IMAGE:");
                  const imageUrl = isImage ? resolveMediaUrl(m.body.slice("ATTACHMENT_IMAGE:".length)) : null;
                  const prevMsg = idx > 0 ? group.messages[idx - 1] : null;
                  const nextMsg = group.messages[idx + 1];
                  const firstOfRun = prevMsg?.fromId !== m.fromId;
                  const lastOfRun = nextMsg?.fromId !== m.fromId;
                  const otherName = other?.displayName || other?.username || "";

                  if (m.body.startsWith(ENCOUNTER_REQUEST_PREFIX) || m.body.startsWith(ENCOUNTER_RESULT_PREFIX)) {
                    const isRequest = m.body.startsWith(ENCOUNTER_REQUEST_PREFIX);
                    const enc = encounters[m.body.slice((isRequest ? ENCOUNTER_REQUEST_PREFIX : ENCOUNTER_RESULT_PREFIX).length)];
                    if (!enc && !isRequest) return null;
                    const proName = enc && me?.id === enc.professionalId ? me?.displayName || me?.username || "" : otherName;
                    return (
                      <div key={m.id} className={`flex ${isMine ? "justify-end" : "justify-start"} my-3`}>
                        {isRequest ? (
                          <EncounterRequestCard
                            enc={enc}
                            viewerId={me?.id}
                            otherName={otherName}
                            busy={encBusy === enc?.id}
                            onRespond={respondEncounter}
                            onCancel={cancelEncounter}
                            time={formatTime(m.createdAt)}
                          />
                        ) : (
                          <EncounterResultCard
                            enc={enc}
                            viewerId={me?.id}
                            proName={proName}
                            onWrite={() => inputRef.current?.focus()}
                            time={formatTime(m.createdAt)}
                          />
                        )}
                      </div>
                    );
                  }

                  const meta = (
                    <span className={`inline-flex items-center gap-0.5 text-[10px] tabular-nums ${isMine ? "text-white/65" : "text-white/35"}`}>
                      {formatTime(m.createdAt)}
                      {isMine &&
                        (m.readAt ? (
                          <CheckCheck className="h-3.5 w-3.5 text-sky-300" aria-label="Leído" />
                        ) : (
                          <Check className="h-3.5 w-3.5" aria-label="Enviado" />
                        ))}
                    </span>
                  );
                  /* Esquinas como en las apps de mensajería: la "colita" sólo
                     en el último mensaje de cada tanda. */
                  const corners = isMine
                    ? `rounded-[20px] rounded-br-md ${firstOfRun ? "" : "rounded-tr-md"}`
                    : `rounded-[20px] rounded-bl-md ${firstOfRun ? "" : "rounded-tl-md"}`;

                  return (
                    <div
                      key={m.id}
                      className={`flex items-end gap-2 ${isMine ? "justify-end" : "justify-start"} ${firstOfRun ? "mt-3" : "mt-[3px]"}`}
                    >
                      {!isMine && (
                        <span className="w-7 shrink-0">
                          {lastOfRun && <Avatar src={other?.avatarUrl} alt={other?.username} size={28} />}
                        </span>
                      )}
                      {isImage && imageUrl ? (
                        <button
                          type="button"
                          onClick={() => setLightbox(imageUrl)}
                          className={`group relative max-w-[70%] overflow-hidden ${corners} border ${isMine ? "border-fuchsia-400/30" : "border-white/10"} bg-white/5 shadow-[0_6px_20px_rgba(0,0,0,0.35)]`}
                        >
                          <img
                            src={imageUrl}
                            alt="Foto enviada"
                            className="block max-h-80 w-full max-w-[260px] object-cover transition group-hover:brightness-110"
                            loading="lazy"
                            onLoad={() => {
                              // La foto agranda la conversación al cargar: si estaba abajo, que siga abajo.
                              const el = messagesContainerRef.current;
                              if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 450) scrollToBottom();
                            }}
                          />
                          <span className="absolute bottom-1.5 right-2 rounded-full bg-black/45 px-1.5 py-0.5 backdrop-blur-sm">{meta}</span>
                        </button>
                      ) : (
                        <div
                          className={`max-w-[78%] px-3.5 py-2 text-[15px] leading-snug sm:max-w-[70%] ${corners} ${
                            isMine
                              ? "bg-gradient-to-br from-fuchsia-600 to-violet-600 text-white shadow-[0_6px_18px_rgba(168,85,247,0.28)]"
                              : "border border-white/[0.08] bg-white/[0.07] text-white/90 backdrop-blur-sm"
                          }`}
                        >
                          <span className="whitespace-pre-wrap break-words">{m.body}</span>
                          {/* La hora flota a la derecha: en la misma línea si cabe, si no en la siguiente. */}
                          <span className="float-right ml-2.5 mt-[7px] leading-none">{meta}</span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        )}
        {/* La otra persona está escribiendo */}
        {otherTyping && (
          <div className="mt-3 flex items-end gap-2" aria-live="polite" aria-label="Escribiendo">
            <span className="w-7 shrink-0">
              <Avatar src={other?.avatarUrl} alt={other?.username} size={28} />
            </span>
            <div className="flex items-center gap-1 rounded-[20px] rounded-bl-md border border-white/[0.08] bg-white/[0.07] px-4 py-3">
              {[0, 160, 320].map((delay) => (
                <span
                  key={delay}
                  className="h-2 w-2 animate-bounce rounded-full bg-fuchsia-200/70"
                  style={{ animationDelay: `${delay}ms`, animationDuration: "1s" }}
                />
              ))}
            </div>
          </div>
        )}
        <div ref={messagesEndRef} className="h-1" />
      </div>

      {/* ── Preguntas rápidas (tarifa, servicios...) ── */}
      {quickTopics.length > 0 && other && me?.id !== other.id && !chatState.iBlocked && !chatState.theyBlocked && (
        <div className="shrink-0 border-t border-white/[0.06] bg-[#120c19]/70 px-3 pt-2.5 backdrop-blur-xl">
          <p className="mb-1.5 flex items-center gap-1 px-1 text-[10px] uppercase tracking-wide text-white/35">
            <Zap className="h-3 w-3 text-fuchsia-300/70" />
            Pregunta rápida
          </p>
          <div className="-mx-3 flex gap-2 overflow-x-auto px-3 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {quickTopics.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => askQuick(t)}
                disabled={Boolean(quickBusy)}
                className="shrink-0 rounded-full border border-fuchsia-400/25 bg-fuchsia-500/10 px-3.5 py-1.5 text-xs font-medium text-fuchsia-100 transition hover:bg-fuchsia-500/20 disabled:opacity-50"
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* ── Avisos breves ── */}
      {toast && (
        <div className="pointer-events-none relative z-20 shrink-0">
          <div className="absolute inset-x-0 bottom-2 flex justify-center px-4">
            <p className="pointer-events-auto max-w-sm rounded-2xl border border-white/10 bg-[#1c1424]/95 px-4 py-2.5 text-center text-[12px] text-white/85 shadow-[0_10px_30px_rgba(0,0,0,0.45)] backdrop-blur-xl">
              {toast}
            </p>
          </div>
        </div>
      )}

      {/* ── Input bar ── */}
      {chatState.iBlocked || chatState.theyBlocked ? (
        <div className="flex shrink-0 flex-col items-center gap-2 border-t border-white/[0.07] bg-[#120c19]/80 px-4 pt-4 pb-[calc(5rem+env(safe-area-inset-bottom))] text-center backdrop-blur-xl md:pb-4">
          <p className="flex items-center gap-2 text-[13px] text-white/60">
            <Ban className="h-4 w-4 text-white/40" />
            {chatState.iBlocked
              ? `Bloqueaste a ${other?.displayName || other?.username || "este perfil"}.`
              : "No puedes responder a esta conversación."}
          </p>
          {chatState.iBlocked && (
            <button
              type="button"
              onClick={() => setBlocked(false)}
              className="rounded-full border border-white/15 bg-white/5 px-4 py-1.5 text-[12px] font-medium text-white/80 transition hover:bg-white/10"
            >
              Desbloquear
            </button>
          )}
        </div>
      ) : (
        <form
          onSubmit={send}
          /* El hueco de abajo deja pasar la barra de navegación fija del móvil:
             sin él, el campo quedaba escondido detrás de ella. */
          className="shrink-0 border-t border-white/[0.07] bg-[#120c19]/80 px-2.5 pt-2.5 pb-[calc(4.75rem+env(safe-area-inset-bottom))] backdrop-blur-xl sm:px-4 md:pb-3"
        >
          {attachmentPreview && (
            <div className="mb-2 flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-2">
              <img src={attachmentPreview} alt="Foto a enviar" className="h-14 w-14 rounded-xl object-cover" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs text-white/70">{attachment?.name}</p>
                <p className="text-[10px] text-white/35">
                  {attachment?.size ? `${(attachment.size / 1024).toFixed(0)} KB · se enviará al tocar enviar` : ""}
                </p>
              </div>
              <button
                type="button"
                aria-label="Quitar foto"
                onClick={() => {
                  setAttachment(null);
                  setAttachmentPreview(null);
                }}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-white/5 text-white/60 transition hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}
          <div className="flex items-end gap-2">
            <div className="flex min-w-0 flex-1 items-end rounded-[24px] border border-white/10 bg-white/[0.06] pl-1 transition focus-within:border-fuchsia-400/40 focus-within:bg-white/[0.08] focus-within:shadow-[0_0_0_3px_rgba(217,70,239,0.10)]">
              {!chatState.canSendImages ? (
                /* Fotos sólo cuando la otra persona ya respondió: evita imágenes no pedidas. */
                <button
                  type="button"
                  aria-label="Fotos no disponibles todavía"
                  onClick={() => showToast("Podrás enviar fotos cuando te responda.")}
                  className="flex h-11 w-10 shrink-0 items-center justify-center rounded-full text-white/20"
                >
                  <ImageOff className="h-5 w-5" />
                </button>
              ) : (
                <label
                  aria-label="Adjuntar foto"
                  className="flex h-11 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full text-white/45 transition hover:text-fuchsia-200"
                >
                  <ImagePlus className="h-5 w-5" />
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0] || null;
                      e.target.value = "";
                      setAttachment(file);
                      if (!file) {
                        setAttachmentPreview(null);
                        return;
                      }
                      const reader = new FileReader();
                      reader.onload = () => setAttachmentPreview(String(reader.result || ""));
                      reader.readAsDataURL(file);
                    }}
                  />
                </label>
              )}
              <input
                ref={inputRef}
                /* 16px: por debajo de ese tamaño Safari en iPhone hace zoom al
                   enfocar el campo y deja la página descuadrada. */
                className="h-11 min-w-0 flex-1 bg-transparent pr-4 text-base text-white placeholder-white/35 outline-none md:text-[15px]"
                placeholder="Escribe un mensaje…"
                value={body}
                onChange={(e) => {
                  setBody(e.target.value);
                  if (e.target.value.trim()) notifyTyping();
                }}
              />
            </div>
            <button
              type="submit"
              aria-label="Enviar"
              disabled={!body.trim() && !attachment}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-fuchsia-500 to-violet-600 text-white shadow-[0_6px_18px_rgba(192,38,211,0.4)] transition hover:brightness-110 active:scale-95 disabled:opacity-30 disabled:shadow-none"
            >
              <Send className="h-[18px] w-[18px] -translate-x-px translate-y-px" />
            </button>
          </div>
        </form>
      )}

      {/* Foto en grande */}
      {lightbox && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/90 p-4 backdrop-blur-sm" onClick={() => setLightbox(null)} role="dialog" aria-modal="true" aria-label="Foto">
          <img src={lightbox} alt="Foto" className="max-h-full max-w-full rounded-2xl object-contain" />
          <button type="button" aria-label="Cerrar" className="absolute right-4 top-4 flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white" onClick={() => setLightbox(null)}>
            <X className="h-5 w-5" />
          </button>
        </div>
      )}

      {encOptions && other && (
        <EncounterSheet
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          proName={other.displayName || other.username}
          options={encOptions}
          onSubmit={submitEncounter}
        />
      )}
      <ReportSheet
        open={reportOpen}
        name={other?.displayName || other?.username || "este perfil"}
        onClose={() => setReportOpen(false)}
        onSubmit={async (reason) => {
          await setBlocked(true, reason);
          setReportOpen(false);
        }}
      />
    </div>
  );
}
