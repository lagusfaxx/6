"use client";

import { useEffect, useRef, useState } from "react";
import { Ban, Flag, Loader2, MoreVertical, ShieldCheck, X } from "lucide-react";

export type ChatState = {
  iBlocked: boolean;
  theyBlocked: boolean;
  canSendImages: boolean;
};

/** Menú ⋮ de la cabecera del chat: bloquear, desbloquear y reportar. */
export function ChatMenu({
  iBlocked,
  onBlock,
  onUnblock,
  onReport,
}: {
  iBlocked: boolean;
  onBlock: () => void;
  onUnblock: () => void;
  onReport: () => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);

  const item = "flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-[13px] transition hover:bg-white/[0.06]";
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label="Opciones del chat"
        onClick={() => setOpen((v) => !v)}
        className="flex h-9 w-9 items-center justify-center rounded-full text-white/60 transition hover:bg-white/10 hover:text-white"
      >
        <MoreVertical className="h-4 w-4" />
      </button>
      {open && (
        <div className="absolute right-0 top-11 z-30 w-52 overflow-hidden rounded-2xl border border-white/10 bg-[#17111f]/95 py-1 shadow-[0_16px_40px_rgba(0,0,0,0.5)] backdrop-blur-xl">
          {iBlocked ? (
            <button type="button" className={`${item} text-white/85`} onClick={() => { setOpen(false); onUnblock(); }}>
              <ShieldCheck className="h-4 w-4 text-emerald-300" /> Desbloquear
            </button>
          ) : (
            <button type="button" className={`${item} text-white/85`} onClick={() => { setOpen(false); onBlock(); }}>
              <Ban className="h-4 w-4 text-white/60" /> Bloquear
            </button>
          )}
          <button type="button" className={`${item} text-rose-200`} onClick={() => { setOpen(false); onReport(); }}>
            <Flag className="h-4 w-4 text-rose-300" /> Reportar y bloquear
          </button>
        </div>
      )}
    </div>
  );
}

const REASONS = [
  { key: "FOTOS_NO_PEDIDAS", label: "Me envió fotos que no pedí" },
  { key: "ACOSO", label: "Acoso o mensajes ofensivos" },
  { key: "ESTAFA", label: "Intento de estafa o pide dinero" },
  { key: "PERFIL_FALSO", label: "Perfil falso" },
  { key: "SPAM", label: "Spam o publicidad" },
  { key: "OTRO", label: "Otro motivo" },
];

/** Hoja para reportar (también bloquea). */
export function ReportSheet({
  open,
  name,
  onClose,
  onSubmit,
}: {
  open: boolean;
  name: string;
  onClose: () => void;
  onSubmit: (reason: string) => Promise<void>;
}) {
  const [reason, setReason] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center md:items-center" role="dialog" aria-modal="true" aria-label="Reportar">
      <button type="button" aria-label="Cerrar" onClick={onClose} className="absolute inset-0 bg-black/70 backdrop-blur-sm" />
      <div className="relative w-full max-w-md rounded-t-[28px] border border-white/10 bg-[#120d18] px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-3 md:rounded-[28px]">
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/20 md:hidden" />
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-white">
              <Flag className="h-4 w-4 text-rose-300" /> Reportar a {name}
            </h2>
            <p className="mt-1 text-[12px] text-white/50">Lo bloqueamos al instante y el equipo de UZEED revisa el caso. No le avisamos.</p>
          </div>
          <button type="button" onClick={onClose} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/5 text-white/60 hover:bg-white/10">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="space-y-1.5">
          {REASONS.map((r) => (
            <button
              key={r.key}
              type="button"
              onClick={() => setReason(r.key)}
              className={`flex w-full items-center justify-between rounded-2xl border px-4 py-3 text-left text-[13px] transition ${
                reason === r.key ? "border-rose-400/50 bg-rose-500/10 text-white" : "border-white/10 bg-white/[0.03] text-white/75 hover:bg-white/[0.06]"
              }`}
            >
              {r.label}
              <span className={`flex h-4 w-4 items-center justify-center rounded-full border-2 ${reason === r.key ? "border-rose-300" : "border-white/20"}`}>
                {reason === r.key && <span className="h-2 w-2 rounded-full bg-rose-300" />}
              </span>
            </button>
          ))}
        </div>
        <button
          type="button"
          disabled={!reason || busy}
          onClick={async () => {
            if (!reason) return;
            setBusy(true);
            await onSubmit(reason);
            setBusy(false);
          }}
          className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-rose-600 to-fuchsia-600 py-3.5 text-[15px] font-semibold text-white transition hover:brightness-110 disabled:opacity-40"
        >
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
          Reportar y bloquear
        </button>
      </div>
    </div>
  );
}
