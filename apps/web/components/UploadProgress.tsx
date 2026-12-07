"use client";

/**
 * Avance de la subida de fotos al crear la cuenta: barra con % mientras
 * suben y, al terminar, "Creando tu perfil…" mientras el servidor las procesa.
 */
export default function UploadProgress({ pct }: { pct: number | null }) {
  if (pct === null) return null;
  const done = pct >= 100;
  return (
    <div className="fixed inset-x-0 bottom-0 z-[60] px-4 pb-[calc(env(safe-area-inset-bottom)+16px)]" role="status" aria-live="polite">
      <div className="mx-auto max-w-md rounded-2xl border border-white/10 bg-[#120c1d]/95 p-4 shadow-2xl backdrop-blur">
        <div className="flex items-baseline justify-between text-sm">
          <span className="text-white/80">{done ? "Creando tu perfil…" : "Subiendo tus fotos"}</span>
          {!done && <span className="font-semibold tabular-nums text-white">{pct}%</span>}
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/10">
          <div
            className={`h-full rounded-full bg-gradient-to-r from-fuchsia-500 to-violet-500 transition-[width] duration-300 ${done ? "animate-pulse" : ""}`}
            style={{ width: `${Math.max(3, pct)}%` }}
          />
        </div>
        <p className="mt-2 text-[11px] text-white/45">No cierres esta página.</p>
      </div>
    </div>
  );
}
