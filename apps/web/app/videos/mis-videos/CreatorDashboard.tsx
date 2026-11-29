"use client";

import Link from "next/link";
import TubeNav from "../../../components/tube/TubeNav";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Eye, ThumbsUp, Film, Wallet, Users, Upload, Trash2, EyeOff, Globe, Loader2, TrendingUp, TrendingDown } from "lucide-react";
import { apiFetch, resolveMediaUrl } from "../../../lib/api";
import { formatDuration, formatViews, videoHref, type TubeItem } from "../../../lib/tube";

type MyVideo = TubeItem & { status: string; likeCount: number; dislikeCount: number; category: string | null; sizeBytes: number };

type Stats = {
  periodDays: number;
  totals: { publishedVideos: number; totalViews: number; likes: number; dislikes: number; rating: number | null };
  period: { views: number; previousViews: number; uniqueViewers: number };
  dailyViews: Array<{ date: string; views: number }>;
  topVideos: Array<{ id: string; title: string; thumbnailUrl: string | null; viewCount: number; rating: number | null; status: string }>;
  earnings: {
    configured: boolean;
    currency: string;
    totalClp: number;
    periodClp: number;
    recent: Array<{ id: string; amountClp: number; source: string; note: string | null; createdAt: string; video: { id: string; title: string } | null }>;
  };
};

const STATUS_LABEL: Record<string, { label: string; cls: string }> = {
  PUBLISHED: { label: "Publicado", cls: "bg-emerald-500/15 text-emerald-300" },
  PROCESSING: { label: "Procesando", cls: "bg-amber-500/15 text-amber-300" },
  HIDDEN: { label: "Oculto", cls: "bg-white/10 text-white/60" },
  REJECTED: { label: "Rechazado", cls: "bg-rose-500/15 text-rose-300" },
};

const clp = (n: number) => new Intl.NumberFormat("es-CL", { style: "currency", currency: "CLP", maximumFractionDigits: 0 }).format(n);

