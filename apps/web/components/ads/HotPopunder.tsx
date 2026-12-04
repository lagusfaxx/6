"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import useAdZone from "./useAdZone";
import { useDiscreet } from "../DiscreetProvider";

/**
 * Popunder de ExoClick para la sección Hot: uno cada 2 toques en videos o
 * fotos (elementos marcados con `data-pop`).
 *
 * Se usa el código "Remote Script" de la zona (variables ad_* +
 * a.pemsrv.com/popunder1000.js) con disparo por clase (ad_trigger_method = 2,
 * clase "uz-pop-go", igual que en el panel de ExoClick).
 *
 * ExoClick revisa la clase al PRESIONAR (mousedown en computador, touchend en
 * teléfono), antes del clic. Por eso la clase se pone en `pointerdown`, que
 * ocurre antes que ambos, sólo si ese toque es el 2.º, 4.º…; el conteo se
 * confirma con el clic (un deslizamiento sin clic no cuenta) y la clase se
 * quita apenas termina. Siempre es un toque real de la persona.
 *
 * El tope de ExoClick queda encendido pero holgado: sin tope, su código abre
 * un solo popunder por carga de página, y como Hot navega sin recargar sería
 * uno por visita.
 *
 * No corre en modo discreto (abre pestañas) ni para profesionales con sesión.
 *
 * Con `whatsapp` vigila en cambio los botones de WhatsApp de los perfiles
 * (enlaces a wa.me) en todo el sitio: WhatsApp se abre igual y el anuncio
 * queda en la pestaña de atrás, como en Hot. Como esos enlaces abren en
 * pestaña nueva (target=_blank) y el navegador deja abrir una sola ventana
 * por toque, en el toque marcado se quita el target mientras dura: así se
 * comporta como un video de Hot (WhatsApp en esta pestaña, el anuncio en la
 * otra) y no se pierde el contacto. Uno cada WA_GAP_MS por persona; el script
 * se carga sólo en páginas que tienen un botón de WhatsApp.
 */

const TRIGGER_CLASS = "uz-pop-go";
const EVERY = 2;
const COUNT_KEY = "uz:popClicks";
const SCRIPT_SRC = process.env.NEXT_PUBLIC_EXO_POPUNDER_SRC || "https://a.pemsrv.com/popunder1000.js";
/** Tope de seguridad de ExoClick: como máximo 4 por hora y persona. */
const CAP_COUNT = 4;
const CAP_PERIOD_MIN = 60;

const WA_SELECTOR = 'a[href^="https://wa.me/"], a[href^="https://api.whatsapp.com/"]';
const WA_LAST_KEY = "uz:popWaAt";
const WA_GAP_MS = 20 * 60 * 1000;

let scriptLoaded = false;

function loadScript(zoneId: string) {
  if (scriptLoaded || typeof document === "undefined") return;
  scriptLoaded = true;
  Object.assign(window as unknown as Record<string, unknown>, {
    ad_idzone: zoneId,
    ad_popup_fallback: false,
    ad_popup_force: false,
    ad_chrome_enabled: true,
    ad_new_tab: false,
    ad_frequency_period: CAP_PERIOD_MIN,
    ad_frequency_count: CAP_COUNT,
    ad_trigger_method: 2,
    ad_trigger_class: TRIGGER_CLASS,
    ad_trigger_delay: 0,
    ad_capping_enabled: true,
  });
  const s = document.createElement("script");
  s.async = true;
  s.type = "application/javascript";
  s.src = SCRIPT_SRC;
  document.body.appendChild(s);
}

function readCount(): number {
  try {
    return Number(sessionStorage.getItem(COUNT_KEY) || "0");
  } catch {
    return 0;
  }
}

function writeCount(n: number) {
  try {
    sessionStorage.setItem(COUNT_KEY, String(n));
  } catch {
    /* sin almacenamiento: se cuenta igual en memoria del toque */
  }
}

function waDue(): boolean {
  try {
    return Date.now() - Number(localStorage.getItem(WA_LAST_KEY) || "0") > WA_GAP_MS;
  } catch {
    return false;
  }
}

function waMark() {
  try {
    localStorage.setItem(WA_LAST_KEY, String(Date.now()));
  } catch {
    /* sin almacenamiento: waDue() da false y no se vuelve a marcar */
  }
}

type Pending = { el: Element; marked: boolean; timer: number; target: string | null };

export default function HotPopunder({ whatsapp = false }: { whatsapp?: boolean }) {
  const { zoneId } = useAdZone("popunder");
  const { discreet } = useDiscreet();
  const pathname = usePathname() || "/";

  useEffect(() => {
    if (!zoneId || discreet) return;
    if (whatsapp && pathname.startsWith("/admin")) return;
    const selector = whatsapp ? WA_SELECTOR : "[data-pop]";

    let pending: Pending | null = null;
    const unmark = (p: Pending) => {
      if (!p.marked) return;
      p.el.classList.remove(TRIGGER_CLASS);
      if (p.target !== null) p.el.setAttribute("target", p.target);
    };
    const clear = () => {
      if (!pending) return;
      window.clearTimeout(pending.timer);
      unmark(pending);
      pending = null;
    };

    // Antes que ExoClick: se registran en window, fase de captura, y antes de
    // cargar su script (los oyentes corren en orden de registro).
    const onPointerDown = (e: PointerEvent) => {
      clear();
      const el = (e.target as Element | null)?.closest?.(selector);
      if (!el) return;
      if (whatsapp && !scriptLoaded) {
        // Botón que apareció después (vista previa): sirve desde el próximo toque.
        loadScript(zoneId);
        return;
      }
      const marked = whatsapp ? waDue() : (readCount() + 1) % EVERY === 0;
      const target = marked && whatsapp ? el.getAttribute("target") : null;
      if (marked) {
        el.classList.add(TRIGGER_CLASS);
        if (target !== null) el.removeAttribute("target");
      }
      // Si el toque no termina en clic (deslizó la pantalla), se descarta.
      pending = { el, marked, timer: window.setTimeout(clear, 1500), target };
    };
    const onClick = (e: MouseEvent) => {
      if (!pending || !pending.el.contains(e.target as Node)) return;
      if (whatsapp) {
        if (pending.marked) waMark();
      } else writeCount(readCount() + 1);
      // Se quita cuando el clic terminó de recorrer la página.
      const done = pending;
      pending = null;
      window.clearTimeout(done.timer);
      window.setTimeout(() => unmark(done), 0);
    };

    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("click", onClick, true);
    // En Hot se carga de una; para WhatsApp, sólo si la página tiene el botón
    // (y después de la carga, para no frenarla).
    let check: number | undefined;
    if (!whatsapp) loadScript(zoneId);
    else check = window.setTimeout(() => document.querySelector(WA_SELECTOR) && loadScript(zoneId), 2500);
    return () => {
      clear();
      window.clearTimeout(check);
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("click", onClick, true);
    };
  }, [zoneId, discreet, whatsapp, pathname]);

  return null;
}
