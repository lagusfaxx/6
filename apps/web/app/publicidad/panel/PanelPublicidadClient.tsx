"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, BarChart3, CheckCircle2, CreditCard, Loader2, Pencil, Plus, X } from "lucide-react";
import useMe from "../../../hooks/useMe";
import { apiFetch, friendlyErrorMessage } from "../../../lib/api";
import { PLAN_WHERE, clp, num, unitLabel } from "../../../lib/adPlans";
import { DailyChart, STATUS_STYLE, fmtDate, type Campaign, type Day } from "../../../components/publicidad/CampaignBits";

export default function PanelPublicidadClient() {
  const params = useSearchParams();
  const { me, loading: meLoading } = useMe();
  const [campaigns, setCampaigns] = useState<Campaign[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [days, setDays] = useState<Record<string, Day[]>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    apiFetch<{ campaigns: Campaign[] }>("/ads/campaigns/mine")
      .then((r) => setCampaigns(r.campaigns))
      .catch(() => setCampaigns([]));
  }, []);

  useEffect(() => {
    if (me?.user) load();
  }, [me?.user, load]);

  const toggleStats = async (id: string) => {
    setOpen((o) => (o === id ? null : id));
    if (days[id]) return;
    try {
      const r = await apiFetch<{ days: Day[] }>(`/ads/campaigns/${id}/stats`);
      setDays((d) => ({ ...d, [id]: r.days }));
    } catch {
      setDays((d) => ({ ...d, [id]: [] }));
    }
  };

  const pay = async (id: string) => {
    setBusy(id);
    setError(null);
    try {
      const r = await apiFetch<{ url: string }>(`/ads/campaigns/${id}/pay`, { method: "POST", body: "{}" });
      window.location.href = r.url;
    } catch (err: any) {
      setError(err?.body?.message || friendlyErrorMessage(err));
      setBusy(null);
    }
  };

  const cancel = async (id: string) => {
    if (!window.confirm("¿Cancelar esta campaña? No se puede deshacer.")) return;
    setBusy(id);
    try {
      await apiFetch(`/ads/campaigns/${id}/cancel`, { method: "POST", body: "{}" });
      load();
    } catch (err: any) {
      setError(err?.body?.message || friendlyErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  if (!meLoading && !me?.user) {
    return (
      <div className="mx-auto max-w-md px-4 py-12 text-center text-white">
        <h1 className="text-2xl font-bold">Mis campañas</h1>
        <p className="mt-2 text-sm text-white/55">Inicia sesión para ver tus campañas de publicidad.</p>
        <Link href="/login?next=/publicidad/panel" className="btn-primary mt-6 inline-flex px-6 py-3">
          Iniciar sesión
        </Link>
      </div>
    );
  }

  const live = (campaigns || []).filter((c) => c.status === "ACTIVE");
  const totals = (campaigns || []).reduce((t, c) => ({ v: t.v + c.impressions, k: t.k + c.clicks }), { v: 0, k: 0 });

  return (
    <div className="mx-auto max-w-4xl px-4 pb-24 pt-4 text-white">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold sm:text-3xl">Mis campañas</h1>
          <p className="text-sm text-white/50">Publicidad en UZEED</p>
        </div>
        <Link href="/publicidad/crear" className="btn-primary px-4 py-2.5 text-sm">
          <Plus className="mr-1.5 h-4 w-4" /> Nueva campaña
        </Link>
      </div>

      {params.get("enviada") === "1" && (
        <div className="mt-5 flex items-start gap-2 rounded-xl border border-emerald-400/30 bg-emerald-500/10 p-4 text-[14px] text-emerald-100">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
          Tu campaña quedó en revisión. Te avisaremos por correo y en la app cuando esté aprobada para que la pagues.
        </div>
      )}
      {error && (
        <div className="mt-4 flex items-start gap-2 rounded-xl border border-red-400/30 bg-red-500/10 p-3 text-[13px] text-red-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
        </div>
      )}

      {campaigns && campaigns.length > 0 && (
        <div className="mt-5 grid grid-cols-3 gap-3">
          <div className="editor-card p-4 text-center">
            <p className="text-2xl font-bold">{live.length}</p>
            <p className="text-[11px] text-white/45">al aire</p>
          </div>
          <div className="editor-card p-4 text-center">
            <p className="text-2xl font-bold">{num(totals.v)}</p>
            <p className="text-[11px] text-white/45">vistas en total</p>
          </div>
          <div className="editor-card p-4 text-center">
            <p className="text-2xl font-bold">{num(totals.k)}</p>
            <p className="text-[11px] text-white/45">clicks en total</p>
          </div>
        </div>
      )}

      {!campaigns ? (
        <div className="mt-10 flex justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-white/40" />
        </div>
      ) : campaigns.length === 0 ? (
        <div className="editor-card mt-6 p-8 text-center">
          <p className="text-white/70">Todavía no tienes campañas.</p>
          <Link href="/publicidad" className="mt-3 inline-block text-[14px] text-fuchsia-300">
            Ver planes y simular tu campaña
          </Link>
        </div>
      ) : (
        <ul className="mt-6 space-y-4">
          {campaigns.map((c) => (
            <li key={c.id} className="editor-card overflow-hidden p-0">
              <div className="flex gap-4 p-4">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={c.imageUrl} alt="" className="h-20 w-24 shrink-0 rounded-lg object-cover" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="truncate font-semibold">{c.businessName}</h2>
                    <span className={`rounded-full border px-2 py-0.5 text-[11px] ${STATUS_STYLE[c.status]}`}>{c.statusLabel}</span>
                  </div>
                  <p className="mt-0.5 text-[12px] text-white/50">
                    {PLAN_WHERE[c.planCode]}
                    {c.zones.length > 0 && ` (${c.zones.join(", ")})`} · {c.durationUnits}{" "}
                    {unitLabel(c.planCode === "LISTADOS" ? "semana" : "mes", c.durationUnits)} · {clp(c.priceClp)}
                  </p>
                  {(c.status === "ACTIVE" || c.status === "PAUSED" || c.status === "ENDED") && (
                    <p className="mt-0.5 text-[12px] text-white/50">
                      Del {fmtDate(c.startsAt)} al {fmtDate(c.endsAt)} · {num(c.impressions)} vistas · {num(c.clicks)} clicks ·{" "}
                      {c.ctr.toLocaleString("es-CL")}% de clicks
                    </p>
                  )}
                  {c.status === "REJECTED" && c.rejectReason && (
                    <p className="mt-2 rounded-lg bg-red-500/10 px-3 py-2 text-[12px] text-red-200">Motivo: {c.rejectReason}</p>
                  )}
                  {c.status === "PENDING_REVIEW" && (
                    <p className="mt-1 text-[12px] text-white/45">El equipo la está revisando. Te avisaremos al aprobarla.</p>
                  )}
                  {c.status === "AWAITING_PAYMENT" && (
                    <p className="mt-1 text-[12px] text-sky-200/80">Aprobada. Al pagar sale al aire de inmediato por {c.durationDays} días.</p>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap gap-2 border-t border-white/[0.06] bg-white/[0.02] px-4 py-3">
                {c.status === "AWAITING_PAYMENT" && (
                  <button onClick={() => pay(c.id)} disabled={busy === c.id} className="btn-primary px-4 py-2 text-[13px]">
                    {busy === c.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <CreditCard className="mr-1.5 h-4 w-4" />}
                    Pagar {clp(c.priceClp)}
                  </button>
                )}
                {(c.status === "PENDING_REVIEW" || c.status === "REJECTED") && (
                  <Link href={`/publicidad/crear?edit=${c.id}`} className="btn-secondary px-4 py-2 text-[13px]">
                    <Pencil className="mr-1.5 h-4 w-4" /> {c.status === "REJECTED" ? "Corregir y reenviar" : "Editar"}
                  </Link>
                )}
                {(c.status === "ACTIVE" || c.status === "PAUSED" || c.status === "ENDED") && (
                  <button onClick={() => toggleStats(c.id)} className="btn-secondary px-4 py-2 text-[13px]">
                    <BarChart3 className="mr-1.5 h-4 w-4" /> {open === c.id ? "Ocultar estadísticas" : "Ver estadísticas"}
                  </button>
                )}
                {(c.status === "PENDING_REVIEW" || c.status === "AWAITING_PAYMENT" || c.status === "REJECTED") && (
                  <button onClick={() => cancel(c.id)} disabled={busy === c.id} className="ml-auto inline-flex items-center gap-1 px-2 text-[12px] text-white/40 hover:text-white/70">
                    <X className="h-3.5 w-3.5" /> Cancelar
                  </button>
                )}
              </div>
              {open === c.id && (
                <div className="border-t border-white/[0.06] p-4">
                  {days[c.id] ? <DailyChart days={days[c.id]} /> : <Loader2 className="h-5 w-5 animate-spin text-white/40" />}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-8 text-center text-[12px] text-white/35">
        Una vista cuenta cuando el banner estuvo al menos un segundo en pantalla. No contamos bots ni recargas seguidas de la misma persona.
      </p>
    </div>
  );
}
