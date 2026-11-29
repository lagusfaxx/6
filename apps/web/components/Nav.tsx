"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Heart,
  Home,
  MessageCircle,
  MessageSquare,
  MapPin,
  User,
  Hotel,
  Camera,
  LayoutDashboard,
  Edit3,
  Wallet,
  ShoppingBag,
  Radio,
  HelpCircle,
  ShieldCheck,
  Flame,
} from "lucide-react";
import useMe from "../hooks/useMe";
import { HOT_LANDINGS } from "../lib/hotLandings";
import { canOpenAdmin, isTeamStaff } from "../lib/adminAccess";
import { useForumNotifications } from "./ForumNotifications";
import { useChatNotifications } from "./ChatNotifications";
import { LiveCountBadge } from "./navigation/LiveCountBadge";

/** /videos y /fotos son la misma sección (Hot): el botón queda marcado en ambas. */
function isNavActive(href: string, pathname: string): boolean {
  if (href === "/") return pathname === "/";
  if (href === "/videos") {
    return pathname.startsWith("/videos") || pathname.startsWith("/fotos") || HOT_LANDINGS.some((l) => pathname === `/${l.slug}`);
  }
  return pathname.startsWith(href);
}

type NavItem = {
  href: string;
  label: string;
  icon: typeof Home;
  protected: boolean;
};

/* Pasa por /live: anuncio de 5 s y después las cámaras de live.uzeed.cl. */
const LIVE_EXTERNAL_URL = "/live";

const clientItems: NavItem[] = [
  { href: "/", label: "Inicio", icon: Home, protected: false },
  { href: "/cerca", label: "Cerca tuyo", icon: MapPin, protected: false },
  { href: "/contenido", label: "Contenido", icon: Camera, protected: false },
  { href: "/videos", label: "Hot", icon: Flame, protected: false },
  { href: LIVE_EXTERNAL_URL, label: "En Vivo", icon: Radio, protected: false },
  { href: "/favoritos", label: "Favoritos", icon: Heart, protected: true },
  { href: "/chats", label: "Chat", icon: MessageCircle, protected: true },
  { href: "/foro", label: "Foro", icon: MessageSquare, protected: false },
  { href: "/cuenta", label: "Cuenta", icon: User, protected: false },
];

const motelItems: NavItem[] = [
  { href: "/dashboard/motel", label: "Mi local", icon: Hotel, protected: true },
  { href: "/chats", label: "Chat", icon: MessageCircle, protected: true },
  { href: "/cuenta", label: "Cuenta", icon: User, protected: true },
];

/* Barra inferior: 6 botones. Para que entren cómodos en 360 px el activo se
   marca con una línea arriba (no con un recuadro que ocupa ancho) y las
   etiquetas no se cortan en dos líneas. */
const mobileClientItems: NavItem[] = [
  { href: "/", label: "Inicio", icon: Home, protected: false },
  { href: LIVE_EXTERNAL_URL, label: "En Vivo", icon: Radio, protected: false },
  /* Hot (videos + fotos) al centro: la mayoría llega por teléfono y es la
     sección con más contenido para navegar sin cuenta. */
  { href: "/videos", label: "Hot", icon: Flame, protected: false },
  { href: "/cerca", label: "Cerca", icon: MapPin, protected: false },
  { href: "/chats", label: "Chat", icon: MessageCircle, protected: true },
  { href: "/cuenta", label: "Cuenta", icon: User, protected: false },
];

/* Tiendas: el panel (productos y pedidos) tiene que estar a un toque. */
const mobileShopItems: NavItem[] = [
  { href: "/", label: "Inicio", icon: Home, protected: false },
  { href: "/dashboard/shop", label: "Mi tienda", icon: LayoutDashboard, protected: true },
  { href: "/chats", label: "Chat", icon: MessageCircle, protected: true },
  { href: "/cuenta", label: "Cuenta", icon: User, protected: true },
];

