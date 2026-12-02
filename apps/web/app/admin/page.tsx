"use client";

import Link from "next/link";
import LiveVisitors from "../../components/admin/LiveVisitors";
import { useEffect, useMemo, useState } from "react";
import {
  canExportData,
  canOpenAdmin,
  canOpenSection,
  isFullAdmin,
  isTeamStaff,
} from "../../lib/adminAccess";
import useMe from "../../hooks/useMe";
import { apiFetch, getApiBase } from "../../lib/api";
import { connectRealtime } from "../../lib/realtime";
import {
  ShoppingBag,
  Activity,
  AlertTriangle,
  ArrowDownToLine,
  ArrowRight,
  ArrowUpFromLine,
  BadgeCheck,
  BarChart3,
  Bell,
  Megaphone,
  CircleDollarSign,
  Clock,
  CreditCard,
  Download,
  FileSpreadsheet,
  Filter,
  LayoutGrid,
  ListChecks,
  MapPin,
  MessageSquare,
  PieChart,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Bot,
  Store,
  MessageCircle,
  Trash2,
  TrendingDown,
  TrendingUp,
  User,
  UserCheck,
  Users,
  Star,
  Mail,
  Sparkles,
  Video,
  Heart,
  Phone,
  Signature,
  Zap,
  ListOrdered,
  MapPinned,
} from "lucide-react";

type MetricBundle = {
  activeUsersToday: number;
  pendingVerifications: number;
  pendingDeposits: number;
  pendingWithdrawals: number;
  pendingReports: number;
};

type OverviewData = {
  users: {
    total: number;
    professionals: number;
    establishments: number;
    shops: number;
    clients: number;
    newToday: number;
    newYesterday: number;
    newThisWeek: number;
    newThisMonth: number;
    activeToday: number;
    activeThisWeek: number;
    activeProfessionalsToday: number;
    inactiveProfessionals48h: number;
    growthVsYesterdayPct: number | null;
    growthVsPrevWeekPct: number | null;
  };
  backlog: {
    pendingVerifications: number;
    pendingDeposits: number;
    pendingWithdrawals: number;
    pendingProfessionalDocs: number;
  };
  revenue: {
    todayClp: number;
    weekClp: number;
    monthClp: number;
    paidIntentsMonth: number;
    tokenDepositsApprovedMonth: number;
    byPurposeMonth: { purpose: string; amountClp: number; count: number }[];
  };
  engagement: {
    messagesWeek: number;
    messagesPrevWeek: number;
    messagesGrowthPct: number | null;
    videocallsWeek: number;
    serviceRequestsWeek: number;
    serviceRequestsCompletedWeek: number;
    favoritesWeek: number;
    whatsappClicksWeek: number;
    profileViewsWeek: number;
    umateActiveSubs: number;
  };
  topCities: { city: string | null; count: number }[];
  topProfessionalsByViews: {
    id: string;
    username: string;
    displayName: string | null;
    city: string | null;
    tier: string | null;
    profileViews: number;
    completedServices: number;
  }[];
  topProfessionalsByEarnings: {
    id?: string;
    username?: string;
    displayName?: string | null;
    profileType?: string;
    totalEarnedTokens: number;
  }[];
};

type ActivityItem = {
  type: string;
  label: string;
  user?: string | null;
  timestamp: string;
};

type AdminNotification = {
  id: string;
  type: string;
  title: string;
  body: string;
  url: string;
  timestamp: string;
  readAt: string | null;
  user?: string | null;
  amount?: number | null;
};

const emptyMetrics: MetricBundle = {
  activeUsersToday: 0,
  pendingVerifications: 0,
  pendingDeposits: 0,
  pendingWithdrawals: 0,
  pendingReports: 0,
};

const notificationFallback: Record<string, { title: string; url: string }> = {
  deposit_submitted: { title: "Nuevo deposito pendiente", url: "/admin/deposits" },
  withdrawal_requested: { title: "Solicitud de retiro recibida", url: "/admin/withdrawals" },
  profile_verification_requested: { title: "Perfil solicito verificacion", url: "/admin/verifications" },
  content_reported: { title: "Contenido reportado", url: "/admin/moderation" },
  deletion_requested: { title: "Solicitud de eliminacion", url: "/admin/privacy-requests" },
  phone_change_requested: { title: "Cambio de numero solicitado", url: "/admin/phone-changes" },
  name_change_requested: { title: "Cambio de nombre solicitado", url: "/admin/name-changes" },
  account_risk_flag: { title: "Perfil sospechoso detectado", url: "/admin/riesgo" },
};

