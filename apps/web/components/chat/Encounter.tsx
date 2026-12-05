"use client";

import { useEffect, useMemo, useState } from "react";
import {
  CalendarHeart,
  Car,
  Check,
  Clock,
  Hourglass,
  Loader2,
  MapPin,
  MessageCircle,
  Phone,
  Send,
  Sparkles,
  X,
  Zap,
} from "lucide-react";

/* ── Tipos (mismos campos que devuelve la API) ── */

export type EncounterStatus = "PENDING" | "ACCEPTED" | "REJECTED" | "EXPIRED" | "CANCELLED";

export type Encounter = {
  id: string;
  clientId: string;
  professionalId: string;
  status: EncounterStatus;
  asap: boolean;
  date: string | null;
  time: string | null;
  place: "SU_LUGAR" | "DOMICILIO" | string;
  comuna: string | null;
  comment: string | null;
  expiresAt: string;
  respondedAt: string | null;
  respondedVia: string | null;
  createdAt: string;
  phone?: string | null;
};

export type EncounterOptions = {
  enabled: boolean;
  pendingId: string | null;
  incall: boolean;
  outcall: boolean;
  asapMinutes: number;
  scheduledMinutes: number;
};

export const ENCOUNTER_REQUEST_PREFIX = "ENCOUNTER_REQUEST:";
export const ENCOUNTER_RESULT_PREFIX = "ENCOUNTER_RESULT:";

/** Texto corto para la lista de chats y avisos. */
export function encounterPreview(body: string): string | null {
  if (body.startsWith(ENCOUNTER_REQUEST_PREFIX)) return "📅 Solicitud de encuentro";
  if (body.startsWith(ENCOUNTER_RESULT_PREFIX)) return "📅 Respuesta a la solicitud";
  return null;
}

/* ── Fechas en hora de Chile ── */

const TZ = "America/Santiago";

function chileDate(offsetDays = 0): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(Date.now() + offsetDays * 86400000));
}

function chileMinutesNow(): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false })
    .formatToParts(new Date());
  const h = Number(parts.find((p) => p.type === "hour")?.value || 0) % 24;
  const m = Number(parts.find((p) => p.type === "minute")?.value || 0);
  return h * 60 + m;
}

function dayLabel(date: string, offset: number): string {
  if (offset === 0) return "Hoy";
  if (offset === 1) return "Mañana";
  const [y, m, d] = date.split("-").map(Number);
  const wd = new Intl.DateTimeFormat("es-CL", { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d)));
  return `${wd.replace(".", "")} ${d}`;
}

export function whenText(e: Pick<Encounter, "asap" | "date" | "time">): string {
  if (e.asap || !e.date) return "Lo antes posible";
  const at = e.time ? ` · ${e.time}` : "";
  for (let i = 0; i < 7; i++) {
    if (chileDate(i) === e.date) return `${i < 2 ? dayLabel(e.date, i) : capitalize(dayLabel(e.date, i))}${at}`;
  }
  const [, m, d] = e.date.split("-");
  return `${d}-${m}${at}`;
}

export function whereText(e: Pick<Encounter, "place" | "comuna">): string {
  if (e.place === "DOMICILIO") return e.comuna ? `A domicilio · ${e.comuna}` : "A domicilio";
  return "En su lugar";
}

