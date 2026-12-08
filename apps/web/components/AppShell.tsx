"use client";

import React, { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import dynamic from "next/dynamic";
import Nav from "./Nav";
import TopHeader from "./TopHeader";
import Footer from "./Footer";
import LocationFilterProvider from "./LocationFilterProvider";
import BackButton from "./BackButton";
import { HOT_LANDINGS } from "../lib/hotLandings";

const HOT_LANDING_PATHS = HOT_LANDINGS.map((l) => `/${l.slug}`);

/** Páginas del panel que no traen su propio botón para volver al inicio del panel. */
const ADMIN_PAGES_WITHOUT_BACK = ["/admin/anuncios", "/admin/deposits", "/admin/marketplace", "/admin/pricing", "/admin/verifications", "/admin/withdrawals"];
import { ForumNotificationProvider } from "./ForumNotifications";
import { ChatNotificationProvider } from "./ChatNotifications";
import { usePageViewTracker } from "../hooks/useAnalytics";
import ScrollToTop from "./ScrollToTop";
import ProfileVisibilityReminder from "./ProfileVisibilityReminder";
import { AccountHoldScreen, isAccountHoldAllowedPath, useAccountHold } from "./AccountHold";
import { PlanLockLayout, PlanLockScreen, TrialChoiceNudge, isPlanLockAllowedPath, isTrialNudgeHiddenPath, usePlanLock } from "./PlanLock";

/* Lazy-load non-critical shell components to reduce initial main-thread work */
const PushNotificationsManager = dynamic(
  () => import("./PushNotificationsManager"),
  { ssr: false },
);
const PresenceHeartbeat = dynamic(
  () => import("./PresenceHeartbeat"),
  { ssr: false },
);

/**
 * Controla cuándo se muestra el chrome (Nav + layout).
 * Auth pages y dashboard/services (Creator Studio) son distraction-free.
 */
export default function AppShell({ children }: { children: React.ReactNode }) {
  usePageViewTracker();
  const pathname = usePathname() || "/";

  // Defer non-critical components until after first paint + idle time
  const [deferredReady, setDeferredReady] = useState(false);
  useEffect(() => {
    if (typeof requestIdleCallback === "function") {
      const id = requestIdleCallback(() => setDeferredReady(true), { timeout: 3000 });
      return () => cancelIdleCallback(id);
    }
    const timer = setTimeout(() => setDeferredReady(true), 2000);
    return () => clearTimeout(timer);
  }, []);

  // Profesional sin plan vigente: la app queda bloqueada y sólo puede pagar.
  const planLock = usePlanLock(pathname);
  // Retenida por riesgo (perfil sospechoso): manda sobre el bloqueo por plan.
  const accountHold = useAccountHold();

  const isAuthRoute =
    pathname === "/login" ||
    pathname === "/register" ||
    pathname === "/forgot-password";

  const isHome = pathname === "/";

  const isHotRoute =
    pathname === "/videos" ||
    pathname.startsWith("/videos/") ||
    pathname === "/fotos" ||
    pathname.startsWith("/fotos/") ||
    HOT_LANDING_PATHS.includes(pathname);

  // /cerca: mapa inmersivo a pantalla completa — sin paddings del main ni footer
  const isCercaRoute = pathname === "/cerca";

  /* Conversación abierta: en el teléfono tiene que ocupar la pantalla como
     cualquier app de mensajería. Dentro del main con paddings quedaba como un
     recuadro flotando en la página, con la lista de mensajes en una ventanita
     y el resto del sitio asomando alrededor. */
  const isChatThreadRoute = /^\/chats?\/[^/]+/.test(pathname);

  /* Secciones con barra propia (Explorar y los directorios): el botón de
     volver va dentro de esa barra, en el flujo. Flotando se apoyaba encima del
     título — en Explorar se comía la "E" — y en el escritorio caía sobre el
     borde izquierdo del contenido. */
  const SECTION_ROUTES = ["/services", "/escorts", "/hombres", "/masajistas", "/moteles", "/sexshop", "/contenido"];
  const hasOwnBackButton =
    SECTION_ROUTES.includes(pathname) ||
    /* /escorts/<etiqueta> es el mismo directorio con un filtro; el resto de
       las subrutas (una tienda, un perfil) son páginas de detalle y siguen con
       la flecha flotante. */
    pathname.startsWith("/escorts/") ||
    /* UZEED Videos trae su propia barra (logo, buscador y categorías). */
    pathname === "/videos" ||
    pathname.startsWith("/videos/") ||
    HOT_LANDING_PATHS.includes(pathname) ||
    pathname === "/fotos" ||
    pathname.startsWith("/fotos/") ||
    /* Moteles: las landings por comuna y las fichas traen su ruta de migas. */
    pathname.startsWith("/moteles/") ||
    pathname.startsWith("/motel/") ||
    /* Café con piernas: listado, comunas y fichas traen su ruta de migas. */
    pathname === "/cafe-con-piernas" ||
    pathname.startsWith("/cafe-con-piernas/") ||
    /* Landings para dueños de moteles: la flecha flotante tapaba la etiqueta. */
    ["/publicar-motel", "/reservas-online-motel", "/publicidad-para-moteles", "/publicidad"].includes(pathname) ||
    /* Publicidad: crear y panel traen su propio enlace para volver. */
    pathname.startsWith("/publicidad/") ||
    /* /pago trae su propio "Volver a mi cuenta". */
    pathname === "/pago" ||
    pathname.startsWith("/pago/");

  /* Fichas con foto grande arriba: ahí la flecha flota sobre la foto, como en
     cualquier app. En el resto de las páginas flotando tapaba la primera letra
     del título ("Membresía", "Foro", "Volver a mi cuenta"), así que va en su
     propia fila arriba del contenido. */
  const hasProfileContactBar = /^\/(escort|masajista|profesional)\/[^/]+/.test(pathname);
  const floatsBackOverHero = /^\/(escort|masajista|profesional|establecimiento|sexshop|tienda)\/[^/]+/.test(pathname);
  const showBack = !isHome && !isCercaRoute && !isChatThreadRoute && !hasOwnBackButton;

  // Dashboard routes: hide main header/nav so the Creator Studio has its own layout
  const isDashboardRoute = pathname.startsWith("/dashboard");

  // U-Mate: has its own layout, no UZEED chrome
  const isUmateRoute = pathname.startsWith("/umate");

  // iOS Safari: evita "auto text sizing" que agranda botones/textos
  const iosTextSizeFix: React.CSSProperties = {
    WebkitTextSizeAdjust: "100%",
  };

  /* Perfil nuevo sin elegir su prueba: usa la app normal, pero en cada
     pantalla que visita aparece el aviso para elegirla (menos en /pago, que
     es donde se elige con tarjeta). */
  const trialNudge =
    planLock.access?.needsTrialChoice && !isAuthRoute && !isTrialNudgeHiddenPath(pathname) ? (
      <TrialChoiceNudge access={planLock.access} pathname={pathname} onChosen={planLock.refresh} />
    ) : null;

  // Cuenta retenida por actividad sospechosa: sólo puede verificarse.
  if (accountHold && !isAuthRoute && !isAccountHoldAllowedPath(pathname)) {
    return (
      <div style={iosTextSizeFix}>
        <ScrollToTop />
        <AccountHoldScreen />
      </div>
    );
  }

  if (planLock.blocked && !planLock.access?.needsTrialChoice && !isAuthRoute) {
    return (
      <div style={iosTextSizeFix}>
        <ScrollToTop />
        {isPlanLockAllowedPath(pathname) ? (
          <PlanLockLayout access={planLock.access}>{children}</PlanLockLayout>
        ) : (
          <PlanLockScreen access={planLock.access} />
        )}
      </div>
    );
  }

  if (isAuthRoute) {
    return (
      <div
        style={iosTextSizeFix}
        /* /register: en el teléfono arriba y con poco margen; el registro de
           profesionales tiene varios pasos y centrado verticalmente saltaba
           de posición en cada uno. */
        className={`min-h-[100svh] w-full px-4 ${pathname === "/register" ? "pt-4 pb-0 sm:py-10" : "py-10"}`}
      >
        <ScrollToTop />
        <div
          className={`mx-auto flex max-w-md ${
            pathname === "/register"
              ? "min-h-[calc(100svh-1rem)] items-start sm:min-h-[calc(100svh-5rem)] sm:items-center"
              : "min-h-[calc(100svh-5rem)] items-center"
          }`}
        >
          <div className="w-full">{children}</div>
        </div>
      </div>
    );
  }

  // U-Mate: own layout, no UZEED chrome
  if (isUmateRoute) {
    return (
      <div style={iosTextSizeFix} className="min-h-[100svh] w-full text-white">
        <ScrollToTop />
        {deferredReady && <PushNotificationsManager />}
        {deferredReady && <PresenceHeartbeat />}
        {children}
        {trialNudge}
      </div>
    );
  }

  /* Panel de administración: pantalla propia, sin la cabecera, la barra de
     abajo ni el botón flotante del sitio (en el teléfono tapaban el título y
     el contenido). Las pocas páginas del panel sin botón propio para volver
     reciben una barra mínima "← Panel". */
  if (pathname.startsWith("/admin")) {
    const needsBar = pathname !== "/admin" && ADMIN_PAGES_WITHOUT_BACK.some((p) => pathname === p || pathname.startsWith(`${p}/`));
    return (
      <div style={iosTextSizeFix} className="min-h-[100svh] w-full bg-[#0a0b14] text-white">
        <ScrollToTop />
        {needsBar && (
          <div className="sticky top-0 z-30 flex h-11 items-center border-b border-white/[0.06] bg-[#0a0b14]/90 px-3 backdrop-blur-xl">
            <Link href="/admin" className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm text-white/70 hover:bg-white/[0.06]">
              <ArrowLeft className="h-4 w-4" /> Panel
            </Link>
          </div>
        )}
        {children}
      </div>
    );
  }

  // Dashboard: minimal chrome, no header/nav, just the page content
  if (isDashboardRoute) {
    return (
      <LocationFilterProvider>
        <div
          style={iosTextSizeFix}
          className="min-h-[100svh] w-full bg-transparent text-white"
        >
          <ScrollToTop />
          {deferredReady && <PushNotificationsManager />}
          {deferredReady && <PresenceHeartbeat />}
          <main className="min-h-[100svh]">
            {children}
          </main>
          {trialNudge}
        </div>
      </LocationFilterProvider>
    );
  }

  /* UZEED Hot (videos, fotos y sus landings): marco propio. Sin la barra
     superior ni el menú lateral de UZEED; la cabecera de Hot ocupa todo el
     ancho (la dibuja cada página). En el teléfono queda la barra de abajo
     para volver al resto del sitio. */
  if (isHotRoute) {
    return (
      <LocationFilterProvider>
        <ForumNotificationProvider>
          <ChatNotificationProvider>
            <div style={iosTextSizeFix} className="min-h-[100svh] w-full bg-[#050508] text-white">
              <Nav hideSidebar />
              <ScrollToTop />
              {deferredReady && <PushNotificationsManager />}
              {deferredReady && <PresenceHeartbeat />}
              <main className="pb-[calc(5rem+env(safe-area-inset-bottom))] md:pb-0">{children}</main>
              <Footer />
              {trialNudge}
            </div>
          </ChatNotificationProvider>
        </ForumNotificationProvider>
      </LocationFilterProvider>
    );
  }

  return (
    <LocationFilterProvider>
      <ForumNotificationProvider>
        <ChatNotificationProvider>
        <div
          style={iosTextSizeFix}
          className="flex min-h-[100svh] w-full bg-transparent text-white"
        >
          <Nav />

          <div className="relative min-w-0 flex-1">
            <ScrollToTop />
            <TopHeader />
            {deferredReady && <PushNotificationsManager />}
            {deferredReady && <PresenceHeartbeat />}
            {/* La conversación y las secciones tienen su propia flecha. */}
            {showBack && floatsBackOverHero && <BackButton />}
            {/* Reduced pt since we removed the category chips row from mobile header */}
            <main
              className={
                isCercaRoute
                  ? "flex-1 pt-[76px] md:pt-[90px]"
                  : isChatThreadRoute
                    ? /* Sin padding horizontal ni inferior: la conversación se
                         encarga de su propio alto y del hueco de la barra. */
                      "flex-1 pt-[76px] md:px-4 md:pt-[90px] md:pb-6"
                    : "flex-1 px-4 pt-[76px] pb-[calc(6rem+env(safe-area-inset-bottom))] md:pt-[90px] md:pb-6"
              }
            >
              {/* La ficha a medias ya no esconde el perfil, pero sí lo deja
                  fuera de filtros y búsquedas: esto lo recuerda. */}
              {!isCercaRoute && !isChatThreadRoute && <ProfileVisibilityReminder />}
              {showBack && !floatsBackOverHero && (
                <div className="mx-auto mb-2 w-full max-w-6xl pt-1">
                  <BackButton inline />
                </div>
              )}
              {children}
            </main>
            {/* En la ficha, el hueco para la barra fija de contacto (móvil) va
                al final de la página: antes estaba dentro de la ficha y dejaba
                un espacio vacío grande antes de "Más escorts en la zona". */}
            {!isCercaRoute && !isChatThreadRoute && (
              <div className={hasProfileContactBar ? "pb-32 md:pb-0" : undefined}>
                <Footer />
              </div>
            )}
          </div>
          {trialNudge}
        </div>
        </ChatNotificationProvider>
      </ForumNotificationProvider>
    </LocationFilterProvider>
  );
}