const NAV_ITEMS = [
  { href: "/admin", label: "Dashboard", icon: LayoutGrid },
  { href: "/admin/estadisticas", label: "Estadisticas", icon: BarChart3 },
  { href: "/admin/mapa-vivo", label: "Mapa en vivo", icon: MapPinned },
  { href: "/admin/embudo-registro", label: "Embudo registro", icon: Filter },
  { href: "/admin/expired-trials", label: "Pruebas caducadas", icon: Clock },
  { href: "/admin/verification", label: "Verificaciones", icon: UserCheck },
  { href: "/admin/riesgo", label: "Perfiles en riesgo", icon: ShieldAlert },
  { href: "/admin/phone-changes", label: "Cambios de número", icon: Phone },
  { href: "/admin/name-changes", label: "Cambios de nombre", icon: Signature },
  { href: "/admin/profiles", label: "Perfiles", icon: Users },
  { href: "/admin/rating", label: "Catador", icon: Star },
  { href: "/admin/deposits", label: "Depositos", icon: ArrowDownToLine },
  { href: "/admin/withdrawals", label: "Retiros", icon: ArrowUpFromLine },
  { href: "/admin/publicidad", label: "Publicidad directa", icon: Megaphone },
  { href: "/admin/anuncios", label: "Anuncios", icon: Megaphone },
  { href: "/admin/home-stories", label: "Historias Home", icon: Video },
  { href: "/admin/cobros", label: "Cobros", icon: CircleDollarSign },
  { href: "/admin/destacar", label: "Destacar", icon: Zap },
  { href: "/admin/novedades", label: "Orden Novedades", icon: ListOrdered },
  { href: "/admin/quick-listings", label: "Listados", icon: Store },
  { href: "/admin/quick-professionals", label: "Profesionales", icon: UserCheck },
  { href: "/admin/moderation", label: "Moderacion", icon: Shield },
  { href: "/admin/chats", label: "Chats", icon: MessageSquare },
  { href: "/admin/privacy-requests", label: "Privacidad", icon: Trash2 },
  { href: "/admin/weekly-highlights", label: "Correo Semanal", icon: Mail },
  { href: "/admin/umate-promo", label: "Campanas Email", icon: Mail },
  { href: "/admin/2fa/setup", label: "Doble factor", icon: ShieldCheck },
  { href: "/admin/equipo", label: "Equipo", icon: Users },
];

/* Qué ve cada cuenta lo decide `canOpenSection`: el equipo entra a todo el
   panel salvo las secciones reservadas al administrador, y el menú se recorta
   para no ofrecer pantallas que la API le va a negar igual con un 403. */

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "ahora";
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

/** Menú del panel en el teléfono: 8 accesos a la vista y el resto al tocar "Ver todo". */
function MobileAdminMenu({ items, badges }: { items: { href: string; label: string; icon: any }[]; badges: Record<string, number> }) {
  const [open, setOpen] = useState(false);
  const FIRST = ["/admin/estadisticas", "/admin/verification", "/admin/profiles", "/admin/riesgo", "/admin/deposits", "/admin/cobros", "/admin/publicidad", "/admin/anuncios"];
  const rank = (h: string) => (FIRST.includes(h) ? FIRST.indexOf(h) : FIRST.length);
  const sorted = [...items].sort((a, b) => rank(a.href) - rank(b.href));
  const shown = open ? sorted : sorted.slice(0, 7);
  return (
    <div className="lg:hidden">
      <div className="grid grid-cols-4 gap-2">
        {shown.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className="relative flex flex-col items-center gap-1.5 rounded-xl border border-white/[0.06] bg-white/[0.025] px-1 py-2.5 text-center text-[10.5px] leading-tight text-white/65 active:bg-white/[0.06]"
          >
            <item.icon className="h-4 w-4 text-fuchsia-300/80" />
            <span className="line-clamp-2">{item.label}</span>
            {badges[item.href] > 0 && (
              <span className="absolute right-1 top-1 min-w-[18px] rounded-full bg-amber-500 px-1 text-[10px] font-bold text-black">{badges[item.href]}</span>
            )}
          </Link>
        ))}
        {items.length > 7 && (
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-white/[0.06] bg-white/[0.025] px-1 py-2.5 text-[10.5px] text-white/50"
          >
            <LayoutGrid className="h-4 w-4" />
            {open ? "Menos" : "Ver todo"}
          </button>
        )}
      </div>
    </div>
  );
}