function capitalize(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Segundos que faltan, con un reloj que avanza sólo mientras importa. */
function useCountdown(until: string, active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return Math.max(0, Math.floor((new Date(until).getTime() - now) / 1000));
}

function mmss(sec: number) {
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
}

/* ── Insignia de estado ── */

const STATUS_STYLE: Record<EncounterStatus, { label: string; cls: string }> = {
  PENDING: { label: "Esperando", cls: "border-amber-400/30 bg-amber-400/10 text-amber-200" },
  ACCEPTED: { label: "Aceptada", cls: "border-emerald-400/30 bg-emerald-400/10 text-emerald-200" },
  REJECTED: { label: "No disponible", cls: "border-rose-400/30 bg-rose-400/10 text-rose-200" },
  EXPIRED: { label: "Vencida", cls: "border-white/15 bg-white/5 text-white/50" },
  CANCELLED: { label: "Cancelada", cls: "border-white/15 bg-white/5 text-white/50" },
};

function StatusBadge({ status }: { status: EncounterStatus }) {
  const s = STATUS_STYLE[status] || STATUS_STYLE.EXPIRED;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${s.cls}`}>
      {status === "PENDING" && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-300" />}
      {status === "ACCEPTED" && <Check className="h-3 w-3" />}
      {s.label}
    </span>
  );
}

function Row({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="flex items-start gap-2.5">
      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/[0.06] text-fuchsia-200">
        {icon}
      </span>
      <div className="min-w-0">
        <p className="text-[10px] uppercase tracking-wide text-white/40">{label}</p>
        <p className="break-words text-[13px] font-medium text-white/90">{value}</p>
      </div>
    </div>
  );
}

/* ── Tarjeta de la solicitud (mensaje del cliente) ── */

export function EncounterRequestCard({
  enc,
  viewerId,
  otherName,
  busy,
  onRespond,
  onCancel,
  time,
}: {
  enc: Encounter | undefined;
  viewerId: string | undefined;
  otherName: string;
  busy: boolean;
  onRespond: (id: string, accept: boolean) => void;
  onCancel: (id: string) => void;
  time: string;
}) {
  const pending = enc?.status === "PENDING";
  const left = useCountdown(enc?.expiresAt || new Date().toISOString(), Boolean(pending));
  if (!enc) {
    return (
      <div className="w-[280px] rounded-2xl border border-white/10 bg-white/5 p-4 text-xs text-white/50">
        Solicitud de encuentro
      </div>
    );
  }
  const amClient = viewerId === enc.clientId;
  const amPro = viewerId === enc.professionalId;
  const live = pending && left > 0;

  return (
    <div className="w-[290px] max-w-full overflow-hidden rounded-3xl border border-fuchsia-400/20 bg-[#16101f] shadow-[0_10px_30px_rgba(168,85,247,0.15)]">
      <div className="relative bg-gradient-to-br from-fuchsia-600/35 via-violet-600/25 to-transparent px-4 pb-3 pt-3.5">
        <div className="pointer-events-none absolute -right-6 -top-8 h-24 w-24 rounded-full bg-fuchsia-500/20 blur-2xl" />
        <div className="relative flex items-center gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10">
            <CalendarHeart className="h-4 w-4 text-fuchsia-100" />
          </span>
          <div className="min-w-0">
            <p className="whitespace-nowrap text-[13px] font-semibold text-white">Solicitud de encuentro</p>
            <div className="mt-0.5 flex items-center gap-1.5">
              <StatusBadge status={live || !pending ? enc.status : "EXPIRED"} />
              <span className="truncate text-[10px] text-white/50">{amClient ? `para ${otherName}` : `de ${otherName}`}</span>
            </div>
          </div>
        </div>
      </div>

      <div className="space-y-2.5 px-4 py-3">
        <Row
          icon={enc.asap ? <Zap className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
          label="Cuándo"
          value={whenText(enc)}
        />
        <Row
          icon={enc.place === "DOMICILIO" ? <Car className="h-3.5 w-3.5" /> : <MapPin className="h-3.5 w-3.5" />}
          label="Dónde"
          value={whereText(enc)}
        />
        {enc.comment && (
          <div className="rounded-xl border border-white/[0.06] bg-white/[0.03] px-3 py-2 text-[12px] italic leading-snug text-white/70">
            “{enc.comment}”
          </div>
        )}
      </div>

      {live && amPro && (
        <div className="space-y-2 border-t border-white/[0.06] px-4 pb-3.5 pt-3">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => onRespond(enc.id, false)}
              className="rounded-xl border border-white/15 bg-white/5 py-2.5 text-[13px] font-semibold text-white/80 transition hover:bg-white/10 disabled:opacity-50"
            >
              Rechazar
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => onRespond(enc.id, true)}
              className="flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 py-2.5 text-[13px] font-semibold text-white shadow-[0_6px_18px_rgba(16,185,129,0.3)] transition hover:brightness-110 disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
              Aceptar
            </button>
          </div>
          <p className="flex items-center justify-center gap-1 text-[10px] text-white/40">
            <Hourglass className="h-3 w-3" /> Vence en {mmss(left)} · si aceptas, le damos tu número
          </p>
        </div>
      )}

      {live && amClient && (
        <div className="flex items-center justify-between gap-2 border-t border-white/[0.06] px-4 py-2.5">
          <p className="flex items-center gap-1.5 text-[11px] text-white/55">
            <Loader2 className="h-3 w-3 animate-spin text-amber-300" />
            Le llegó a su WhatsApp · {mmss(left)}
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => onCancel(enc.id)}
            className="text-[11px] font-medium text-white/45 underline-offset-2 transition hover:text-white/80 hover:underline disabled:opacity-50"
          >
            Cancelar
          </button>
        </div>
      )}

      <p className="px-4 pb-2 text-right text-[10px] text-white/30">{time}</p>
    </div>
  );
}

/* ── Tarjeta de la respuesta (aceptó / rechazó / venció) ── */

export function EncounterResultCard({
  enc,
  viewerId,
  proName,
  onWrite,
  time,
}: {
  enc: Encounter | undefined;
  viewerId: string | undefined;
  proName: string;
  onWrite: () => void;
  time: string;
}) {
  if (!enc) return null;
  const amClient = viewerId === enc.clientId;
  const summary = `${whenText(enc)} · ${whereText(enc)}`;

  if (enc.status === "ACCEPTED") {
    const digits = (enc.phone || "").replace(/\D/g, "");
    const waText = encodeURIComponent(`Hola ${proName}, te escribo por la solicitud que aceptaste en UZEED (${summary}).`);
    return (
      <div className="w-[290px] max-w-full overflow-hidden rounded-3xl border border-emerald-400/25 bg-[#0f1a17] shadow-[0_10px_30px_rgba(16,185,129,0.15)]">
        <div className="relative bg-gradient-to-br from-emerald-500/30 via-teal-500/15 to-transparent px-4 pb-3 pt-4 text-center">
          <div className="mx-auto mb-2 flex h-11 w-11 items-center justify-center rounded-full bg-emerald-400/20 ring-4 ring-emerald-400/10">
            <Sparkles className="h-5 w-5 text-emerald-200" />
          </div>
          <p className="text-[15px] font-semibold text-white">
            {amClient ? `¡${proName} aceptó!` : "Aceptaste la solicitud"}
          </p>
          <p className="mt-0.5 text-[11px] text-white/55">{summary}</p>
        </div>
        {amClient ? (
          <div className="space-y-3 px-4 pb-3 pt-3">
            <p className="text-center text-[12px] text-white/70">Ponte en contacto con {proName} al</p>
            <p className="text-center font-mono text-xl font-bold tracking-wide text-white">{enc.phone || "—"}</p>
            {digits && (
              <div className="grid grid-cols-2 gap-2">
                <a
                  href={`https://wa.me/${digits}?text=${waText}`}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center justify-center gap-1.5 rounded-xl bg-[#25D366] py-2.5 text-[13px] font-semibold text-[#06260f] transition hover:brightness-110"
                >
                  <MessageCircle className="h-4 w-4" /> WhatsApp
                </a>
                <a
                  href={`tel:+${digits}`}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/5 py-2.5 text-[13px] font-semibold text-white transition hover:bg-white/10"
                >
                  <Phone className="h-4 w-4" /> Llamar
                </a>
              </div>
            )}
          </div>
        ) : (
          <p className="px-4 pb-1 pt-3 text-center text-[12px] text-white/60">Le compartimos tu número para que te contacte.</p>
        )}
        <p className="px-4 pb-2 text-right text-[10px] text-white/30">{time}</p>
      </div>
    );
  }

  const rejected = enc.status === "REJECTED";
  return (
    <div className="w-[290px] max-w-full overflow-hidden rounded-3xl border border-white/10 bg-[#17131c]">
      <div className="px-4 pb-2 pt-4 text-center">
        <div className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-white/[0.06]">
          {rejected ? <X className="h-5 w-5 text-rose-200" /> : <Hourglass className="h-5 w-5 text-white/50" />}
        </div>
        <p className="text-[14px] font-semibold text-white">
          {amClient
            ? rejected
              ? `${proName} no puede en ese horario`
              : `${proName} no alcanzó a responder`
            : rejected
              ? "Rechazaste la solicitud"
              : "La solicitud venció sin respuesta"}
        </p>
        <p className="mt-0.5 text-[11px] text-white/45">{summary}</p>
      </div>
      {amClient && (
        <div className="px-4 pb-3 pt-1">
          <p className="mb-2.5 text-center text-[12px] text-white/65">Contáctala para conocer sus horarios.</p>
          <button
            type="button"
            onClick={onWrite}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-fuchsia-600 to-violet-600 py-2.5 text-[13px] font-semibold text-white transition hover:brightness-110"
          >
            <MessageCircle className="h-4 w-4" /> Escribirle
          </button>
        </div>
      )}
      <p className="px-4 pb-2 text-right text-[10px] text-white/30">{time}</p>
    </div>
  );
}