export default function CreatorDashboard() {
  const [days, setDays] = useState(30);
  const [stats, setStats] = useState<Stats | null>(null);
  const [videos, setVideos] = useState<MyVideo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [s, v] = await Promise.all([
        apiFetch<Stats>(`/tube/me/stats?days=${days}`),
        apiFetch<{ videos: MyVideo[] }>("/tube/me/videos"),
      ]);
      setStats(s);
      setVideos(v.videos);
    } catch (err: any) {
      setError(err?.status === 401 ? "Inicia sesión para ver tus videos." : "No pudimos cargar tus estadísticas.");
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => { void load(); }, [load]);

  // Mientras haya videos procesándose, se refresca solo.
  useEffect(() => {
    if (!videos.some((v) => v.status === "PROCESSING")) return;
    const t = window.setTimeout(() => void load(), 15000);
    return () => window.clearTimeout(t);
  }, [videos, load]);

  async function toggleVisibility(v: MyVideo) {
    setBusyId(v.id);
    try {
      await apiFetch(`/tube/me/videos/${v.id}`, { method: "PATCH", body: JSON.stringify({ status: v.status === "PUBLISHED" ? "HIDDEN" : "PUBLISHED" }) });
      await load();
    } finally {
      setBusyId(null);
    }
  }

  async function remove(v: MyVideo) {
    if (!window.confirm(`¿Eliminar "${v.title}"? No se puede deshacer.`)) return;
    setBusyId(v.id);
    try {
      await apiFetch(`/tube/me/videos/${v.id}`, { method: "DELETE" });
      await load();
    } finally {
      setBusyId(null);
    }
  }

  const delta = useMemo(() => {
    if (!stats) return null;
    const { views, previousViews } = stats.period;
    if (!previousViews) return null;
    return Math.round(((views - previousViews) / previousViews) * 100);
  }, [stats]);

  return (
    <div className="min-h-screen bg-[#050508] px-3 pb-16 text-white sm:px-6">
      <TubeNav />
      <div className="mx-auto max-w-6xl">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <Link href="/videos" className="text-xs text-white/45 hover:text-white">← UZEED Videos</Link>
            <h1 className="mt-1 text-xl font-black sm:text-2xl">Mis videos</h1>
          </div>
          <div className="flex items-center gap-2">
            <select value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Periodo" className="h-10 rounded-xl border border-white/10 bg-white/[0.04] px-3 text-sm">
              <option value={7}>Últimos 7 días</option>
              <option value={30}>Últimos 30 días</option>
              <option value={90}>Últimos 90 días</option>
              <option value={365}>Último año</option>
            </select>
            <Link href="/videos/subir" className="inline-flex h-10 items-center gap-2 rounded-xl bg-gradient-to-r from-fuchsia-600 to-violet-600 px-4 text-sm font-semibold">
              <Upload className="h-4 w-4" /> Subir video
            </Link>
          </div>
        </div>

        {loading ? (
          <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-white/50" /></div>
        ) : error ? (
          <p className="rounded-2xl border border-white/[0.07] p-8 text-center text-white/60">
            {error} {error.includes("sesión") && <Link href="/login?next=/videos/mis-videos" className="text-fuchsia-300 underline">Iniciar sesión</Link>}
          </p>
        ) : stats ? (
          <>
            <section className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-5 [&>*:last-child]:col-span-2 lg:[&>*:last-child]:col-span-1">
              <Kpi icon={<Eye className="h-4 w-4" />} label={`Vistas (${stats.periodDays} d)`} value={stats.period.views.toLocaleString("es-CL")}
                hint={delta == null ? undefined : (
                  <span className={`inline-flex items-center gap-1 ${delta >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                    {delta >= 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />} {delta > 0 ? "+" : ""}{delta}% vs periodo anterior
                  </span>
                )} />
              <Kpi icon={<Users className="h-4 w-4" />} label="Únicos" value={stats.period.uniqueViewers.toLocaleString("es-CL")} />
              <Kpi icon={<Eye className="h-4 w-4" />} label="Vistas totales" value={stats.totals.totalViews.toLocaleString("es-CL")} />
              <Kpi icon={<ThumbsUp className="h-4 w-4" />} label="Me gusta" value={stats.totals.likes.toLocaleString("es-CL")} hint={stats.totals.rating != null ? `${stats.totals.rating}% positivo` : undefined} />
              <Kpi icon={<Film className="h-4 w-4" />} label="Publicados" value={String(stats.totals.publishedVideos)} />
            </section>

            <section className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <div className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-4">
                <h2 className="mb-3 text-sm font-bold text-white/80">Vistas por día</h2>
                <ViewsChart data={stats.dailyViews} />
              </div>
              <div className="rounded-2xl border border-white/[0.07] bg-gradient-to-br from-fuchsia-950/30 to-violet-950/20 p-4">
                <h2 className="mb-3 flex items-center gap-2 text-sm font-bold text-white/80"><Wallet className="h-4 w-4" /> Ingresos</h2>
                <p className="text-3xl font-black tabular-nums">{clp(stats.earnings.totalClp)}</p>
                <p className="text-xs text-white/45">Total acumulado · {clp(stats.earnings.periodClp)} en el periodo</p>
                {!stats.earnings.configured && (
                  <p className="mt-3 rounded-xl border border-fuchsia-500/20 bg-fuchsia-500/[0.06] p-3 text-xs leading-relaxed text-white/65">
                    Muy pronto vas a ganar dinero con tus videos. Tus vistas ya se están contando y se considerarán cuando activemos la monetización.
                  </p>
                )}
                {stats.earnings.recent.length > 0 && (
                  <ul className="mt-3 divide-y divide-white/[0.06] text-xs">
                    {stats.earnings.recent.slice(0, 6).map((e) => (
                      <li key={e.id} className="flex justify-between gap-2 py-1.5">
                        <span className="truncate text-white/60">{e.note || e.video?.title || e.source}</span>
                        <span className={`tabular-nums ${e.amountClp >= 0 ? "text-emerald-300" : "text-rose-300"}`}>{clp(e.amountClp)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>

            <section className="mt-8">
              <h2 className="mb-3 text-lg font-bold">Tus videos ({videos.length})</h2>
              {!videos.length ? (
                <div className="rounded-2xl border border-white/[0.07] p-10 text-center text-white/55">
                  Aún no subes videos. <Link href="/videos/subir" className="text-fuchsia-300 underline">Sube el primero</Link>.
                </div>
              ) : (
                <div className="overflow-hidden rounded-2xl border border-white/[0.07]">
                  <table className="w-full text-sm">
                    <thead className="bg-white/[0.03] text-left text-xs text-white/45">
                      <tr>
                        <th className="p-3 font-medium">Video</th>
                        <th className="hidden p-3 font-medium sm:table-cell">Estado</th>
                        <th className="p-3 text-right font-medium">Vistas</th>
                        <th className="hidden p-3 text-right font-medium md:table-cell">Me gusta</th>
                        <th className="p-3" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.05]">
                      {videos.map((v) => {
                        const st = STATUS_LABEL[v.status] || STATUS_LABEL.HIDDEN;
                        return (
                          <tr key={v.id} className="hover:bg-white/[0.02]">
                            <td className="p-3">
                              <Link href={videoHref(v)} className="flex min-w-0 items-center gap-3">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={resolveMediaUrl(v.thumbnailUrl) || "/brand/isotipo-new.png"} alt="" width={96} height={54} className="h-[54px] w-24 shrink-0 rounded-lg bg-white/5 object-cover" />
                                <span className="min-w-0">
                                  <span className="line-clamp-2 font-medium">{v.title}</span>
                                  <span className="text-xs text-white/40">{formatDuration(v.durationSec)} · {new Date(v.publishedAt || Date.now()).toLocaleDateString("es-CL")}</span>
                                  <span className={`mt-1 inline-block rounded-md px-1.5 py-0.5 text-[10px] font-semibold sm:hidden ${st.cls}`}>{st.label}</span>
                                </span>
                              </Link>
                            </td>
                            <td className="hidden p-3 sm:table-cell"><span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${st.cls}`}>{st.label}</span></td>
                            <td className="p-3 text-right tabular-nums">{formatViews(v.views)}</td>
                            <td className="hidden p-3 text-right tabular-nums md:table-cell">{v.likeCount}{v.rating != null && <span className="ml-1 text-xs text-white/40">({v.rating}%)</span>}</td>
                            <td className="p-3">
                              <div className="flex justify-end gap-1">
                                {(v.status === "PUBLISHED" || v.status === "HIDDEN") && (
                                  <button type="button" disabled={busyId === v.id} onClick={() => toggleVisibility(v)} title={v.status === "PUBLISHED" ? "Ocultar" : "Publicar"} className="rounded-lg p-2 text-white/55 hover:bg-white/10 hover:text-white disabled:opacity-40">
                                    {v.status === "PUBLISHED" ? <EyeOff className="h-4 w-4" /> : <Globe className="h-4 w-4" />}
                                  </button>
                                )}
                                <button type="button" disabled={busyId === v.id} onClick={() => remove(v)} title="Eliminar" className="rounded-lg p-2 text-white/55 hover:bg-rose-500/15 hover:text-rose-300 disabled:opacity-40">
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        ) : null}
      </div>
    </div>
  );
}

function Kpi({ icon, label, value, hint }: { icon: React.ReactNode; label: string; value: string; hint?: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3 sm:rounded-2xl sm:p-4">
      <p className="flex items-center gap-1.5 truncate text-[11px] text-white/45 sm:text-xs">{icon} <span className="truncate">{label}</span></p>
      <p className="mt-0.5 text-xl font-black tabular-nums sm:mt-1 sm:text-2xl">{value}</p>
      {hint && <p className="mt-0.5 text-[11px] text-white/45">{hint}</p>}
    </div>
  );
}

function ViewsChart({ data }: { data: Array<{ date: string; views: number }> }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...data.map((d) => d.views));
  const total = data.reduce((a, d) => a + d.views, 0);
  const W = 600;
  const H = 160;
  const gap = data.length > 60 ? 0 : 2;
  const bw = W / data.length - gap;
  const current = hover != null ? data[hover] : null;

  return (
    <div>
      <p className="mb-2 h-4 text-xs text-white/55">
        {current ? `${new Date(current.date + "T12:00:00").toLocaleDateString("es-CL", { day: "numeric", month: "short" })}: ${current.views.toLocaleString("es-CL")} vistas` : `${total.toLocaleString("es-CL")} vistas en el periodo`}
      </p>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-40 w-full" preserveAspectRatio="none" role="img" aria-label={`Vistas por día, total ${total}`} onMouseLeave={() => setHover(null)}>
        <defs>
          <linearGradient id="tubeBar" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#d946ef" />
            <stop offset="100%" stopColor="#7c3aed" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map((f) => (
          <line key={f} x1={0} x2={W} y1={H * f} y2={H * f} stroke="rgba(255,255,255,0.06)" strokeWidth={1} />
        ))}
        {data.map((d, i) => {
          const h = d.views ? Math.max(2, (d.views / max) * (H - 4)) : 0;
          return (
            <g key={d.date} onMouseEnter={() => setHover(i)}>
              <rect x={i * (bw + gap)} y={0} width={bw + gap} height={H} fill="transparent" />
              <rect x={i * (bw + gap)} y={H - h} width={Math.max(1, bw)} height={h} rx={Math.min(3, bw / 3)} fill="url(#tubeBar)" opacity={hover == null || hover === i ? 1 : 0.45} />
            </g>
          );
        })}
      </svg>
      <div className="mt-1 flex justify-between text-[10px] text-white/30">
        <span>{data[0] && new Date(data[0].date + "T12:00:00").toLocaleDateString("es-CL", { day: "numeric", month: "short" })}</span>
        <span>Máx. {max.toLocaleString("es-CL")}/día</span>
        <span>Hoy</span>
      </div>
    </div>
  );
}
