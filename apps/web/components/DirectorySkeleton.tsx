/**
 * Esqueletos de los listados (escorts, masajistas, hombres, sexshop…).
 *
 * El listado se arma en el navegador (DirectoryPage usa useSearchParams y va
 * dentro de <Suspense>). Sin un fallback, mientras cargaba no se dibujaba
 * nada y el texto SEO del final quedaba arriba; al llegar los perfiles ese
 * bloque saltaba hacia abajo (CLS 0,8 en /escorts, que Google mide). Estos
 * esqueletos sólo reservan el espacio: no cambian contenido ni enlaces.
 */

/** Fila de historias mientras carga (mismo alto que la fila real). */
export function StoriesSkeleton() {
  return (
    <div aria-hidden>
      <div className="mb-2 flex items-center gap-2">
        <div className="h-4 w-4 rounded bg-white/5 animate-pulse" />
        <div className="h-3 w-20 rounded bg-white/5 animate-pulse" />
      </div>
      <div className="flex gap-4 overflow-hidden">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="flex-shrink-0 flex flex-col items-center gap-2">
            <div className="h-16 w-16 rounded-full bg-white/5 animate-pulse" />
            <div className="h-2 w-12 rounded bg-white/5 animate-pulse" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Pantalla del listado mientras carga: cabecera, historias y grilla. */
export default function DirectorySkeleton() {
  return (
    <div aria-hidden className="min-h-[100svh]">
      <div className="border-b border-white/[0.06] bg-[#0d0e1a]/95">
        <div className="max-w-7xl mx-auto px-4 py-3 space-y-3">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-full bg-white/5 animate-pulse" />
            <div className="h-6 w-32 rounded bg-white/5 animate-pulse" />
            <div className="ml-auto h-9 w-28 rounded-xl bg-white/5 animate-pulse" />
          </div>
          <div className="h-10 w-full rounded-xl bg-white/5 animate-pulse" />
        </div>
      </div>
      <div className="max-w-7xl mx-auto px-4 pt-4">
        <StoriesSkeleton />
      </div>
      <div className="max-w-7xl mx-auto px-4 py-6">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
          {Array.from({ length: 10 }).map((_, i) => (
            <div key={i} className="aspect-[3/4] rounded-2xl bg-white/5 animate-pulse" />
          ))}
        </div>
      </div>
    </div>
  );
}
