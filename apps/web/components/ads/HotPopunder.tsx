"use client";

import { useEffect } from "react";
import useAdZone from "./useAdZone";
import { useDiscreet } from "../DiscreetProvider";

/**
 * Popunder de ExoClick para la sección Hot: uno cada 2 clics en videos o
 * fotos (elementos marcados con `data-pop`).
 *
 * El script de ExoClick se configura con `ad_trigger_method = 2` y una clase
 * propia: sólo dispara cuando el clic cae en un elemento con esa clase. Aquí
 * se cuentan los clics (en la sesión del navegador) y, en el 2.º, 4.º…, se le
 * pone la clase al elemento justo antes de que el clic llegue a ExoClick
 * (fase de captura) y se quita después. Es siempre un clic real de la
 * persona: nada se simula.
 *
 * No corre en modo discreto (abre pestañas) ni para profesionales con sesión.
 */

const TRIGGER_CLASS = "uz-pop-go";
const EVERY = 2;
const COUNT_KEY = "uz:popClicks";
const SCRIPT_SRC = process.env.NEXT_PUBLIC_EXO_POPUNDER_SRC || "https://a.magsrv.com/popunder1000.js";

let scriptZone: string | null = null;

function loadScript(zoneId: string) {
  if (scriptZone || typeof document === "undefined") return;
  scriptZone = zoneId;
  const w = window as unknown as Record<string, unknown>;
  Object.assign(w, {
    ad_idzone: zoneId,
    ad_popup_fallback: false,
    ad_popup_force: false,
    ad_chrome_enabled: true,
    ad_new_tab: false,
    // El tope lo pone UZEED (1 cada 2 clics): el de ExoClick queda holgado.
    ad_frequency_period: 5,
    ad_frequency_count: 50,
    ad_trigger_method: 2,
    ad_trigger_class: TRIGGER_CLASS,
    ad_trigger_delay: 0,
  });
  const s = document.createElement("script");
  s.async = true;
  s.type = "application/javascript";
  s.src = SCRIPT_SRC;
  document.body.appendChild(s);
}

function bumpCount(): number {
  try {
    const n = Number(sessionStorage.getItem(COUNT_KEY) || "0") + 1;
    sessionStorage.setItem(COUNT_KEY, String(n));
    return n;
  } catch {
    return 0;
  }
}

export default function HotPopunder() {
  const { zoneId } = useAdZone("popunder");
  const { discreet } = useDiscreet();

  useEffect(() => {
    if (!zoneId || discreet) return;
    loadScript(zoneId);

    const onClick = (e: MouseEvent) => {
      const target = e.target as Element | null;
      const el = target?.closest?.("[data-pop]");
      if (!el) return;
      const n = bumpCount();
      if (!n || n % EVERY !== 0) return;
      const marked = [el, target].filter((x): x is Element => Boolean(x));
      marked.forEach((m) => m.classList.add(TRIGGER_CLASS));
      // Se quita cuando el clic terminó de recorrer la página.
      setTimeout(() => marked.forEach((m) => m.classList.remove(TRIGGER_CLASS)), 0);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [zoneId, discreet]);

  return null;
}
