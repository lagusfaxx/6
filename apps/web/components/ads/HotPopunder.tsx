"use client";

import { useEffect } from "react";
import useAdZone from "./useAdZone";
import { useDiscreet } from "../DiscreetProvider";

/**
 * Popunder de ExoClick: uno cada 2 toques en los elementos marcados con
 * `data-pop` (videos y fotos de Hot, tarjetas de perfil de los listados).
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
 */

const TRIGGER_CLASS = "uz-pop-go";
const EVERY = 2;
const COUNT_KEY = "uz:popClicks";
const SCRIPT_SRC = process.env.NEXT_PUBLIC_EXO_POPUNDER_SRC || "https://a.pemsrv.com/popunder1000.js";
/** Tope de seguridad de ExoClick: como máximo 4 por hora y persona. */
const CAP_COUNT = 4;
const CAP_PERIOD_MIN = 60;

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

export default function HotPopunder() {
  const { zoneId } = useAdZone("popunder");
  const { discreet } = useDiscreet();

  useEffect(() => {
    if (!zoneId || discreet) return;

    let pending: { el: Element; marked: boolean; timer: number } | null = null;
    const clear = () => {
      if (!pending) return;
      window.clearTimeout(pending.timer);
      if (pending.marked) pending.el.classList.remove(TRIGGER_CLASS);
      pending = null;
    };

    // Antes que ExoClick: se registran en window, fase de captura, y antes de
    // cargar su script (los oyentes corren en orden de registro).
    const onPointerDown = (e: PointerEvent) => {
      clear();
      const el = (e.target as Element | null)?.closest?.("[data-pop]");
      if (!el) return;
      // data-pop="always": en cada toque (el tope de ExoClick sigue mandando).
      const marked = el.getAttribute("data-pop") === "always" || (readCount() + 1) % EVERY === 0;
      if (marked) el.classList.add(TRIGGER_CLASS);
      // Si el toque no termina en clic (deslizó la pantalla), se descarta.
      pending = { el, marked, timer: window.setTimeout(clear, 1500) };
    };
    const onClick = (e: MouseEvent) => {
      if (!pending || !pending.el.contains(e.target as Node)) return;
      writeCount(readCount() + 1);
      // Se quita cuando el clic terminó de recorrer la página.
      const done = pending;
      pending = null;
      window.clearTimeout(done.timer);
      window.setTimeout(() => done.marked && done.el.classList.remove(TRIGGER_CLASS), 0);
    };

    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("click", onClick, true);
    loadScript(zoneId);
    return () => {
      clear();
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("click", onClick, true);
    };
  }, [zoneId, discreet]);

  return null;
}
