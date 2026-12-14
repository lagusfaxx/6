"use client";

import { useEffect, useRef, useState } from "react";
import AdBreak from "./AdBreak";
import useAdZone from "./useAdZone";

/**
 * Anuncio al tocar WhatsApp (enlaces marcados con `data-contact-ad`).
 *
 * WhatsApp se abre igual y de inmediato: el clic no se toca. Lo que cambia es
 * que en la pestaña de UZEED queda una pantalla con un anuncio de 300x250, que
 * la persona ve al volver. Así el contacto con la profesional nunca se frena.
 *
 * - Si ExoClick no entrega anuncio, la pantalla se cierra sola.
 * - Como máximo una vez por minuto.
 * - No la ven las profesionales, locales ni tiendas con sesión (useAdZone).
 */
const MIN_GAP_MS = 60_000;

export default function ContactAdGate() {
  const { zoneId } = useAdZone("contactGate");
  const [open, setOpen] = useState(false);
  const lastRef = useRef(0);

  useEffect(() => {
    if (!zoneId) return;
    const onClick = (e: MouseEvent) => {
      const el = (e.target as Element | null)?.closest?.("a[data-contact-ad]");
      if (!el) return;
      const now = Date.now();
      if (now - lastRef.current < MIN_GAP_MS) return;
      lastRef.current = now;
      // Después del clic: primero sale WhatsApp, después la pantalla.
      window.setTimeout(() => setOpen(true), 400);
    };
    window.addEventListener("click", onClick, true);
    return () => window.removeEventListener("click", onClick, true);
  }, [zoneId]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/85 px-2 backdrop-blur-sm" role="dialog" aria-modal="true">
      <div className="w-full max-w-md rounded-3xl border border-white/10 bg-[#120d18] py-5">
        <AdBreak
          slot="contactGate"
          seconds={3}
          waitForAd={4}
          autoContinue={false}
          title="Te abrimos WhatsApp"
          doneLabel="Volver a UZEED"
          onDone={() => setOpen(false)}
        />
      </div>
    </div>
  );
}
