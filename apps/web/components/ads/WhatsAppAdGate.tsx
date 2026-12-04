"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { X } from "lucide-react";
import AdBreak from "./AdBreak";
import useAdZone from "./useAdZone";

/**
 * Anuncio al tocar un botón de WhatsApp de un perfil: se ve un anuncio con
 * cuenta regresiva y después se abre WhatsApp igual.
 *
 * - Escucha en `window` (fase de captura) los clics en enlaces a wa.me, así
 *   que cubre todos los botones sin tocarlos. El `onClick` de cada botón
 *   (que cuenta el contacto) sigue corriendo como antes.
 * - El contacto nunca se pierde: si no hay zona, la persona no ve anuncios
 *   (profesionales con sesión) o ExoClick no entrega anuncio a tiempo, se
 *   abre WhatsApp de inmediato (AdBreak sigue solo).
 * - Como máximo una vez cada GAP_MS por persona: el resto de los toques van
 *   directo a WhatsApp.
 * - No corre en /admin ni con Ctrl/Cmd/clic central (abrir en otra pestaña).
 */

const LAST_KEY = "uz:waGateAt";
const GAP_MS = 20 * 60 * 1000;
const SECONDS = 4;

function due(): boolean {
  try {
    return Date.now() - Number(localStorage.getItem(LAST_KEY) || "0") > GAP_MS;
  } catch {
    return false;
  }
}

function markShown() {
  try {
    localStorage.setItem(LAST_KEY, String(Date.now()));
  } catch {
    /* sin almacenamiento: no se muestra (due() da false) */
  }
}

export default function WhatsAppAdGate() {
  const pathname = usePathname() || "/";
  const { zoneId, ready } = useAdZone("waGate");
  const [url, setUrl] = useState<string | null>(null);
  const active = useRef(false);
  active.current = Boolean(ready && zoneId) && !pathname.startsWith("/admin");

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (!active.current || e.defaultPrevented || e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || !/^https:\/\/(wa\.me|api\.whatsapp\.com)\//.test(a.href)) return;
      if (!due()) return;
      e.preventDefault();
      markShown();
      setUrl(a.href);
    };
    window.addEventListener("click", onClick, true);
    return () => window.removeEventListener("click", onClick, true);
  }, []);

  useEffect(() => {
    if (!url) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [url]);

  if (!url) return null;

  const go = () => {
    const target = url;
    setUrl(null);
    // Sin toque de por medio window.open lo bloquearía: se abre en esta pestaña
    // (en el teléfono abre la app; con "atrás" se vuelve al perfil).
    window.location.href = target;
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Abriendo WhatsApp"
      className="fixed inset-0 z-[190] flex flex-col items-center justify-center bg-[#070816]/95 px-2 backdrop-blur-sm"
    >
      <button
        type="button"
        onClick={() => setUrl(null)}
        aria-label="Cancelar"
        className="absolute right-3 top-3 rounded-full p-2 text-white/50 transition hover:bg-white/10 hover:text-white"
      >
        <X className="h-5 w-5" />
      </button>
      <AdBreak slot="waGate" seconds={SECONDS} waitForAd={2} title="Abriendo WhatsApp…" doneLabel="Ir a WhatsApp" onDone={go} />
    </div>
  );
}