export default function AdminIndex() {
  const { me, loading } = useMe();
  const user = me?.user ?? null;
  const isAdmin = canOpenAdmin(user);
  /* Las cuentas de equipo trabajan el panel; lo que se esconde es lo que sólo
     puede el administrador (equipo, profesionales rápidos y la exportación). */
  const adminOnly = isFullAdmin(user);
  const isTeam = isTeamStaff(user);
  const canExport = canExportData(user);
  const twoFactorPending = Boolean(user?.twoFactorPending);
  const twoFactorEnabled = Boolean(user?.twoFactorEnabled);

  // Bounce admins who still owe the TOTP challenge (e.g. logged in via
  // Google OAuth) to /login, which auto-shows the verify form. Admins
  // without 2FA enrolled go to setup so they cannot use destructive
  // actions without enrolling first.
  useEffect(() => {
    if (loading || !isAdmin) return;
    if (twoFactorPending) {
      window.location.replace("/login?next=/admin");
    } else if (!twoFactorEnabled) {
      // Todo el panel (administración y equipo) exige doble factor: la API
      // responde 403 hasta que quede configurado.
      window.location.replace("/admin/2fa/setup");
    }
  }, [loading, isAdmin, user, twoFactorPending, twoFactorEnabled]);

  const [metrics, setMetrics] = useState<MetricBundle>(emptyMetrics);
  const [activity, setActivity] = useState<ActivityItem[]>([]);
  const [notifications, setNotifications] = useState<AdminNotification[]>([]);
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [exporting, setExporting] = useState(false);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.readAt).length,
    [notifications],
  );

  useEffect(() => {
    if (!isAdmin) return;
    let mounted = true;

    const load = async () => {
      try {
        const res = await apiFetch<{
          metrics: MetricBundle;
          recentActivity: ActivityItem[];
          notifications: AdminNotification[];
        }>("/admin/control-center");
        if (!mounted) return;
        setMetrics(res.metrics || emptyMetrics);
        setActivity((res.recentActivity || []).slice(0, 10));
        setNotifications(res.notifications || []);
      } catch {
        if (!mounted) return;
      }
    };

    const loadOverview = async () => {
      try {
        const data = await apiFetch<OverviewData>("/admin/overview");
        if (!mounted) return;
        setOverview(data);
      } catch {
        if (!mounted) return;
      }
    };

    load();
    loadOverview();
    const disconnect = connectRealtime((event) => {
      if (event.type !== "admin_event" || !event.data) return;
      const payload = event.data as any;

      if (payload.type === "deposit_submitted") {
        setMetrics((prev) => ({ ...prev, pendingDeposits: prev.pendingDeposits + 1 }));
      } else if (payload.type === "withdrawal_requested") {
        setMetrics((prev) => ({ ...prev, pendingWithdrawals: prev.pendingWithdrawals + 1 }));
      } else if (payload.type === "profile_verification_requested") {
        setMetrics((prev) => ({ ...prev, pendingVerifications: prev.pendingVerifications + 1 }));
      } else if (payload.type === "content_reported") {
        setMetrics((prev) => ({ ...prev, pendingReports: prev.pendingReports + 1 }));
      }

      const fallback = notificationFallback[payload.type] || { title: "Notificacion", url: "/admin" };
      const freshNotification: AdminNotification = {
        id: `rt-${payload.type}-${payload.timestamp || Date.now()}`,
        type: payload.type || "admin_event",
        title: payload.title || fallback.title,
        body: payload.body || "Nuevo evento",
        url: payload.url || fallback.url,
        timestamp: new Date(payload.timestamp || Date.now()).toISOString(),
        readAt: null,
        user: payload.user || null,
        amount: payload.amount || null,
      };

      setNotifications((prev) => [freshNotification, ...prev].slice(0, 20));
      setActivity((prev) =>
        [{ type: payload.type || "admin_event", label: payload.title || fallback.title, user: payload.user || null, timestamp: freshNotification.timestamp }, ...prev].slice(0, 10),
      );

      const isStandalone = typeof window !== "undefined" && window.matchMedia?.("(display-mode: standalone)")?.matches;
      if (isStandalone && "Notification" in window && Notification.permission === "granted") {
        try { new Notification(freshNotification.title, { body: freshNotification.body, tag: `admin-${freshNotification.type}` }); } catch {}
      }
    });

    return () => { mounted = false; disconnect(); };
  }, [isAdmin]);

  async function downloadProfessionals(profileType: string) {
    setExporting(true);
    try {
      const base = getApiBase();
      // The browser will use the existing session cookie. We hit the endpoint
      // in a hidden anchor instead of fetch() so the file dialog opens
      // natively with the right name.
      const url = `${base}/admin/exports/professionals.csv?profileType=${encodeURIComponent(profileType)}`;
      const a = document.createElement("a");
      a.href = url;
      a.rel = "noopener";
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      a.remove();
    } finally {
      setTimeout(() => setExporting(false), 1200);
    }
  }

  if (loading) return <div className="flex h-screen items-center justify-center bg-[#0a0b14] text-white/50">Cargando...</div>;
  if (!user) return <div className="flex h-screen items-center justify-center bg-[#0a0b14] text-white/50">Inicia sesion.</div>;
  if (!isAdmin) return <div className="flex h-screen items-center justify-center bg-[#0a0b14] text-white/50">Acceso restringido.</div>;

  const totalPending = metrics.pendingVerifications + metrics.pendingDeposits + metrics.pendingWithdrawals;
  const navItems = NAV_ITEMS.filter((item) => canOpenSection(user, item.href));

  return (
    <div className="min-h-screen bg-[#0a0b14] text-white">
      <div className="flex">
        {/* ── Sidebar ── */}
        <aside className="hidden lg:flex w-60 shrink-0 flex-col border-r border-white/[0.06] bg-[#0d0e1a] min-h-screen sticky top-0">
          <div className="flex items-center gap-2.5 px-5 py-5 border-b border-white/[0.06]">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-fuchsia-600 to-violet-600">
              <ShieldCheck className="h-4 w-4 text-white" />
            </div>
            <span className="text-sm font-bold tracking-tight">Uzeed Admin</span>
          </div>
          <nav className="flex-1 py-3 px-3 space-y-0.5">
            {navItems.map((item) => {
              const isActive = item.href === "/admin";
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] transition-all ${
                    isActive
                      ? "bg-fuchsia-500/10 text-fuchsia-300 font-medium"
                      : "text-white/45 hover:text-white/70 hover:bg-white/[0.04]"
                  }`}
                >
                  <item.icon className="h-4 w-4 shrink-0" />
                  {item.label}
                  {item.href === "/admin/verification" && metrics.pendingVerifications > 0 && (
                    <span className="ml-auto rounded-full bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">{metrics.pendingVerifications}</span>
                  )}
                  {item.href === "/admin/deposits" && metrics.pendingDeposits > 0 && (
                    <span className="ml-auto rounded-full bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">{metrics.pendingDeposits}</span>
                  )}
                  {item.href === "/admin/withdrawals" && metrics.pendingWithdrawals > 0 && (
                    <span className="ml-auto rounded-full bg-blue-500/20 px-1.5 py-0.5 text-[10px] font-bold text-blue-300">{metrics.pendingWithdrawals}</span>
                  )}
                </Link>
              );
            })}
          </nav>
        </aside>

        {/* ── Main Content ── */}
        <main className="flex-1 min-w-0">
          {/* Top bar */}
          <header className="sticky top-0 z-20 flex items-center justify-between border-b border-white/[0.06] bg-[#0a0b14]/90 backdrop-blur-xl px-4 sm:px-6 py-3">
            <div>
              <h1 className="text-lg font-bold tracking-tight">Dashboard</h1>
              <p className="text-[11px] text-white/30">Centro de control de Uzeed</p>
            </div>
            <div className="flex items-center gap-2">
              {unreadCount > 0 && (
                <div className="flex items-center gap-1.5 rounded-full border border-fuchsia-500/20 bg-fuchsia-500/10 px-2.5 py-1">
                  <Bell className="h-3 w-3 text-fuchsia-400" />
                  <span className="text-[11px] font-bold text-fuchsia-300">{unreadCount}</span>
                </div>
              )}
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-fuchsia-500/20 to-violet-500/15 border border-white/10 text-[11px] font-bold text-fuchsia-300">
                {(user.displayName || user.username || "A")[0].toUpperCase()}
              </div>
            </div>
          </header>

          <div className="px-4 sm:px-6 py-5 space-y-6">
            {/* ── Menú en el teléfono: grilla de accesos (la tira lateral obligaba a
                 deslizar entre más de 20 botones). Los más usados primero. ── */}
            <MobileAdminMenu items={navItems.filter((n) => n.href !== "/admin")} badges={{
              "/admin/verification": metrics.pendingVerifications,
              "/admin/deposits": metrics.pendingDeposits,
              "/admin/withdrawals": metrics.pendingWithdrawals,
            }} />

            {/* ── En vivo ── */}
            <Link href="/admin/estadisticas" className="block">
              <LiveVisitors compact showMapLink={adminOnly} />
            </Link>

            {isTeam && (
              <div className="flex items-start gap-2.5 rounded-xl border border-cyan-500/20 bg-cyan-500/[0.07] px-4 py-3">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-cyan-300" />
                <p className="text-sm text-cyan-100/80">
                  <span className="font-semibold text-cyan-200">Cuenta de equipo</span>
                  {" — "}
                  puedes aprobar solicitudes, resolver cambios y editar tarifas.
                  Quedan para el administrador: borrar perfiles, cambiar nombres
                  y teléfonos, los profesionales rápidos, las cuentas del equipo
                  y la exportación de datos.
                </p>
              </div>
            )}

            {/* ── Pending Actions Alert ── */}
            {totalPending > 0 && (
              <div className="flex items-center gap-3 rounded-xl border border-amber-500/20 bg-amber-500/[0.06] px-4 py-3">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                <p className="text-sm text-amber-200/80 flex-1">
                  <span className="font-semibold text-amber-300">{totalPending} acciones pendientes</span>
                  {" — "}
                  {metrics.pendingVerifications > 0 && `${metrics.pendingVerifications} verificaciones`}
                  {metrics.pendingVerifications > 0 && metrics.pendingDeposits > 0 && ", "}
                  {metrics.pendingDeposits > 0 && `${metrics.pendingDeposits} depositos`}
                  {(metrics.pendingVerifications > 0 || metrics.pendingDeposits > 0) && metrics.pendingWithdrawals > 0 && ", "}
                  {metrics.pendingWithdrawals > 0 && `${metrics.pendingWithdrawals} retiros`}
                </p>
              </div>
            )}

            {/* ── KPI Cards ── */}
            <div className="grid gap-2 grid-cols-3 sm:gap-3 lg:grid-cols-5">
              <KPICard icon={Users} label="Usuarios activos" value={metrics.activeUsersToday} accent="fuchsia" />
              <KPICard icon={UserCheck} label="Verificaciones" value={metrics.pendingVerifications} accent="amber" badge="pendiente" />
              <KPICard icon={ArrowDownToLine} label="Depositos" value={metrics.pendingDeposits} accent="emerald" badge="pendiente" />
              <KPICard icon={ArrowUpFromLine} label="Retiros" value={metrics.pendingWithdrawals} accent="blue" badge="pendiente" />
              <KPICard icon={AlertTriangle} label="Reportes" value={metrics.pendingReports} accent="red" badge="pendiente" />
            </div>

            {/* ── Resumen ejecutivo (overview) ── */}
            {overview && (
              <section className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold">Resumen ejecutivo</h2>
                    <p className="text-[11px] text-white/35">Métricas actualizadas de uso, ingresos y crecimiento</p>
                  </div>
                  {/* Exportar baja la base con teléfonos: sólo administrador. */}
                  <div className={`flex-wrap items-center gap-2 ${canExport ? "flex" : "hidden"}`}>
                    <button
                      onClick={() => downloadProfessionals("PROFESSIONAL")}
                      disabled={exporting}
                      className="inline-flex items-center gap-2 rounded-lg border border-emerald-500/20 bg-emerald-500/[0.07] px-3 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/[0.12] transition disabled:opacity-50"
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5" />
                      Exportar profesionales (CSV)
                    </button>
                    <button
                      onClick={() => downloadProfessionals("ALL")}
                      disabled={exporting}
                      className="inline-flex items-center gap-2 rounded-lg border border-white/[0.08] bg-white/[0.04] px-3 py-1.5 text-xs text-white/70 hover:bg-white/[0.08] transition disabled:opacity-50"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Todos los negocios
                    </button>
                  </div>
                </div>

                {/* Composition + Growth */}
                <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
                  <OverviewKPI
                    icon={Users}
                    label="Profesionales"
                    value={overview.users.professionals}
                    sub={`${overview.users.activeProfessionalsToday} activas hoy`}
                    accent="fuchsia"
                  />
                  <OverviewKPI
                    icon={Store}
                    label="Establecimientos + Tiendas"
                    value={overview.users.establishments + overview.users.shops}
                    sub={`${overview.users.establishments} hosp. · ${overview.users.shops} tiendas`}
                    accent="cyan"
                  />
                  <OverviewKPI
                    icon={User}
                    label="Clientes"
                    value={overview.users.clients}
                    sub={`${overview.users.newThisMonth} nuevos este mes`}
                    accent="blue"
                  />
                  <OverviewKPI
                    icon={TrendingUp}
                    label="Nuevos hoy"
                    value={overview.users.newToday}
                    sub={formatDelta(overview.users.growthVsYesterdayPct, "vs ayer")}
                    accent={(overview.users.growthVsYesterdayPct || 0) >= 0 ? "emerald" : "red"}
                  />
                </div>

                {/* Revenue */}
                <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
                  <OverviewKPI
                    icon={CircleDollarSign}
                    label="Ingresos hoy"
                    value={overview.revenue.todayClp}
                    money
                    accent="emerald"
                  />
                  <OverviewKPI
                    icon={CircleDollarSign}
                    label="Ingresos 7 días"
                    value={overview.revenue.weekClp}
                    money
                    accent="emerald"
                  />
                  <OverviewKPI
                    icon={CircleDollarSign}
                    label="Ingresos 30 días"
                    value={overview.revenue.monthClp}
                    money
                    accent="emerald"
                    sub={`${overview.revenue.paidIntentsMonth} pagos · ${overview.revenue.tokenDepositsApprovedMonth} cargas`}
                  />
                  <OverviewKPI
                    icon={Sparkles}
                    label="U-Mate activas"
                    value={overview.engagement.umateActiveSubs}
                    accent="violet"
                    sub={`${overview.engagement.profileViewsWeek} vistas/sem`}
                  />
                </div>

                {/* Engagement */}
                <div className="grid gap-3 grid-cols-2 sm:grid-cols-3 lg:grid-cols-5">
                  <MiniMetric icon={MessageSquare} label="Mensajes 7d" value={overview.engagement.messagesWeek} delta={overview.engagement.messagesGrowthPct} color="blue" />
                  <MiniMetric icon={Users} label="Encuentros 7d" value={overview.engagement.serviceRequestsWeek} sub={`${overview.engagement.serviceRequestsCompletedWeek} cerrados`} color="violet" />
                  <MiniMetric icon={Heart} label="Favoritos 7d" value={overview.engagement.favoritesWeek} color="pink" />
                  <MiniMetric icon={Phone} label="WhatsApp 7d" value={overview.engagement.whatsappClicksWeek} color="emerald" />
                  <MiniMetric icon={Users} label="Nuevos 7d" value={overview.users.newThisWeek} delta={overview.users.growthVsPrevWeekPct} color="amber" />
                </div>

                {/* Top performers + cities */}
                <div className="grid gap-4 lg:grid-cols-3">
                  <RankCard
                    title="Profesionales más vistas"
                    icon={TrendingUp}
                    rows={overview.topProfessionalsByViews.slice(0, 8).map((p) => ({
                      label: p.displayName || p.username,
                      sub: [p.city || "", p.tier || ""].filter(Boolean).join(" · "),
                      value: `${p.profileViews.toLocaleString("es-CL")} vistas`,
                    }))}
                    emptyText="Sin datos todavía"
                  />
                  <RankCard
                    title="Top ingresos en tokens"
                    icon={CircleDollarSign}
                    rows={overview.topProfessionalsByEarnings
                      .filter((w) => (w.totalEarnedTokens || 0) > 0)
                      .slice(0, 8)
                      .map((w) => ({
                        label: w.displayName || w.username || "—",
                        sub: w.profileType || "",
                        value: `${(w.totalEarnedTokens || 0).toLocaleString("es-CL")} tk`,
                      }))}
                    emptyText="Aún no hay tokens generados"
                  />
                  <RankCard
                    title="Ciudades con más profesionales"
                    icon={MapPin}
                    rows={overview.topCities.slice(0, 8).map((c) => ({
                      label: c.city || "Sin ciudad",
                      sub: "",
                      value: `${c.count}`,
                    }))}
                    emptyText="Sin datos geográficos"
                  />
                </div>

                {/* Health / backlog */}
                <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
                  <OverviewKPI
                    icon={ShieldCheck}
                    label="Inactivas 48h+"
                    value={overview.users.inactiveProfessionals48h}
                    sub={`de ${overview.users.professionals} profesionales`}
                    accent="amber"
                  />
                  <OverviewKPI
                    icon={ListChecks}
                    label="Docs por revisar"
                    value={overview.backlog.pendingProfessionalDocs}
                    accent="violet"
                  />
                  <OverviewKPI
                    icon={UserCheck}
                    label="Verificaciones pend."
                    value={overview.backlog.pendingVerifications}
                    accent="amber"
                  />
                  <OverviewKPI
                    icon={ArrowDownToLine}
                    label="Cobros pendientes"
                    value={overview.backlog.pendingDeposits + overview.backlog.pendingWithdrawals}
                    sub={`${overview.backlog.pendingDeposits} dep. · ${overview.backlog.pendingWithdrawals} ret.`}
                    accent="blue"
                  />
                </div>
              </section>
            )}

            {/* ── Quick Actions Grid ── */}
            <div>
              <h2 className="text-[11px] font-semibold uppercase tracking-widest text-white/30 mb-3">Acceso rapido</h2>
              <div className="grid gap-2 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4">
                {adminOnly && <QuickAction href="/admin/cobros" icon={CircleDollarSign} label="Cobros" desc="Interruptor, planes y boosts" accent="emerald" />}
                {<QuickAction href="/admin/marketplace" icon={ShoppingBag} label="Marketplace" desc="Pedidos, comisiones y envios" accent="fuchsia" />}
                <QuickAction href="/admin/estadisticas" icon={BarChart3} label="Estadisticas" desc="Metricas y graficos" accent="fuchsia" />
                <QuickAction href="/admin/embudo-registro" icon={Filter} label="Embudo registro" desc="Dónde abandonan el registro" accent="fuchsia" />
                {<QuickAction href="/admin/expired-trials" icon={Clock} label="Pruebas caducadas" desc="Ganancia potencial" accent="amber" />}
                <QuickAction href="/admin/verification" icon={BadgeCheck} label="Verificaciones" desc={`${metrics.pendingVerifications} pendientes`} accent="amber" />
                <QuickAction href="/admin/profiles" icon={Users} label="Perfiles" desc="Gestion de usuarios" accent="violet" />
                <QuickAction href="/admin/chats" icon={MessageSquare} label="Chats" desc="Conversaciones" accent="violet" />
                {adminOnly && <QuickAction href="/admin/equipo" icon={ShieldCheck} label="Equipo" desc="Cuentas con acceso al panel" accent="cyan" />}
                {adminOnly && <QuickAction href="/admin/claude" icon={Bot} label="Claude" desc="Accesos y bitácora del MCP" accent="fuchsia" />}
                {<QuickAction href="/admin/rating" icon={Star} label="Catador" desc="Calificar perfiles" accent="amber" />}
                {<QuickAction href="/admin/riesgo" icon={ShieldAlert} label="Perfiles en riesgo" desc="Falsos o en serie" accent="fuchsia" />}
                {<QuickAction href="/admin/phone-changes" icon={Phone} label="Cambios de número" desc="Aprobar o rechazar" accent="fuchsia" />}
                {<QuickAction href="/admin/name-changes" icon={Signature} label="Cambios de nombre" desc="Aprobar o rechazar" accent="fuchsia" />}
                {<QuickAction href="/admin/deposits" icon={CircleDollarSign} label="Depositos" desc={`${metrics.pendingDeposits} pendientes`} accent="emerald" />}
                {<QuickAction href="/admin/withdrawals" icon={CreditCard} label="Retiros" desc={`${metrics.pendingWithdrawals} pendientes`} accent="blue" />}
                {adminOnly && <QuickAction href="/admin/publicidad" icon={Megaphone} label="Publicidad" desc="Banners de comercios" accent="pink" />}
                {adminOnly && <QuickAction href="/admin/anuncios" icon={Megaphone} label="Anuncios" desc="ExoClick" accent="pink" />}
                {<QuickAction href="/admin/home-stories" icon={Video} label="Historias Home" desc="Rotar, ocultar y renovar" accent="fuchsia" />}
                {<QuickAction href="/admin/quick-listings" icon={Store} label="Listados" desc="Externos" accent="cyan" />}
                {<QuickAction href="/admin/weekly-highlights" icon={Mail} label="Correo Semanal" desc="Destacadas" accent="pink" />}
                {<QuickAction href="/admin/umate-promo" icon={Mail} label="Campanas Email" desc="Correos masivos con imagenes" accent="fuchsia" />}
                {<QuickAction href="/admin/whatsapp" icon={MessageCircle} label="Bot WhatsApp" desc="Avisos a profesionales" accent="emerald" />}
              </div>
            </div>

            {/* ── Activity + Notifications ── */}
            <div className="grid gap-4 lg:grid-cols-2">
              {/* Activity Timeline */}
              <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] overflow-hidden">
                <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3">
                  <div className="flex items-center gap-2">
                    <Activity className="h-3.5 w-3.5 text-fuchsia-400/60" />
                    <h3 className="text-sm font-semibold">Actividad reciente</h3>
                  </div>
                </div>
                <div className="divide-y divide-white/[0.04]">
                  {activity.length === 0 ? (
                    <div className="px-4 py-8 text-center text-xs text-white/25">Sin actividad reciente</div>
                  ) : (
                    activity.map((item, idx) => (
                      <div key={`${item.type}-${idx}`} className="flex items-start gap-3 px-4 py-3 hover:bg-white/[0.02] transition-colors">
                        <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/[0.04]">
                          <ActivityIcon type={item.type} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-[13px] text-white/75 truncate">{item.label}</p>
                          <p className="text-[11px] text-white/30">
                            {item.user && <span className="text-fuchsia-400/60">@{item.user} </span>}
                            {timeAgo(item.timestamp)}
                          </p>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Notifications */}
              <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] overflow-hidden">
                <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3">
                  <div className="flex items-center gap-2">
                    <Bell className="h-3.5 w-3.5 text-amber-400/60" />
                    <h3 className="text-sm font-semibold">Notificaciones</h3>
                  </div>
                  {unreadCount > 0 && (
                    <span className="rounded-full bg-fuchsia-500/15 px-2 py-0.5 text-[10px] font-bold text-fuchsia-300">{unreadCount} nuevas</span>
                  )}
                </div>
                <div className="divide-y divide-white/[0.04] max-h-[400px] overflow-y-auto scrollbar-thin">
                  {notifications.length === 0 ? (
                    <div className="px-4 py-8 text-center text-xs text-white/25">Sin notificaciones</div>
                  ) : (
                    notifications.slice(0, 12).map((item) => (
                      <Link
                        key={item.id}
                        href={item.url}
                        className="flex items-start gap-3 px-4 py-3 hover:bg-white/[0.03] transition-colors"
                      >
                        <div className="mt-0.5 relative">
                          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/[0.04]">
                            <NotifIcon type={item.type} />
                          </div>
                          {!item.readAt && (
                            <span className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-fuchsia-400 border border-[#0a0b14]" />
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className={`text-[13px] truncate ${!item.readAt ? "text-white/85 font-medium" : "text-white/55"}`}>
                            {item.title}
                          </p>
                          <p className="text-[11px] text-white/30 truncate">{item.body}</p>
                          <p className="text-[10px] text-white/20 mt-0.5">{timeAgo(item.timestamp)}</p>
                        </div>
                        <ArrowRight className="h-3 w-3 shrink-0 text-white/15 mt-1.5" />
                      </Link>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}

/* ─── Sub-components ─── */

function KPICard({ icon: Icon, label, value, accent, badge }: {
  icon: any; label: string; value: number; accent: string; badge?: string;
}) {
  const colors: Record<string, { bg: string; text: string; icon: string }> = {
    fuchsia: { bg: "bg-fuchsia-500/10 border-fuchsia-500/15", text: "text-fuchsia-300", icon: "text-fuchsia-400/60" },
    amber: { bg: "bg-amber-500/10 border-amber-500/15", text: "text-amber-300", icon: "text-amber-400/60" },
    emerald: { bg: "bg-emerald-500/10 border-emerald-500/15", text: "text-emerald-300", icon: "text-emerald-400/60" },
    blue: { bg: "bg-blue-500/10 border-blue-500/15", text: "text-blue-300", icon: "text-blue-400/60" },
    red: { bg: "bg-red-500/10 border-red-500/15", text: "text-red-300", icon: "text-red-400/60" },
  };
  const c = colors[accent] || colors.fuchsia;

  return (
    <div className={`rounded-xl border ${c.bg} p-2.5 sm:p-4 ${value === 0 && badge ? "opacity-60" : ""}`}>
      <div className="flex items-center justify-between mb-1 sm:mb-2">
        <Icon className={`h-3.5 w-3.5 sm:h-4 sm:w-4 ${c.icon}`} />
        {badge && value > 0 && (
          <span className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold ${c.text} bg-white/[0.06]`}>{badge}</span>
        )}
      </div>
      <p className="text-lg sm:text-2xl font-bold leading-tight">{value}</p>
      <p className="text-[10.5px] sm:text-[11px] text-white/40 mt-0.5 leading-tight">{label}</p>
    </div>
  );
}

