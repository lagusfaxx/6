"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowDownRight, ArrowLeft, ArrowUpRight, Globe, Loader2, Minus, Phone, RefreshCw, UserPlus, Users } from "lucide-react";
import useMe from "../../../hooks/useMe";
import { apiFetch } from "../../../lib/api";
import { canOpenAdmin, isFullAdmin } from "../../../lib/adminAccess";
import Avatar from "../../../components/Avatar";
import LiveVisitors from "../../../components/admin/LiveVisitors";
import { BarsChart, RankBars, SERIES, TrendChart } from "../../../components/admin/Charts";

/**
 * Estadísticas del panel: lo que se necesita ver de un vistazo, en el
 * teléfono. Visitas (y de dónde vienen), contactos a perfiles y registros,
 * cada número comparado con el periodo anterior del mismo largo. Para
 * preguntas más finas está Claude (MCP), que usa los mismos criterios.
 */

type Period = "hoy" | "7d" | "30d" | "90d";
const PERIODS: { key: Period; label: string }[] = [
  { key: "hoy", label: "Hoy" },
  { key: "7d", label: "7 días" },
  { key: "30d", label: "30 días" },
  { key: "90d", label: "90 días" },
];

type Insights = {
  period: { key: Period; label: string; inProgress: boolean; previousLabel: string };
  visits: {
    visitors: number;
    visitorsPrev: number;
    pageviews: number;
    pageviewsPrev: number;
    sessions: number;
    profileViews: number;
    profileViewsPrev: number;
    series: { label: string; visitantes: number; prev: number | null }[];
    sources: { fuente: string; sesiones: number }[];
    devices: { device: string; visitantes: number }[];
    pages: { path: string; visitas: number }[];
  };
  contacts: {
    contacts: number;
    contactsPrev: number;
    profiles: number;
    chats: number;
    chatsPrev: number;
    series: { label: string; contactos: number }[];
    topProfiles: { id: string; username: string; displayName: string | null; avatarUrl: string | null; city: string | null; contactos: number }[];
    topCities: { city: string; contactos: number }[];
  };
  signups: {
    professionals: number;
    professionalsPrev: number;
    published: number;
    clients: number;
    clientsPrev: number;
    series: { label: string; profesionales: number; clientes: number }[];
  };
  notes: { criteria: string };
};

const SOURCE_LABELS: Record<string, string> = {
  organico: "Google y buscadores",
  directo: "Directo (link, app, favoritos)",
  redes: "Redes sociales",
  referidos: "Otros sitios",
  campana: "Campañas (links con UTM)",
  ads: "Publicidad pagada",
};

const PAGE_LABELS: Record<string, string> = {
  "/": "Inicio",
  "/escorts": "Escorts",
  "/cerca": "Mapa",
  "/videos": "Videos (Hot)",
  "/fotos": "Fotos (Hot)",
  "/register": "Registro",
  "/publicate": "Publícate",
  "/login": "Ingreso",
  "/masajistas": "Masajistas",
  "/hombres": "Hombres",
  "/moteles": "Moteles",
  "/foro": "Foro",
};

const fmt = (n: number) => n.toLocaleString("es-CL");

function Delta({ now, prev }: { now: number; prev: number }) {
  if (!prev && !now) return <span className="text-[11px] text-white/30">sin cambios</span>;
  if (!prev) return <span className="text-[11px] font-semibold text-emerald-300">nuevo</span>;
  const pct = Math.round(((now - prev) / prev) * 100);
  const Icon = pct > 0 ? ArrowUpRight : pct < 0 ? ArrowDownRight : Minus;
  const tone = pct > 0 ? "text-emerald-300" : pct < 0 ? "text-rose-300" : "text-white/40";
  return (
    <span className={`inline-flex items-center gap-0.5 text-[11px] font-semibold tabular-nums ${tone}`}>
      <Icon className="h-3 w-3" />
      {pct > 0 ? "+" : ""}
      {pct}% <span className="font-normal text-white/35">vs {fmt(prev)}</span>
    </span>
  );
}

function Kpi({ icon: Icon, label, value, prev, tone }: { icon: any; label: string; value: number; prev: number; tone: string }) {
  return (
    <div className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-3.5">
      <p className="flex items-center gap-1.5 text-[11px] text-white/50">
        <Icon className={`h-3.5 w-3.5 ${tone}`} /> {label}
      </p>
      <p className="mt-1 text-2xl font-bold tabular-nums tracking-tight">{fmt(value)}</p>
      <Delta now={value} prev={prev} />
    </div>
  );
}

