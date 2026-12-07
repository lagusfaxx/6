/** "6 de 10 contactos gratis": cuánto le queda de la prueba por contactos. */
export default function TrialContactsMeter({
  contacts,
  className = "",
}: {
  contacts: { used: number; limit: number; endedAt: string | null } | null | undefined;
  className?: string;
}) {
  if (!contacts || contacts.limit <= 0) return null;
  const { used, limit, endedAt } = contacts;
  const pct = Math.min(100, Math.round((used / limit) * 100));
  const left = Math.max(0, limit - used);
  return (
    <div className={`rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5 ${className}`}>
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="text-white/70">
          {endedAt ? "Usaste tus contactos gratis" : "Contactos de tu prueba gratis"}
        </span>
        <span className="font-semibold text-white">
          {used} de {limit}
        </span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
        <div
          className={`h-full rounded-full ${endedAt || left <= 3 ? "bg-amber-400" : "bg-fuchsia-400"}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <p className="mt-2 text-[11px] text-white/45">
        {endedAt
          ? `${limit} clientes abrieron tu WhatsApp. Activa tu plan para seguir apareciendo.`
          : left === 1
            ? "Te queda 1 cliente. Después tu perfil deja de aparecer hasta que actives tu plan."
            : `Te quedan ${left} clientes. Después tu perfil deja de aparecer hasta que actives tu plan.`}
      </p>
    </div>
  );
}
