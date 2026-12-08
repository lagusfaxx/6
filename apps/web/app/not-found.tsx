import Link from "next/link";
import { MapPin, Search, Sparkles } from "lucide-react";

/*
 * 404 propio. Antes salía el de Next en inglés ("This page could not be
 * found") en medio de una pantalla vacía: el que llegaba desde un link viejo
 * de Google se iba. Acá le damos para dónde seguir.
 */
export const metadata = {
  title: "Página no encontrada | UZEED",
  robots: { index: false, follow: true },
};

const LINKS = [
  { href: "/escorts", label: "Escorts", icon: Sparkles },
  { href: "/cerca", label: "Cerca tuyo", icon: MapPin },
  { href: "/masajistas", label: "Masajistas", icon: Search },
];

const CITIES = [
  { href: "/escorts/santiago", label: "Santiago" },
  { href: "/escorts/vina-del-mar", label: "Viña del Mar" },
  { href: "/escorts/providencia", label: "Providencia" },
  { href: "/escorts/las-condes", label: "Las Condes" },
  { href: "/escorts/concepcion", label: "Concepción" },
  { href: "/escorts/antofagasta", label: "Antofagasta" },
];

export default function NotFound() {
  return (
    <div className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center px-2 py-12 text-center">
      <p className="bg-gradient-to-r from-fuchsia-400 to-violet-400 bg-clip-text text-6xl font-extrabold tracking-tight text-transparent">
        404
      </p>
      <h1 className="mt-3 text-xl font-bold">Esta página ya no existe</h1>
      <p className="mt-2 text-sm text-white/55">
        Puede que el perfil se haya dado de baja o que el link esté mal escrito. Sigue buscando desde acá:
      </p>

      <div className="mt-6 grid w-full grid-cols-3 gap-2">
        {LINKS.map(({ href, label, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            className="flex flex-col items-center gap-1.5 rounded-2xl border border-white/10 bg-white/[0.04] px-2 py-3 text-xs font-medium text-white/80 transition hover:border-fuchsia-500/40 hover:text-white"
          >
            <Icon className="h-4 w-4 text-fuchsia-300" />
            {label}
          </Link>
        ))}
      </div>

      <p className="mt-7 text-xs font-semibold uppercase tracking-wider text-white/35">Por ciudad</p>
      <div className="mt-3 flex flex-wrap justify-center gap-2">
        {CITIES.map((c) => (
          <Link
            key={c.href}
            href={c.href}
            className="rounded-full border border-white/10 px-3 py-1.5 text-xs text-white/65 transition hover:border-fuchsia-500/40 hover:text-white"
          >
            {c.label}
          </Link>
        ))}
      </div>

      <Link
        href="/"
        className="mt-8 rounded-xl bg-gradient-to-r from-fuchsia-600 to-violet-600 px-6 py-2.5 text-sm font-semibold text-white shadow-lg shadow-fuchsia-900/30"
      >
        Ir al inicio
      </Link>
    </div>
  );
}