function QuickAction({ href, icon: Icon, label, desc, accent }: {
  href: string; icon: any; label: string; desc: string; accent: string;
}) {
  const accents: Record<string, string> = {
    fuchsia: "hover:border-fuchsia-500/20 group-hover:text-fuchsia-400",
    amber: "hover:border-amber-500/20 group-hover:text-amber-400",
    violet: "hover:border-violet-500/20 group-hover:text-violet-400",
    emerald: "hover:border-emerald-500/20 group-hover:text-emerald-400",
    blue: "hover:border-blue-500/20 group-hover:text-blue-400",
    pink: "hover:border-pink-500/20 group-hover:text-pink-400",
    cyan: "hover:border-cyan-500/20 group-hover:text-cyan-400",
  };

  return (
    <Link
      href={href}
      className={`group flex items-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-3 transition-all hover:bg-white/[0.04] ${accents[accent] || ""}`}
    >
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/[0.04] group-hover:bg-white/[0.06] transition-colors">
        <Icon className={`h-4 w-4 text-white/30 ${accents[accent] || ""}`} />
      </div>
      <div className="min-w-0">
        <p className="text-[13px] font-medium text-white/80 group-hover:text-white transition-colors">{label}</p>
        <p className="text-[10px] text-white/30">{desc}</p>
      </div>
    </Link>
  );
}

