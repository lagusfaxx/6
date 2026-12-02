"use client";

import { PLAN_WHERE, num } from "../../lib/adPlans";

export type Campaign = {
  id: string;
  businessName: string;
  planCode: keyof typeof PLAN_WHERE;
  zones: string[];
  imageUrl: string;
  linkUrl: string;
  durationUnits: number;
  durationDays: number;
  priceClp: number;
  status: "PENDING_REVIEW" | "AWAITING_PAYMENT" | "ACTIVE" | "PAUSED" | "REJECTED" | "CANCELLED" | "ENDED";
  statusLabel: string;
  rejectReason: string | null;
  startsAt: string | null;
  endsAt: string | null;
  impressions: number;
  clicks: number;
  ctr: number;
  createdAt: string;
};

export type Day = { day: string; impressions: number; clicks: number };

export const STATUS_STYLE: Record<Campaign["status"], string> = {
  PENDING_REVIEW: "border-amber-400/30 bg-amber-500/10 text-amber-200",
  AWAITING_PAYMENT: "border-sky-400/30 bg-sky-500/10 text-sky-200",
  ACTIVE: "border-emerald-400/30 bg-emerald-500/10 text-emerald-200",
  PAUSED: "border-white/15 bg-white/5 text-white/60",
  REJECTED: "border-red-400/30 bg-red-500/10 text-red-200",
  CANCELLED: "border-white/10 bg-white/[0.03] text-white/40",
  ENDED: "border-white/10 bg-white/[0.03] text-white/50",
};

export const fmtDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("es-CL", { day: "numeric", month: "short", year: "numeric" }) : "—";

/** Gráfico de barras simple: vistas por día, con los clicks encima. */
export function DailyChart({ days }: { days: Day[] }) {
  if (!days.length) return <p className="text-[12px] text-white/40">Todavía no hay vistas registradas.</p>;
  const max = Math.max(1, ...days.map((d) => d.impressions));
  return (
    <div>
      <div className="flex h-28 items-end gap-1" role="img" aria-label="Vistas por día">
        {days.slice(-30).map((d) => (
          <div key={d.day} className="group relative flex h-full flex-1 flex-col items-center justify-end">
            <div className="w-full rounded-t bg-fuchsia-500/60" style={{ height: `${(d.impressions / max) * 100}%`, minHeight: d.impressions ? 2 : 0 }} />
            <span className="pointer-events-none absolute bottom-full mb-1 hidden whitespace-nowrap rounded bg-black/90 px-2 py-1 text-[10px] group-hover:block">
              {new Date(d.day + "T12:00:00").toLocaleDateString("es-CL", { day: "numeric", month: "short" })}: {num(d.impressions)} vistas · {num(d.clicks)} clicks
            </span>
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-white/35">
        <span>{new Date(days.slice(-30)[0].day + "T12:00:00").toLocaleDateString("es-CL", { day: "numeric", month: "short" })}</span>
        <span>{new Date(days[days.length - 1].day + "T12:00:00").toLocaleDateString("es-CL", { day: "numeric", month: "short" })}</span>
      </div>
    </div>
  );
}

