"use client";

import { useEffect, useState } from "react";
import { MapPinned, Smartphone, Users } from "lucide-react";
import { apiFetch } from "../../lib/api";

/**
 * Personas en el sitio ahora mismo (página vista en los últimos 5 minutos,
 * sin bots ni el equipo). Se actualiza cada 15 s mientras la pestaña está
 * visible.
 */

type Live = {
  now: number;
  mobile: number;
  logged: number;
  sections: { label: string; count: number }[];
  at: string;
};

const POLL_MS = 15_000;

export default function LiveVisitors({ compact = false, showMapLink = false }: { compact?: boolean; showMapLink?: boolean }) {
  const [live, setLive] = useState<Live | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const tick = async () => {
      if (document.visibilityState === "visible") {
        try {
          const r = await apiFetch<Live>("/admin/insights/live");
          if (alive) {
            setLive(r);
            setFailed(false);
          }
        } catch {
          if (alive) setFailed(true);
        }
      }
      if (alive) timer = setTimeout(tick, POLL_MS);
    };
    tick();
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        if (timer) clearTimeout(timer);
        tick();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const max = Math.max(1, ...(live?.sections.map((s) => s.count) ?? [1]));
  const mobilePct = live && live.now ? Math.round((live.mobile / live.now) * 100) : 0;

  return (
    <section className="relative overflow-hidden rounded-2xl border border-emerald-500/20 bg-gradient-to-br from-emerald-500/[0.09] via-emerald-500/[0.03] to-transparent p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-emerald-300/80">
            <span className="relative flex h-2.5 w-2.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-400" />
            </span>
            En vivo
          </p>
          <p className="mt-1.5 flex items-baseline gap-2">
            <span className="text-4xl font-extrabold tabular-nums tracking-tight sm:text-5xl">{live ? live.now : "—"}</span>
            <span className="text-sm text-white/55">{live?.now === 1 ? "persona en UZEED" : "personas en UZEED"}</span>
          </p>
          {live && live.now > 0 && (
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-white/45">
              <span className="inline-flex items-center gap-1">
                <Smartphone className="h-3 w-3" /> {mobilePct}% en teléfono
              </span>
              <span className="inline-flex items-center gap-1">
                <Users className="h-3 w-3" /> {live.logged} con sesión
              </span>
            </p>
          )}
          {failed && !live && <p className="mt-1 text-[11px] text-red-300/80">No se pudo cargar.</p>}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <span className="rounded-full border border-white/10 bg-black/20 px-2 py-0.5 text-[10px] text-white/40">últimos 5 min</span>
          {showMapLink && (
            <a href="/admin/mapa-vivo" className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-300 hover:text-emerald-200">
              <MapPinned className="h-3.5 w-3.5" /> Ver en el mapa
            </a>
          )}
        </div>
      </div>

      {!compact && live && live.sections.length > 0 && (
        <ul className="mt-4 space-y-1.5">
          {live.sections.slice(0, 6).map((s) => (
            <li key={s.label} className="flex items-center gap-2 text-xs">
              <span className="w-36 shrink-0 truncate text-white/65">{s.label}</span>
              <span className="h-2 flex-1 overflow-hidden rounded-full bg-white/[0.06]">
                <span
                  className="block h-full rounded-full bg-emerald-400/70 transition-all duration-700"
                  style={{ width: `${(s.count / max) * 100}%` }}
                />
              </span>
              <span className="w-6 shrink-0 text-right font-semibold tabular-nums text-white/80">{s.count}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
