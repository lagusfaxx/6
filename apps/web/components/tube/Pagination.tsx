import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";

/** Paginación con enlaces reales (rastreables), no scroll infinito. */
export default function Pagination({ page, hasMore, hrefFor }: { page: number; hasMore: boolean; hrefFor: (p: number) => string }) {
  if (page <= 1 && !hasMore) return null;
  const pages: number[] = [];
  for (let p = Math.max(1, page - 2); p <= page + (hasMore ? 2 : 0); p++) pages.push(p);
  const base = "inline-flex h-10 min-w-10 items-center justify-center rounded-xl px-3 text-sm font-medium transition";
  return (
    <nav aria-label="Paginación" className="mt-10 flex flex-wrap items-center justify-center gap-2">
      {page > 1 && (
        <Link rel="prev" href={hrefFor(page - 1)} className={`${base} border border-white/10 text-white/70 hover:border-fuchsia-500/40 hover:text-white`}>
          <ChevronLeft className="h-4 w-4" /> Anterior
        </Link>
      )}
      {pages.map((p) =>
        p === page ? (
          <span key={p} aria-current="page" className={`${base} bg-gradient-to-r from-fuchsia-600 to-violet-600 text-white`}>
            {p}
          </span>
        ) : (
          <Link key={p} href={hrefFor(p)} className={`${base} border border-white/10 text-white/70 hover:border-fuchsia-500/40 hover:text-white`}>
            {p}
          </Link>
        ),
      )}
      {hasMore && (
        <Link rel="next" href={hrefFor(page + 1)} className={`${base} border border-white/10 text-white/70 hover:border-fuchsia-500/40 hover:text-white`}>
          Siguiente <ChevronRight className="h-4 w-4" />
        </Link>
      )}
    </nav>
  );
}
