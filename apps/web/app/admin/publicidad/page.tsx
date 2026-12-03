"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { BarChart3, Check, CircleDollarSign, ExternalLink, Loader2, Megaphone, Pause, Play, Save, X } from "lucide-react";
import { apiFetch, friendlyErrorMessage } from "../../../lib/api";
import { PLAN_WHERE, clp, num, unitLabel } from "../../../lib/adPlans";
import { DailyChart, STATUS_STYLE, fmtDate, type Campaign, type Day } from "../../../components/publicidad/CampaignBits";

/*
 * Publicidad directa: cola de revisión de banners, campañas al aire y precios.
 * Nada sale al aire sin pasar por aquí: aprobar deja la campaña esperando el
 * pago del anunciante; "Marcar pagada" es para pagos por transferencia.
 */

type AdminCampaign = Campaign & { advertiser?: { id: string; username: string; displayName: string | null; email: string }; contactPhone?: string | null; altText?: string | null };
type ListResponse = { campaigns: AdminCampaign[]; counts: Record<string, number>; live: number; revenueClp: number };
type Plans = { plans: { code: string; name: string; priceClp: number; unit: "semana" | "mes"; needsZone: boolean }[]; tiers: { high: number; mid: number; low: number; highFrom: number; midFrom: number } };

const TABS: { key: string; label: string }[] = [
  { key: "PENDING_REVIEW", label: "Por revisar" },
  { key: "AWAITING_PAYMENT", label: "Esperando pago" },
  { key: "live", label: "Al aire" },
  { key: "ended", label: "Terminadas" },
  { key: "REJECTED", label: "Rechazadas" },
  { key: "", label: "Todas" },
];

/** Lo que el equipo revisa antes de aprobar. */
const CHECKLIST = [
  "Sin desnudos ni contenido sexual explícito.",
  "Nada que muestre o sugiera menores.",
  "Muestra la marca y se lee en el teléfono.",
  "El enlace abre y corresponde a lo anunciado (sin estafas ni descargas raras).",
  "No imita botones ni avisos de UZEED.",
];

const QUICK_REASONS = [
  "El banner muestra contenido explícito.",
  "El texto no se lee en el teléfono: usa menos palabras y letra más grande.",
  "El enlace no abre o no corresponde al negocio anunciado.",
  "El banner imita botones o avisos de UZEED.",
];