function ActivityIcon({ type }: { type: string }) {
  if (type === "deposit_submitted") return <ArrowDownToLine className="h-3.5 w-3.5 text-emerald-400/60" />;
  if (type === "withdrawal_requested") return <ArrowUpFromLine className="h-3.5 w-3.5 text-blue-400/60" />;
  if (type === "profile_verification_requested") return <UserCheck className="h-3.5 w-3.5 text-amber-400/60" />;
  if (type === "content_reported") return <AlertTriangle className="h-3.5 w-3.5 text-red-400/60" />;
  return <Activity className="h-3.5 w-3.5 text-white/30" />;
}

function NotifIcon({ type }: { type: string }) {
  if (type === "deposit_submitted") return <CircleDollarSign className="h-3.5 w-3.5 text-emerald-400/60" />;
  if (type === "withdrawal_requested") return <CreditCard className="h-3.5 w-3.5 text-blue-400/60" />;
  if (type === "profile_verification_requested") return <BadgeCheck className="h-3.5 w-3.5 text-amber-400/60" />;
  if (type === "content_reported") return <Shield className="h-3.5 w-3.5 text-red-400/60" />;
  if (type === "deletion_requested") return <Trash2 className="h-3.5 w-3.5 text-red-400/60" />;
  return <Bell className="h-3.5 w-3.5 text-white/30" />;
}

