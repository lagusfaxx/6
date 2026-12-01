import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { resolveMediaUrl } from "../lib/api";

/**
 * Lo que ve un cliente que entra (por un enlace guardado o compartido) a la
 * ficha de un perfil retenido por actividad sospechosa: una advertencia con
 * el nombre y la foto apagada, sin teléfono, WhatsApp ni datos de contacto.
 * La API ya no entrega la ficha (reason "ACCOUNT_HOLD").
 */

export type HeldProfile = {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  coverUrl?: string | null;
  city?: string | null;
};

export default function HeldProfileWarning({ profile }: { profile: HeldProfile }) {
  const photo = resolveMediaUrl(profile.coverUrl || profile.avatarUrl);
  return (
    <div className="mx-auto w-full max-w-md py-6">
      <div className="relative overflow-hidden rounded-3xl border border-amber-500/25 bg-[#0c0a14]">
        <div className="relative aspect-[3/4] w-full">
          {photo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={photo}
              alt=""
              className="absolute inset-0 h-full w-full object-cover opacity-30 grayscale blur-[6px]"
            />
          ) : (
            <div className="absolute inset-0 bg-gradient-to-br from-white/5 to-transparent" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/60 to-black/40" />
          <div className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full border border-amber-400/40 bg-amber-500/15">
              <AlertTriangle className="h-7 w-7 text-amber-300" />
            </div>
            <p className="text-xs font-bold uppercase tracking-wider text-amber-300">Perfil en revisión</p>
            <h1 className="mt-1 text-xl font-bold text-white/90">{profile.displayName}</h1>
            {profile.city && <p className="mt-0.5 text-sm text-white/50">{profile.city}</p>}
            <p className="mt-4 text-sm text-white/75">
              Este perfil fue marcado como <b className="text-white">sospechoso</b> y está suspendido mientras verificamos su identidad.
            </p>
            <p className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-sm font-semibold text-amber-100">
              No transfieras dinero ni abonos por adelantado a este perfil, ni por WhatsApp ni por otro medio.
            </p>
            <Link
              href="/escorts"
              className="mt-5 inline-flex items-center justify-center rounded-xl bg-gradient-to-r from-violet-600 to-fuchsia-600 px-5 py-3 text-sm font-semibold text-white transition hover:shadow-[0_0_24px_rgba(168,85,247,0.35)]"
            >
              Ver perfiles verificados
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