export default function AdminPublicidadPage() {
  const [tab, setTab] = useState("PENDING_REVIEW");
  const [data, setData] = useState<ListResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [statsOpen, setStatsOpen] = useState<string | null>(null);
  const [days, setDays] = useState<Record<string, Day[]>>({});
  const [plans, setPlans] = useState<Plans | null>(null);
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [tiers, setTiers] = useState<Record<string, string>>({});
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const load = useCallback(() => {
    setData(null);
    apiFetch<ListResponse>(`/admin/ads/campaigns${tab ? `?status=${tab}` : ""}`)
      .then(setData)
      .catch((err) => setError(friendlyErrorMessage(err)));
  }, [tab]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    apiFetch<Plans>("/admin/ads/plans")
      .then((p) => {
        setPlans(p);
        setPrices(Object.fromEntries(p.plans.filter((x) => !x.needsZone).map((x) => [x.code, String(x.priceClp)])));
        setTiers(Object.fromEntries(Object.entries(p.tiers).map(([k, v]) => [k, String(v)])));
      })
      .catch(() => {});
  }, []);

  const act = async (id: string, path: string, body: object = {}) => {
    setBusy(id);
    setError(null);
    try {
      await apiFetch(`/admin/ads/campaigns/${id}/${path}`, { method: "POST", body: JSON.stringify(body) });
      setRejecting(null);
      setReason("");
      load();
    } catch (err: any) {
      setError(err?.body?.message || friendlyErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const openStats = async (id: string) => {
    setStatsOpen((o) => (o === id ? null : id));
    if (days[id]) return;
    const r = await apiFetch<{ days: Day[] }>(`/ads/campaigns/${id}/stats`).catch(() => ({ days: [] }));
    setDays((d) => ({ ...d, [id]: r.days }));
  };

  const savePrices = async () => {
    setSavedMsg(null);
    try {
      const body = {
        prices: Object.fromEntries(Object.entries(prices).map(([k, v]) => [k, Number(v)])),
        tiers: Object.fromEntries(Object.entries(tiers).map(([k, v]) => [k, Number(v)])),
      };
      const p = await apiFetch<Plans>("/admin/ads/plans", { method: "PUT", body: JSON.stringify(body) });
      setPlans(p);
      setSavedMsg("Precios guardados. La página /publicidad se actualiza en menos de una hora.");
    } catch (err: any) {
      setSavedMsg(err?.body?.message || friendlyErrorMessage(err));
    }
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 text-white">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-fuchsia-500/15">
            <Megaphone className="h-5 w-5 text-fuchsia-300" />
          </div>
          <div>
            <h1 className="text-xl font-bold">Publicidad directa</h1>
            <p className="text-[12px] text-white/45">Banners de comercios. Tienen prioridad sobre ExoClick en su espacio.</p>
          </div>
        </div>
        <Link href="/publicidad" target="_blank" className="text-[13px] text-fuchsia-300 hover:text-fuchsia-200">
          Ver página de venta <ExternalLink className="inline h-3.5 w-3.5" />
        </Link>
      </div>

      {data && (
        <div className="mb-5 grid grid-cols-3 gap-3">
          <div className="editor-card p-4 text-center">
            <p className="text-2xl font-bold">{data.counts.PENDING_REVIEW || 0}</p>
            <p className="text-[11px] text-white/45">por revisar</p>
          </div>
          <div className="editor-card p-4 text-center">
            <p className="text-2xl font-bold">{data.live}</p>
            <p className="text-[11px] text-white/45">al aire</p>
          </div>
          <div className="editor-card p-4 text-center">
            <p className="text-2xl font-bold">{clp(data.revenueClp)}</p>
            <p className="text-[11px] text-white/45">cobrado en total</p>
          </div>
        </div>
      )}

      <div className="mb-4 flex gap-1.5 overflow-x-auto pb-1">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`shrink-0 rounded-full border px-3 py-1.5 text-[13px] ${
              tab === t.key ? "border-fuchsia-400/60 bg-fuchsia-500/15 text-white" : "border-white/10 text-white/60 hover:text-white"
            }`}
          >
            {t.label}
            {t.key === "PENDING_REVIEW" && data?.counts.PENDING_REVIEW ? ` (${data.counts.PENDING_REVIEW})` : ""}
          </button>
        ))}
      </div>

      {error && <p className="mb-4 rounded-lg bg-red-500/10 px-3 py-2 text-[13px] text-red-200">{error}</p>}

      {!data ? (
        <div className="flex justify-center py-10">
          <Loader2 className="h-6 w-6 animate-spin text-white/40" />
        </div>
      ) : data.campaigns.length === 0 ? (
        <p className="editor-card p-8 text-center text-white/50">No hay campañas en esta lista.</p>
      ) : (
        <ul className="space-y-4">
          {data.campaigns.map((c) => (
            <li key={c.id} className="editor-card p-0">
              <div className="grid gap-4 p-4 sm:grid-cols-[260px_1fr]">
                {/* El banner tal como se verá */}
                <div className="rounded-2xl border border-white/[0.08] bg-[#0c0a14] p-1.5">
                  <div className="px-1.5 pb-1.5 text-[9px] font-semibold uppercase tracking-[0.18em] text-white/35">Publicidad</div>
                  <a href={c.imageUrl} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-xl" style={{ aspectRatio: "6 / 5" }}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={c.imageUrl} alt={c.altText || c.businessName} className="h-full w-full object-cover" />
                  </a>
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-semibold">{c.businessName}</h2>
                    <span className={`rounded-full border px-2 py-0.5 text-[11px] ${STATUS_STYLE[c.status]}`}>{c.statusLabel}</span>
                  </div>
                  <dl className="mt-2 grid gap-x-4 gap-y-1 text-[12px] text-white/60 sm:grid-cols-2">
                    <div>
                      <dt className="inline text-white/35">Plan: </dt>
                      <dd className="inline">
                        {PLAN_WHERE[c.planCode]}
                        {c.zones.length ? ` (${c.zones.join(", ")})` : ""}
                      </dd>
                    </div>
                    <div>
                      <dt className="inline text-white/35">Duración y precio: </dt>
                      <dd className="inline">
                        {c.durationUnits} {unitLabel(c.planCode === "LISTADOS" ? "semana" : "mes", c.durationUnits)} · {clp(c.priceClp)}
                      </dd>
                    </div>
                    <div className="truncate sm:col-span-2">
                      <dt className="inline text-white/35">Enlace: </dt>
                      <dd className="inline">
                        <a href={c.linkUrl} target="_blank" rel="noreferrer nofollow" className="text-fuchsia-300 hover:underline">
                          {c.linkUrl}
                        </a>
                      </dd>
                    </div>
                    {c.advertiser && (
                      <div className="truncate sm:col-span-2">
                        <dt className="inline text-white/35">Cuenta: </dt>
                        <dd className="inline">
                          {c.advertiser.displayName || c.advertiser.username} · {c.advertiser.email}
                          {c.contactPhone ? ` · ${c.contactPhone}` : ""}
                        </dd>
                      </div>
                    )}
                    <div>
                      <dt className="inline text-white/35">Enviada: </dt>
                      <dd className="inline">{fmtDate(c.createdAt)}</dd>
                    </div>
                    {c.endsAt && (
                      <div>
                        <dt className="inline text-white/35">Al aire: </dt>
                        <dd className="inline">
                          {fmtDate(c.startsAt)} → {fmtDate(c.endsAt)}
                        </dd>
                      </div>
                    )}
                    {(c.impressions > 0 || c.clicks > 0) && (
                      <div className="sm:col-span-2">
                        <dt className="inline text-white/35">Resultados: </dt>
                        <dd className="inline">
                          {num(c.impressions)} vistas · {num(c.clicks)} clicks · {c.ctr.toLocaleString("es-CL")}%
                        </dd>
                      </div>
                    )}
                    {c.rejectReason && (
                      <div className="text-red-200/80 sm:col-span-2">
                        <dt className="inline text-white/35">Motivo del rechazo: </dt>
                        <dd className="inline">{c.rejectReason}</dd>
                      </div>
                    )}
                  </dl>
                  {c.status === "PENDING_REVIEW" && (
                    <ul className="mt-3 space-y-0.5 rounded-lg bg-white/[0.03] p-3 text-[12px] text-white/55">
                      <li className="font-medium text-white/70">Revisa antes de aprobar:</li>
                      {CHECKLIST.map((x) => (
                        <li key={x}>☐ {x}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 border-t border-white/[0.06] bg-white/[0.02] px-4 py-3">
                {c.status === "PENDING_REVIEW" && (
                  <>
                    <button onClick={() => act(c.id, "review", { action: "approve" })} disabled={busy === c.id} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-[13px] font-semibold hover:bg-emerald-500 disabled:opacity-50">
                      <Check className="h-4 w-4" /> Aprobar
                    </button>
                    <button onClick={() => setRejecting(rejecting === c.id ? null : c.id)} className="inline-flex items-center gap-1.5 rounded-lg border border-red-400/40 px-3 py-2 text-[13px] text-red-200 hover:bg-red-500/10">
                      <X className="h-4 w-4" /> Rechazar
                    </button>
                  </>
                )}
                {c.status === "AWAITING_PAYMENT" && (
                  <button
                    onClick={() => window.confirm(`¿Confirmas que ${c.businessName} pagó ${clp(c.priceClp)}? La campaña sale al aire ahora.`) && act(c.id, "mark-paid")}
                    disabled={busy === c.id}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 px-3 py-2 text-[13px] hover:bg-white/5"
                  >
                    <CircleDollarSign className="h-4 w-4" /> Marcar pagada (transferencia)
                  </button>
                )}
                {c.status === "ACTIVE" && (
                  <button onClick={() => act(c.id, "pause")} disabled={busy === c.id} className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 px-3 py-2 text-[13px] hover:bg-white/5">
                    <Pause className="h-4 w-4" /> Pausar
                  </button>
                )}
                {c.status === "PAUSED" && (
                  <button onClick={() => act(c.id, "resume")} disabled={busy === c.id} className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 px-3 py-2 text-[13px] hover:bg-white/5">
                    <Play className="h-4 w-4" /> Reanudar
                  </button>
                )}
                {(c.status === "ACTIVE" || c.status === "PAUSED" || c.status === "ENDED") && (
                  <button onClick={() => openStats(c.id)} className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 px-3 py-2 text-[13px] hover:bg-white/5">
                    <BarChart3 className="h-4 w-4" /> Estadísticas
                  </button>
                )}
                {busy === c.id && <Loader2 className="h-4 w-4 animate-spin text-white/50" />}
              </div>

              {rejecting === c.id && (
                <div className="border-t border-white/[0.06] p-4">
                  <p className="text-[12px] text-white/50">Motivo (le llega al anunciante para que corrija):</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {QUICK_REASONS.map((r) => (
                      <button key={r} onClick={() => setReason(r)} className="rounded-full border border-white/10 px-2.5 py-1 text-[11px] text-white/60 hover:border-white/30">
                        {r}
                      </button>
                    ))}
                  </div>
                  <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={500} className="input mt-2 w-full" placeholder="Escribe el motivo…" />
                  <button
                    onClick={() => act(c.id, "review", { action: "reject", reason })}
                    disabled={reason.trim().length < 3 || busy === c.id}
                    className="mt-2 rounded-lg bg-red-600 px-4 py-2 text-[13px] font-semibold hover:bg-red-500 disabled:opacity-40"
                  >
                    Rechazar y avisar
                  </button>
                </div>
              )}
              {statsOpen === c.id && (
                <div className="border-t border-white/[0.06] p-4">
                  {days[c.id] ? <DailyChart days={days[c.id]} /> : <Loader2 className="h-5 w-5 animate-spin text-white/40" />}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {/* Precios */}
      {plans && (
        <section className="editor-card mt-10 p-5">
          <h2 className="font-semibold">Precios</h2>
          <p className="mt-1 text-[12px] text-white/45">Aplican a campañas nuevas; las ya enviadas mantienen su precio.</p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {plans.plans
              .filter((p) => !p.needsZone)
              .map((p) => (
                <label key={p.code} className="text-[13px] text-white/70">
                  {p.name} (por {p.unit})
                  <input
                    value={prices[p.code] ?? ""}
                    onChange={(e) => setPrices((x) => ({ ...x, [p.code]: e.target.value.replace(/\D/g, "") }))}
                    className="input mt-1 w-full"
                    inputMode="numeric"
                  />
                </label>
              ))}
          </div>
          <p className="mt-5 text-[13px] font-medium text-white/80">Exclusivo por comuna (por mes, según visitas al mes de la comuna)</p>
          <div className="mt-2 grid gap-3 sm:grid-cols-3">
            <label className="text-[12px] text-white/60">
              Alta (desde{" "}
              <input value={tiers.highFrom ?? ""} onChange={(e) => setTiers((t) => ({ ...t, highFrom: e.target.value.replace(/\D/g, "") }))} className="input inline w-20 px-2 py-1" inputMode="numeric" /> visitas)
              <input value={tiers.high ?? ""} onChange={(e) => setTiers((t) => ({ ...t, high: e.target.value.replace(/\D/g, "") }))} className="input mt-1 w-full" inputMode="numeric" />
            </label>
            <label className="text-[12px] text-white/60">
              Media (desde{" "}
              <input value={tiers.midFrom ?? ""} onChange={(e) => setTiers((t) => ({ ...t, midFrom: e.target.value.replace(/\D/g, "") }))} className="input inline w-20 px-2 py-1" inputMode="numeric" /> visitas)
              <input value={tiers.mid ?? ""} onChange={(e) => setTiers((t) => ({ ...t, mid: e.target.value.replace(/\D/g, "") }))} className="input mt-1 w-full" inputMode="numeric" />
            </label>
            <label className="text-[12px] text-white/60">
              Baja (el resto)
              <input value={tiers.low ?? ""} onChange={(e) => setTiers((t) => ({ ...t, low: e.target.value.replace(/\D/g, "") }))} className="input mt-1 w-full" inputMode="numeric" />
            </label>
          </div>
          <button onClick={savePrices} className="btn-primary mt-5 px-5 py-2.5 text-[14px]">
            <Save className="mr-1.5 h-4 w-4" /> Guardar precios
          </button>
          {savedMsg && <p className="mt-2 text-[12px] text-white/60">{savedMsg}</p>}
        </section>
      )}
    </div>
  );
}