function OverviewKPI({
  icon: Icon,
  label,
  value,
  sub,
  accent,
  money,
}: {
  icon: any;
  label: string;
  value: number;
  sub?: string;
  accent: string;
  money?: boolean;
}) {
  const colors: Record<string, { bg: string; text: string; icon: string }> = {
    fuchsia: { bg: "border-fuchsia-500/15 bg-fuchsia-500/[0.06]", text: "text-fuchsia-200", icon: "text-fuchsia-400/70" },
    violet: { bg: "border-violet-500/15 bg-violet-500/[0.06]", text: "text-violet-200", icon: "text-violet-400/70" },
    blue: { bg: "border-blue-500/15 bg-blue-500/[0.06]", text: "text-blue-200", icon: "text-blue-400/70" },
    emerald: { bg: "border-emerald-500/15 bg-emerald-500/[0.06]", text: "text-emerald-200", icon: "text-emerald-400/70" },
    amber: { bg: "border-amber-500/15 bg-amber-500/[0.06]", text: "text-amber-200", icon: "text-amber-400/70" },
    cyan: { bg: "border-cyan-500/15 bg-cyan-500/[0.06]", text: "text-cyan-200", icon: "text-cyan-400/70" },
    red: { bg: "border-red-500/15 bg-red-500/[0.06]", text: "text-red-200", icon: "text-red-400/70" },
  };
  const c = colors[accent] || colors.fuchsia;
  const display = money
    ? `$${(value || 0).toLocaleString("es-CL")}`
    : (value || 0).toLocaleString("es-CL");
  return (
    <div className={`rounded-xl border ${c.bg} p-3 sm:p-4`}>
      <Icon className={`h-4 w-4 ${c.icon} mb-2`} />
      <p className={`text-xl sm:text-2xl font-bold tabular-nums ${c.text}`}>{display}</p>
      <p className="text-[11px] text-white/45 mt-0.5 truncate">{label}</p>
      {sub && <p className="text-[10px] text-white/30 mt-0.5 truncate">{sub}</p>}
    </div>
  );
}