/* ── Formulario (hoja inferior en el teléfono, ventana en escritorio) ── */

export type EncounterDraft = {
  asap: boolean;
  date: string | null;
  time: string | null;
  place: "SU_LUGAR" | "DOMICILIO";
  comuna: string;
  comment: string;
};

function timeSlots(dayOffset: number): string[] {
  const out: string[] = [];
  // Hoy: desde la próxima media hora con al menos 30 minutos de margen.
  const start = dayOffset === 0 ? Math.ceil((chileMinutesNow() + 30) / 30) * 30 : 0;
  for (let m = start; m < 24 * 60; m += 30) {
    out.push(`${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);
  }
  return out;
}

export function EncounterSheet({
  open,
  onClose,
  proName,
  options,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  proName: string;
  options: EncounterOptions;
  onSubmit: (draft: EncounterDraft) => Promise<string | null>;
}) {
  const [asap, setAsap] = useState(true);
  const [dayOffset, setDayOffset] = useState(0);
  const [time, setTime] = useState<string | null>(null);
  const [place, setPlace] = useState<"SU_LUGAR" | "DOMICILIO">(options.incall ? "SU_LUGAR" : "DOMICILIO");
  const [comuna, setComuna] = useState("");
  const [comment, setComment] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) setError(null);
  }, [open]);

  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => ({ offset: i, date: chileDate(i) })), [open]);
  const slots = useMemo(() => timeSlots(dayOffset), [dayOffset, open]);
  useEffect(() => {
    if (time && !slots.includes(time)) setTime(null);
  }, [slots, time]);

  if (!open) return null;

  const ready = (asap || Boolean(time)) && (place !== "DOMICILIO" || comuna.trim().length > 1);

  async function submit() {
    if (!ready || sending) return;
    setSending(true);
    setError(null);
    const err = await onSubmit({
      asap,
      date: asap ? null : days[dayOffset].date,
      time: asap ? null : time,
      place,
      comuna: comuna.trim(),
      comment: comment.trim(),
    });
    setSending(false);
    if (err) setError(err);
  }

  const chip = (active: boolean) =>
    `rounded-2xl border px-3.5 py-2 text-[13px] font-medium transition ${
      active
        ? "border-fuchsia-400/60 bg-gradient-to-br from-fuchsia-500/30 to-violet-500/25 text-white shadow-[0_4px_14px_rgba(217,70,239,0.25)]"
        : "border-white/10 bg-white/[0.04] text-white/70 hover:bg-white/[0.08]"
    }`;

  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center md:items-center" role="dialog" aria-modal="true" aria-label="Solicitar encuentro">
      <button type="button" aria-label="Cerrar" onClick={onClose} className="absolute inset-0 bg-black/70 backdrop-blur-sm" />
      <div className="relative flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-t-[28px] border border-white/10 bg-[#120d18] shadow-[0_-20px_60px_rgba(0,0,0,0.6)] md:rounded-[28px]">
        <div className="relative shrink-0 overflow-hidden px-5 pb-4 pt-3">
          <div className="pointer-events-none absolute -left-10 -top-16 h-40 w-40 rounded-full bg-fuchsia-600/25 blur-3xl" />
          <div className="pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full bg-violet-600/25 blur-3xl" />
          <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/20 md:hidden" />
          <div className="relative flex items-start justify-between gap-3">
            <div>
              <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-fuchsia-300/80">
                <CalendarHeart className="h-3.5 w-3.5" /> Solicitar encuentro
              </p>
              <h2 className="mt-1 text-lg font-semibold text-white">¿Cuándo quieres ver a {proName}?</h2>
              <p className="mt-0.5 text-[12px] text-white/45">Le llega a su WhatsApp y responde al instante.</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/5 text-white/60 transition hover:bg-white/10"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 pb-4">
          {/* Cuándo */}
          <section>
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-white/40">Cuándo</p>
            <button
              type="button"
              onClick={() => setAsap(true)}
              className={`mb-2 flex w-full items-center gap-3 rounded-2xl border p-3 text-left transition ${
                asap ? "border-fuchsia-400/60 bg-gradient-to-br from-fuchsia-500/25 to-violet-500/20" : "border-white/10 bg-white/[0.04] hover:bg-white/[0.07]"
              }`}
            >
              <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${asap ? "bg-fuchsia-500/30" : "bg-white/[0.06]"}`}>
                <Zap className="h-4 w-4 text-fuchsia-100" />
              </span>
              <span className="flex-1">
                <span className="block text-[14px] font-semibold text-white">Lo antes posible</span>
                <span className="block text-[11px] text-white/45">Responde en hasta {options.asapMinutes} min</span>
              </span>
              <Radio on={asap} />
            </button>
            <button
              type="button"
              onClick={() => setAsap(false)}
              className={`flex w-full items-center gap-3 rounded-2xl border p-3 text-left transition ${
                !asap ? "border-fuchsia-400/60 bg-gradient-to-br from-fuchsia-500/25 to-violet-500/20" : "border-white/10 bg-white/[0.04] hover:bg-white/[0.07]"
              }`}
            >
              <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${!asap ? "bg-fuchsia-500/30" : "bg-white/[0.06]"}`}>
                <Clock className="h-4 w-4 text-fuchsia-100" />
              </span>
              <span className="flex-1">
                <span className="block text-[14px] font-semibold text-white">Elegir día y hora</span>
                <span className="block text-[11px] text-white/45">{!asap && time ? whenText({ asap: false, date: days[dayOffset].date, time }) : "Hoy, mañana o esta semana"}</span>
              </span>
              <Radio on={!asap} />
            </button>

            {!asap && (
              <div className="mt-3 space-y-3">
                <div className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  {days.map((d) => (
                    <button key={d.date} type="button" onClick={() => setDayOffset(d.offset)} className={`shrink-0 capitalize ${chip(dayOffset === d.offset)}`}>
                      {dayLabel(d.date, d.offset)}
                    </button>
                  ))}
                </div>
                {slots.length ? (
                  <div className="grid max-h-44 grid-cols-4 gap-1.5 overflow-y-auto pr-1">
                    {slots.map((s) => (
                      <button key={s} type="button" onClick={() => setTime(s)} className={`!px-0 !py-2 text-center tabular-nums ${chip(time === s)}`}>
                        {s}
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="text-[12px] text-white/45">Ya no quedan horas hoy. Elige mañana.</p>
                )}
              </div>
            )}
          </section>

          {/* Dónde */}
          <section>
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-white/40">Dónde</p>
            <div className="grid grid-cols-2 gap-2">
              <PlaceCard
                active={place === "SU_LUGAR"}
                disabled={!options.incall}
                onClick={() => setPlace("SU_LUGAR")}
                icon={<MapPin className="h-4 w-4" />}
                title="En su lugar"
                hint={options.incall ? "Vas donde atiende" : "No atiende en su lugar"}
              />
              <PlaceCard
                active={place === "DOMICILIO"}
                disabled={!options.outcall}
                onClick={() => setPlace("DOMICILIO")}
                icon={<Car className="h-4 w-4" />}
                title="A domicilio"
                hint={options.outcall ? "Ella se desplaza" : "No hace domicilios"}
              />
            </div>
            {place === "DOMICILIO" && (
              <input
                value={comuna}
                onChange={(e) => setComuna(e.target.value.slice(0, 60))}
                placeholder="Tu comuna (ej. Providencia)"
                className="mt-2 w-full rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3 text-base text-white placeholder-white/30 outline-none transition focus:border-fuchsia-400/50 md:text-sm"
              />
            )}
          </section>

          {/* Comentario */}
          <section>
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-white/40">
              Comentario <span className="normal-case tracking-normal text-white/25">(opcional)</span>
            </p>
            <textarea
              value={comment}
              onChange={(e) => setComment(e.target.value.slice(0, 300))}
              rows={2}
              placeholder="Algo que deba saber…"
              className="w-full resize-none rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3 text-base text-white placeholder-white/30 outline-none transition focus:border-fuchsia-400/50 md:text-sm"
            />
          </section>
        </div>

        <div className="shrink-0 border-t border-white/[0.06] bg-[#120d18] px-5 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3">
          {error && <p className="mb-2 rounded-xl border border-rose-400/20 bg-rose-500/10 px-3 py-2 text-[12px] text-rose-100">{error}</p>}
          <button
            type="button"
            disabled={!ready || sending}
            onClick={submit}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-fuchsia-600 to-violet-600 py-3.5 text-[15px] font-semibold text-white shadow-[0_10px_30px_rgba(192,38,211,0.35)] transition hover:brightness-110 disabled:opacity-40 disabled:shadow-none"
          >
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            Enviar solicitud
          </button>
          <p className="mt-2 text-center text-[10px] text-white/35">Si acepta, verás su número aquí mismo para coordinar.</p>
        </div>
      </div>
    </div>
  );
}

function Radio({ on }: { on: boolean }) {
  return (
    <span className={`flex h-5 w-5 items-center justify-center rounded-full border-2 ${on ? "border-fuchsia-400" : "border-white/20"}`}>
      {on && <span className="h-2.5 w-2.5 rounded-full bg-fuchsia-400" />}
    </span>
  );
}

function PlaceCard({
  active,
  disabled,
  onClick,
  icon,
  title,
  hint,
}: {
  active: boolean;
  disabled: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  title: string;
  hint: string;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`rounded-2xl border p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-35 ${
        active ? "border-fuchsia-400/60 bg-gradient-to-br from-fuchsia-500/25 to-violet-500/20" : "border-white/10 bg-white/[0.04] hover:bg-white/[0.07]"
      }`}
    >
      <span className={`mb-2 flex h-8 w-8 items-center justify-center rounded-xl ${active ? "bg-fuchsia-500/30 text-white" : "bg-white/[0.06] text-white/70"}`}>{icon}</span>
      <span className="block text-[13px] font-semibold text-white">{title}</span>
      <span className="block text-[10px] text-white/45">{hint}</span>
    </button>
  );
}
