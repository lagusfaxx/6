"use client";

import { useEffect, useState } from "react";

/**
 * Verificación de mayoría de edad para usuarios nuevos.
 * Se muestra una sola vez por dispositivo (localStorage). "Soy menor"
 * redirige fuera del sitio. Fondo: /brand/age-gate-bg.webp (era un JPG de 1,7 MB: el
 * aviso tardaba ~9 s en 4G lento y Google lo medía como lo principal) (opcional —
 * sin la imagen queda el degradado oscuro).
 */

const STORAGE_KEY = "uzeed:ageVerified";

export default function AgeGate() {
  // Se dibuja ya en el HTML del servidor (antes esperaba a que cargara todo
  // el JS: en 4G lento aparecía a los ~7 s y Google lo medía como el LCP).
  // A quien ya confirmó lo oculta el script del <head> (clase "age-ok" en
  // <html>) antes del primer pintado, así que no parpadea.
  const [verified, setVerified] = useState<boolean | null>(null);

  useEffect(() => {
    let ok = false;
    try {
      ok = Boolean(localStorage.getItem(STORAGE_KEY));
    } catch {
      // storage bloqueado (modo privacidad extremo): pedir confirmación igual
    }
    setVerified(ok);
  }, []);

  useEffect(() => {
    if (verified !== false) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [verified]);

  const accept = () => {
    try {
      localStorage.setItem(STORAGE_KEY, new Date().toISOString());
    } catch {
      // sin storage: al menos deja pasar en esta visita
    }
    document.documentElement.classList.add("age-ok");
    setVerified(true);
  };

  const reject = () => {
    window.location.href = "https://www.google.com";
  };

  if (verified) return null;

  return (
    <div
      id="age-gate"
      role="dialog"
      aria-modal="true"
      aria-labelledby="age-gate-title"
      className="fixed inset-0 z-[200] flex items-center justify-center p-5"
    >
      {/* Fondo: foto oscurecida (con fallback a degradado si no existe) */}
      <div className="absolute inset-0 bg-[#0a0612]">
        {/* Fondo como CSS (no <img>): oculto con display:none no se descarga,
            así quien ya confirmó no gasta datos en él. */}
        <div
          aria-hidden
          className="absolute inset-0 bg-cover bg-center opacity-75"
          style={{ backgroundImage: "url(/brand/age-gate-bg.webp)" }}
        />
        <div className="absolute inset-0 bg-gradient-to-b from-black/50 via-black/30 to-black/75" />
      </div>

      {/* Tarjeta */}
      <div className="relative w-full max-w-md overflow-hidden rounded-3xl border border-white/10 bg-[#0d0b16]/90 p-7 text-center shadow-[0_24px_80px_rgba(0,0,0,0.6)] backdrop-blur-2xl sm:p-9">
        {/* Imagen de cabecera: es lo primero que se ve, así que debe ser lo
            más grande de la pantalla. Si no, PageSpeed toma como elemento
            principal la foto de un perfil que queda debajo del aviso y que
            llega mucho después. lazy: oculta (quien ya confirmó) no se baja. */}
        <img
          src="/brand/age-gate-bg.webp"
          alt=""
          aria-hidden
          loading="lazy"
          decoding="async"
          width={1200}
          height={675}
          className="-mx-7 -mt-7 mb-6 block aspect-[16/9] w-[calc(100%+3.5rem)] max-w-none object-cover sm:-mx-9 sm:-mt-9 sm:w-[calc(100%+4.5rem)]"
        />
        {/* h2, no h1: el título del modal no debe competir con el h1 real de
            cada página — dos h1 en el DOM confunden la jerarquía para Google. */}
        <h2 id="age-gate-title" className="text-2xl font-extrabold tracking-tight text-white sm:text-[1.7rem]">
          ¿Tienes más de 18 años?
        </h2>
        <p className="mx-auto mt-2.5 max-w-xs text-xs leading-relaxed text-white/45">
          Este sitio contiene contenido para adultos. Al continuar confirmas que
          eres mayor de edad y aceptas nuestros{" "}
          <a href="/terminos" className="text-fuchsia-300/80 underline-offset-2 hover:underline">
            términos y condiciones
          </a>
          .
        </p>
        <div className="mt-6 space-y-3">
          <button
            type="button"
            onClick={accept}
            className="w-full rounded-2xl bg-gradient-to-r from-indigo-600 via-violet-600 to-fuchsia-600 px-6 py-3.5 text-sm font-bold text-white shadow-[0_12px_40px_rgba(139,92,246,0.35)] transition hover:brightness-110 active:scale-[0.99]"
          >
            Sí, soy mayor de 18 años
          </button>
          <button
            type="button"
            onClick={reject}
            className="w-full rounded-2xl border border-violet-400/40 bg-transparent px-6 py-3.5 text-sm font-semibold text-white/85 transition hover:bg-white/[0.05]"
          >
            Soy menor de 18 años
          </button>
        </div>
      </div>
    </div>
  );
}