export default function Nav({ hideSidebar = false }: { hideSidebar?: boolean } = {}) {
  const pathname = usePathname() || "/";
  const { me } = useMe();
  const isAuthed = Boolean(me?.user?.id);
  const { badgeCount } = useForumNotifications();
  const { unreadCount: chatUnread } = useChatNotifications();

  const role = String(me?.user?.role || "").toUpperCase();
  const ptype = String(me?.user?.profileType || "").toUpperCase();
  const isMotelProfile = ptype === "ESTABLISHMENT" || role === "MOTEL" || role === "MOTEL_OWNER";
  const isProfessional = ptype === "PROFESSIONAL";
  const isShop = ptype === "SHOP";
  const hasProfile = isProfessional || isShop;

  /* Datos que le faltan a la ficha para aparecer en más búsquedas. En "Editar
     perfil" va el número: es la pista que queda visible mientras navega. */
  const completion = me?.user?.profileCompletion;
  const missingCount =
    completion && !completion.complete ? completion.missing.length : 0;

  /* Desktop sidebar items */
  const sidebarItems: NavItem[] = isMotelProfile
    ? motelItems
    : clientItems;

  /* El panel: los administradores y las cuentas de equipo necesitan una
     puerta visible. Sin esto había que escribir /admin a mano. */
  const canSeeAdminPanel = canOpenAdmin(me?.user);
  const adminPanelLabel = isTeamStaff(me?.user) ? "Panel de equipo" : "Administración";

  /* Professional extra items for sidebar */
  const profileItems: NavItem[] = isShop
    ? [
        { href: "/dashboard/shop", label: "Mi tienda", icon: LayoutDashboard, protected: true },
        { href: "/wallet", label: "Billetera", icon: Wallet, protected: true },
      ]
    : hasProfile
    ? [
        { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, protected: true },
        { href: "/dashboard/services", label: "Editar perfil", icon: Edit3, protected: true },
        ...(isProfessional ? [
          { href: "/dashboard/stories?nueva=1", label: "Subir historia", icon: Camera, protected: true },
          /* Packs de fotos y videos: salen en /contenido. Antes se llegaba
             por el Marketplace del menú, que ya no está. */
          { href: "/marketplace/vender", label: "Mis packs", icon: ShoppingBag, protected: true },
        ] : []),
        { href: "/wallet", label: "Billetera", icon: Wallet, protected: true },
      ]
    : isAuthed
      ? [{ href: "/wallet", label: "Billetera", icon: Wallet, protected: true }]
      : [];

  /* Mobile bottom items */
  const mobileItems: NavItem[] = isMotelProfile ? motelItems : isShop ? mobileShopItems : mobileClientItems;

  return (
    <>
      {/* ── Desktop Sidebar ── (en Hot no va: la sección tiene su propio marco) */}
      <aside className={`${hideSidebar ? "hidden" : "hidden md:flex"} h-screen sticky top-0 w-[240px] shrink-0 flex-col border-r border-white/[0.07] bg-[#08090f]/80 backdrop-blur-2xl`}>
        {/* Subtle gradient glow at top */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-fuchsia-500/[0.04] to-transparent" />

        <div className="px-5 py-4" />
        <nav className="relative flex-1 px-3 space-y-1">
          {/* Main navigation */}
          <div className="space-y-0.5">
            {sidebarItems.map((item) => {
              const isExternal = item.href.startsWith("http");
              const active = isExternal ? false : isNavActive(item.href, pathname);
              const Icon = item.icon;
              const isLive = item.label === "En Vivo";
              const href = item.protected && !isAuthed && !isExternal
                ? `/login?next=${encodeURIComponent(item.href)}`
                : item.href;
              const className = `group relative flex items-center gap-3 rounded-2xl px-4 py-3 text-sm font-medium transition-all duration-200 ${
                active
                  ? "bg-gradient-to-r from-fuchsia-500/[0.12] to-violet-500/[0.06] border border-fuchsia-500/20 text-fuchsia-200 shadow-[0_0_20px_rgba(217,70,239,0.08)]"
                  : "text-white/70 hover:bg-white/[0.04] hover:text-white/90"
              }`;
              const inner = (
                <>
                  <Icon className={`h-4 w-4 transition-colors ${active ? "text-fuchsia-400" : "group-hover:text-fuchsia-400/60"}`} />
                  {item.label}
                  {isLive && <LiveCountBadge variant="inline" />}
                  {item.href === "/foro" && badgeCount > 0 && (
                    <span className="ml-auto min-w-[18px] rounded-full bg-fuchsia-500 px-1.5 py-0.5 text-center text-[10px] font-semibold leading-none text-white shadow-[0_0_8px_rgba(217,70,239,0.5)]">
                      {badgeCount > 9 ? "9+" : badgeCount}
                    </span>
                  )}
                  {item.href === "/chats" && chatUnread > 0 && (
                    <span className="ml-auto min-w-[18px] rounded-full bg-fuchsia-500 px-1.5 py-0.5 text-center text-[10px] font-semibold leading-none text-white shadow-[0_0_8px_rgba(217,70,239,0.5)]">
                      {chatUnread > 9 ? "9+" : chatUnread}
                    </span>
                  )}
                </>
              );
              return isExternal ? (
                <a key={item.href} href={href} className={className}>
                  {inner}
                </a>
              ) : (
                <Link key={item.href} href={href} className={className}>
                  {inner}
                </Link>
              );
            })}
          </div>

          {/* Profile section */}
          {profileItems.length > 0 && (
            <div className="pt-3 mt-3 border-t border-white/[0.06]">
              <p className="px-4 mb-2 text-[10px] font-semibold uppercase tracking-wider text-white/25">
                {hasProfile ? "Mi perfil" : "Mi cuenta"}
              </p>
              {profileItems.map((item) => {
                const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                const Icon = item.icon;
                const href = item.protected && !isAuthed
                  ? `/login?next=${encodeURIComponent(item.href)}`
                  : item.href;
                return (
                  <Link
                    key={item.href}
                    href={href}
                    className={`group flex items-center gap-3 rounded-2xl px-4 py-2.5 text-sm font-medium transition-all duration-200 ${
                      active
                        ? "bg-gradient-to-r from-fuchsia-500/[0.12] to-violet-500/[0.06] border border-fuchsia-500/20 text-fuchsia-200 shadow-[0_0_20px_rgba(217,70,239,0.08)]"
                        : "text-white/60 hover:bg-white/[0.04] hover:text-white/80"
                    }`}
                  >
                    <Icon className={`h-4 w-4 transition-colors ${active ? "text-fuchsia-400" : "group-hover:text-fuchsia-400/60"}`} />
                    {item.label}
                    {item.href === "/dashboard/services" && missingCount > 0 && (
                      <span
                        title={`${missingCount} datos para ganar visibilidad`}
                        className="ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-fuchsia-500/20 px-1.5 text-[10px] font-bold text-fuchsia-300"
                      >
                        {missingCount}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          )}

          {/* Panel: administración y cuentas de equipo */}
          {canSeeAdminPanel && (
            <div className="pt-3 mt-3 border-t border-white/[0.06]">
              <p className="px-4 mb-2 text-[10px] font-semibold uppercase tracking-wider text-white/25">
                Panel
              </p>
              <Link
                href="/admin"
                className={`group flex items-center gap-3 rounded-2xl px-4 py-2.5 text-sm font-medium transition-all duration-200 ${
                  pathname === "/admin" || pathname.startsWith("/admin/")
                    ? "bg-gradient-to-r from-cyan-500/[0.14] to-sky-500/[0.06] border border-cyan-500/25 text-cyan-200"
                    : "text-white/60 hover:bg-white/[0.04] hover:text-white/80"
                }`}
              >
                <ShieldCheck
                  className={`h-4 w-4 transition-colors ${
                    pathname === "/admin" || pathname.startsWith("/admin/")
                      ? "text-cyan-300"
                      : "text-cyan-400/60 group-hover:text-cyan-300"
                  }`}
                />
                {adminPanelLabel}
              </Link>
            </div>
          )}

          {/* Soporte section */}
          <div className="pt-3 mt-3 border-t border-white/[0.06]">
            <p className="px-4 mb-2 text-[10px] font-semibold uppercase tracking-wider text-white/25">
              Soporte
            </p>
            <Link
              href="/ayuda"
              className={`group flex items-center gap-3 rounded-2xl px-4 py-2.5 text-sm font-medium transition-all duration-200 ${
                pathname === "/ayuda" || pathname.startsWith("/ayuda/")
                  ? "bg-gradient-to-r from-fuchsia-500/[0.12] to-violet-500/[0.06] border border-fuchsia-500/20 text-fuchsia-200 shadow-[0_0_20px_rgba(217,70,239,0.08)]"
                  : "text-white/60 hover:bg-white/[0.04] hover:text-white/80"
              }`}
            >
              <HelpCircle
                className={`h-4 w-4 transition-colors ${
                  pathname === "/ayuda" || pathname.startsWith("/ayuda/")
                    ? "text-fuchsia-400"
                    : "group-hover:text-fuchsia-400/60"
                }`}
              />
              Ayuda
            </Link>
          </div>
        </nav>

        {/* Sidebar footer with subtle branding */}
        <div className="border-t border-white/[0.05] p-4">
          <div className="flex items-center gap-2 text-[11px] text-white/25">
            <div className="h-px flex-1 bg-gradient-to-r from-transparent via-fuchsia-500/20 to-transparent" />
            <span className="font-medium tracking-wide">UZEED</span>
            <div className="h-px flex-1 bg-gradient-to-r from-transparent via-fuchsia-500/20 to-transparent" />
          </div>
        </div>
      </aside>

      {/* ── Mobile Bottom Bar ── */}
      <div
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-white/[0.08] bg-[#08090f]/95 backdrop-blur-2xl"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        {/* Top glow line */}
        <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-fuchsia-500/25 to-transparent" />

        <div
          className="mx-auto grid max-w-[560px] px-0.5"
          style={{ gridTemplateColumns: `repeat(${mobileItems.length}, minmax(0, 1fr))` }}
        >
          {mobileItems.map((item) => {
            const isExternal = item.href.startsWith("http");
            const active = isExternal ? false : isNavActive(item.href, pathname);
            const Icon = item.icon;
            const isLive = item.label === "En Vivo";
            const href = item.protected && !isAuthed && !isExternal
              ? `/login?next=${encodeURIComponent(item.href)}`
              : item.href;
            const isVideos = item.href === "/videos";
            const inner = (
              <>
                {/* Indicador del activo: línea arriba, no ocupa ancho. */}
                <span
                  aria-hidden
                  className={`absolute inset-x-3 top-0 h-[2px] rounded-full bg-gradient-to-r from-fuchsia-500 to-violet-500 transition-opacity ${active ? "opacity-100" : "opacity-0"}`}
                />
                <div
                  className={`relative flex h-8 w-8 items-center justify-center rounded-full transition-all duration-200 ${
                    isVideos
                      ? active
                        ? "bg-gradient-to-br from-fuchsia-500 to-violet-600 shadow-[0_0_14px_rgba(217,70,239,0.45)]"
                        : "bg-gradient-to-br from-fuchsia-500/25 to-violet-600/25"
                      : active
                        ? "bg-fuchsia-500/15"
                        : ""
                  }`}
                >
                  <Icon className={`h-[19px] w-[19px] transition-colors ${isVideos ? "text-white" : active ? "text-fuchsia-400" : "text-white/50"}`} />
                  {isLive && <LiveCountBadge variant="dot" />}
                  {item.href === "/chats" && chatUnread > 0 && (
                    <span className="absolute -right-1 -top-1 min-w-[16px] rounded-full bg-fuchsia-500 px-1 py-[1px] text-center text-[9px] font-bold leading-none text-white shadow-[0_0_8px_rgba(217,70,239,0.6)]">
                      {chatUnread > 9 ? "9+" : chatUnread}
                    </span>
                  )}
                </div>
                <span className={`max-w-full truncate whitespace-nowrap leading-tight transition-colors ${active ? "font-semibold text-fuchsia-300" : isVideos ? "font-medium text-white/80" : "text-white/50"}`}>
                  {item.label}
                </span>
              </>
            );
            const className = "relative flex min-w-0 flex-col items-center gap-0.5 pb-1.5 pt-2 text-[10px] tracking-tight transition-all duration-200 active:scale-95";
            return isExternal ? (
              <a key={item.href} href={href} className={className}>
                {inner}
              </a>
            ) : (
              <Link key={item.href} href={href} className={className}>
                {inner}
              </Link>
            );
          })}
        </div>
      </div>
    </>
  );
}