function MiniMetric({
  icon: Icon,
  label,
  value,
  sub,
  delta,
  color,
}: {
  icon: any;
  label: string;
  value: number;
  sub?: string;
  delta?: number | null;
  color: string;
}) {
  const colorMap: Record<string, string> = {
    blue: "text-blue-400/70",
    fuchsia: "text-fuchsia-400/70",
    violet: "text-violet-400/70",
    pink: "text-pink-400/70",
    emerald: "text-emerald-400/70",
    amber: "text-amber-400/70",
  };
  const showDelta = typeof delta === "number" && Number.isFinite(delta);
  const deltaPositive = (delta || 0) >= 0;
  return (
    <div className="flex flex-col gap-1 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-3">
      <div className="flex items-center gap-2">
        <Icon className={`h-3.5 w-3.5 ${colorMap[color] || "text-white/30"}`} />
        <span className="text-[11px] text-white/45 truncate">{label}</span>
      </div>
      <div className="flex items-end justify-between gap-2">
        <span className="text-lg font-bold tabular-nums">{value.toLocaleString("es-CL")}</span>
        {showDelta && (
          <span
            className={`flex items-center gap-0.5 text-[10px] font-semibold ${
              deltaPositive ? "text-emerald-300" : "text-red-300"
            }`}
          >
            {deltaPositive ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
            {Math.round(Math.abs(delta!))}%
          </span>
        )}
      </div>
      {sub && <p className="text-[10px] text-white/30 truncate">{sub}</p>}
    </div>
  );
}

function RankCard({
  title,
  icon: Icon,
  rows,
  emptyText,
}: {
  title: string;
  icon: any;
  rows: { label: string; sub?: string; value: string }[];
  emptyText: string;
}) {
  return (
    <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] overflow-hidden">
      <div className="flex items-center gap-2 border-b border-white/[0.06] px-4 py-3">
        <Icon className="h-3.5 w-3.5 text-fuchsia-400/60" />
        <h3 className="text-sm font-semibold">{title}</h3>
      </div>
      {rows.length === 0 ? (
        <div className="px-4 py-8 text-center text-xs text-white/30">{emptyText}</div>
      ) : (
        <ul className="divide-y divide-white/[0.04]">
          {rows.map((row, idx) => (
            <li key={`${row.label}-${idx}`} className="flex items-center gap-3 px-4 py-2.5">
              <span className="w-5 text-center text-[11px] font-semibold text-white/30 tabular-nums">{idx + 1}</span>
              <div className="flex-1 min-w-0">
                <p className="text-[13px] text-white/80 truncate">{row.label}</p>
                {row.sub && <p className="text-[10px] text-white/30 truncate">{row.sub}</p>}
              </div>
              <span className="text-xs font-semibold text-white/70 tabular-nums">{row.value}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function formatDelta(pct: number | null | undefined, suffix: string): string {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return "vs ayer: —";
  const rounded = Math.round(pct);
  return `${rounded >= 0 ? "+" : ""}${rounded}% ${suffix}`;
}