function Card({ title, sub, children, className = "" }: { title: string; sub?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border border-white/[0.07] bg-white/[0.02] p-4 ${className}`}>
      <h3 className="text-sm font-semibold text-white/90">{title}</h3>
      {sub && <p className="mt-0.5 text-[11px] text-white/40">{sub}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h2 className="px-1 pt-2 text-[11px] font-semibold uppercase tracking-widest text-white/35">{children}</h2>;
}

export default function AdminEstadisticas() {
  const { me, loading } = useMe();
  const isAdmin = canOpenAdmin(me?.user);
  const [period, setPeriod] = useState<Period>("7d");
  const [data, setData] = useState<Insights | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (fresh = false) => {
    setBusy(true);
    setError(null);
    try {
      setData(await apiFetch<Insights>(`/admin/insights?period=${period}${fresh ? "&fresh=1" : ""}`));
    } catch {
      setError("No se pudieron cargar las estadísticas.");
    } finally {
      setBusy(false);
    }
  }, [period]);

  useEffect(() => {
    if (!loading && isAdmin) load();
  }, [loading, isAdmin, load]);

  if (loading) return <div className="flex h-screen items-center justify-center bg-[#0a0b14] text-white/50">Cargando...</div>;
  if (!isAdmin) return <div className="flex h-screen items-center justify-center bg-[#0a0b14] text-white/50">Acceso restringido.</div>;

  const v = data?.visits;
  const c = data?.contacts;
  const s = data?.signups;
  const totalSessions = v?.sources.reduce((a, x) => a + x.sesiones, 0) || 0;
  const totalDevices = v?.devices.reduce((a, x) => a + x.visitantes, 0) || 0;
  const mobile = v?.devices.filter((d) => d.device !== "desktop").reduce((a, x) => a + x.visitantes, 0) || 0;
  const mobilePct = totalDevices ? Math.round((mobile / totalDevices) * 100) : 0;
  const unit = period === "hoy" ? "por hora" : "por día";

  return (
    <div className="min-h-screen bg-[#0a0b14] pb-16 text-white">
      <header className="sticky top-0 z-20 border-b border-white/[0.06] bg-[#0a0b14]/90 px-4 py-3 backdrop-blur-xl">
        <div className="mx-auto flex max-w-5xl items-center gap-3">
          <Link
            href="/admin"
            aria-label="Volver al panel"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.05] text-white/70"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="min-w-0 flex-1">
            <h1 className="text-lg font-bold leading-tight">Estadísticas</h1>
            <p className="truncate text-[11px] text-white/35">
              {data ? `${PERIODS.find((p) => p.key === data.period.key)?.label === "Hoy" ? "Hoy" : `Últimos ${PERIODS.find((p) => p.key === data.period.key)?.label}`}${data.period.inProgress ? " · hasta ahora" : ""}` : " "}
            </p>
          </div>
          <button
            type="button"
            onClick={() => load(true)}
            aria-label="Actualizar"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.05] text-white/60"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          </button>
        </div>
        <div className="mx-auto mt-3 grid max-w-5xl grid-cols-4 gap-1 rounded-xl border border-white/[0.07] bg-white/[0.03] p-1">
          {PERIODS.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => setPeriod(p.key)}
              className={`rounded-lg py-1.5 text-xs font-semibold transition ${
                period === p.key ? "bg-fuchsia-500/20 text-fuchsia-200" : "text-white/50 hover:text-white/80"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-3 px-4 py-4">
        <LiveVisitors showMapLink={isFullAdmin(me?.user)} />

        {error && <div className="rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-200">{error}</div>}

        {!data ? (
          <div className="grid grid-cols-2 gap-2">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-24 animate-pulse rounded-2xl bg-white/[0.04]" />
            ))}
          </div>
        ) : (
          <div className={`space-y-3 transition-opacity ${busy ? "opacity-60" : ""}`}>
            {/* ── Resumen ── */}
            <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
              <Kpi icon={Users} label="Visitantes" value={v!.visitors} prev={v!.visitorsPrev} tone="text-fuchsia-300" />
              <Kpi icon={Phone} label="Contactos a perfiles" value={c!.contacts} prev={c!.contactsPrev} tone="text-emerald-300" />
              <Kpi icon={UserPlus} label="Profesionales nuevas" value={s!.professionals} prev={s!.professionalsPrev} tone="text-fuchsia-300" />
              <Kpi icon={UserPlus} label="Clientes nuevos" value={s!.clients} prev={s!.clientsPrev} tone="text-amber-300" />
            </div>
            <p className="px-1 text-[11px] text-white/35">
              Los porcentajes comparan con el periodo anterior del mismo largo
              {data.period.inProgress ? ", hasta la misma hora" : ""}.
            </p>

            {/* ── Visitas ── */}
            <SectionTitle>Visitas</SectionTitle>
            <div className="grid gap-3 lg:grid-cols-3">
              <Card title={`Visitantes ${unit}`} sub={`${fmt(v!.pageviews)} páginas vistas · ${fmt(v!.profileViews)} fichas de perfiles abiertas`} className="lg:col-span-2">
                <TrendChart data={v!.series} valueKey="visitantes" prevKey="prev" name="Visitantes" />
              </Card>
              <Card title="De dónde vienen" sub="Primera página de cada visita">
                <RankBars
                  items={v!.sources.map((x) => ({
                    key: x.fuente,
                    label: SOURCE_LABELS[x.fuente] || x.fuente,
                    value: x.sesiones,
                  }))}
                  format={(n) => `${totalSessions ? Math.round((n / totalSessions) * 100) : 0}%`}
                />
              </Card>
              <Card title="Páginas más vistas" sub="Sin contar las fichas de perfiles" className="lg:col-span-2">
                <RankBars
                  items={v!.pages.map((p) => ({ key: p.path, label: PAGE_LABELS[p.path] || p.path, value: p.visitas }))}
                />
              </Card>
              <Card title="Dispositivo">
                <div className="flex items-end gap-2">
                  <span className="text-3xl font-bold tabular-nums">{mobilePct}%</span>
                  <span className="pb-1 text-xs text-white/50">entra por teléfono</span>
                </div>
                <div className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-white/[0.06]">
                  <div className="h-full" style={{ width: `${mobilePct}%`, background: SERIES.fuchsia }} />
                </div>
                <p className="mt-2 flex justify-between text-[11px] text-white/45">
                  <span>Teléfono {fmt(mobile)}</span>
                  <span>Computador {fmt(totalDevices - mobile)}</span>
                </p>
              </Card>
            </div>

            {/* ── Contactos ── */}
            <SectionTitle>Contactos a perfiles</SectionTitle>
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-3">
                <p className="text-[11px] text-white/50">WhatsApp / llamada</p>
                <p className="text-xl font-bold tabular-nums">{fmt(c!.contacts)}</p>
              </div>
              <div className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-3">
                <p className="text-[11px] text-white/50">Chats nuevos</p>
                <p className="text-xl font-bold tabular-nums">{fmt(c!.chats)}</p>
                <Delta now={c!.chats} prev={c!.chatsPrev} />
              </div>
              <div className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-3">
                <p className="text-[11px] text-white/50">Perfiles contactados</p>
                <p className="text-xl font-bold tabular-nums">{fmt(c!.profiles)}</p>
              </div>
            </div>
            <div className="grid gap-3 lg:grid-cols-3">
              <Card title={`Contactos ${unit}`} sub="Clics a WhatsApp o llamar: uno por persona, perfil y día" className="lg:col-span-3">
                <BarsChart data={c!.series} series={[{ key: "contactos", name: "Contactos", color: SERIES.emerald }]} />
              </Card>
              <Card title="Perfiles más contactados" className="lg:col-span-2">
                {c!.topProfiles.length === 0 ? (
                  <p className="py-4 text-center text-xs text-white/35">Sin contactos en este periodo.</p>
                ) : (
                  <ul className="divide-y divide-white/[0.05]">
                    {c!.topProfiles.map((p, i) => (
                      <li key={p.id} className="flex items-center gap-3 py-2">
                        <span className="w-4 text-center text-xs font-semibold text-white/35">{i + 1}</span>
                        <Avatar src={p.avatarUrl} alt={p.displayName || p.username} size={36} />
                        <Link href={`/profesional/${p.id}`} target="_blank" className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium">{p.displayName || p.username}</p>
                          <p className="truncate text-[11px] text-white/40">
                            @{p.username}
                            {p.city ? ` · ${p.city}` : ""}
                          </p>
                        </Link>
                        <span className="text-sm font-bold tabular-nums">{fmt(p.contactos)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
              <Card title="Comunas con más contactos" sub="Comuna del perfil contactado">
                <RankBars items={c!.topCities.map((x) => ({ key: x.city, label: x.city, value: x.contactos }))} color={SERIES.emerald} />
              </Card>
            </div>

            {/* ── Registros ── */}
            <SectionTitle>Registros</SectionTitle>
            <div className="grid gap-3 lg:grid-cols-3">
              <Card title={`Registros ${unit}`} sub="Sin perfiles cargados por el equipo" className="lg:col-span-2">
                <BarsChart
                  data={s!.series}
                  series={[
                    { key: "profesionales", name: "Profesionales", color: SERIES.fuchsia },
                    { key: "clientes", name: "Clientes", color: SERIES.amber },
                  ]}
                />
              </Card>
              <Card title="Profesionales publicadas">
                <div className="flex items-end gap-2">
                  <span className="text-3xl font-bold tabular-nums">{fmt(s!.published)}</span>
                  <span className="pb-1 text-xs text-white/50">de {fmt(s!.professionals)} nuevas</span>
                </div>
                <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-white/[0.06]">
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${s!.professionals ? (s!.published / s!.professionals) * 100 : 0}%`, background: SERIES.fuchsia }}
                  />
                </div>
                <p className="mt-2 text-[11px] text-white/45">
                  Activas y verificadas hoy. El resto quedó pendiente, se apagó o está retenida.
                </p>
              </Card>
            </div>

            <p className="flex items-start gap-1.5 px-1 pt-2 text-[11px] leading-relaxed text-white/30">
              <Globe className="mt-0.5 h-3 w-3 shrink-0" /> {data.notes.criteria} Para preguntas más finas, pregúntale a Claude: usa los mismos números.
            </p>
          </div>
        )}
      </main>
    </div>
  );
}
