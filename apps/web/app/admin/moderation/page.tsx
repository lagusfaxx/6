"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../../../lib/api";

type Person = {
  id: string;
  username: string;
  displayName: string | null;
  profileType: string;
  isActive: boolean;
  avatarUrl: string | null;
  createdAt: string;
};

type Report = {
  id: string;
  reason: string;
  createdAt: string;
  reporter: Person;
  reported: Person & { timesReported: number; timesBlocked: number; peopleWrittenTo: number };
  messages: { fromReported: number; fromReporter: number };
};

const REASON: Record<string, string> = {
  FOTOS_NO_PEDIDAS: "Fotos no pedidas",
  ACOSO: "Acoso",
  ESTAFA: "Estafa",
  PERFIL_FALSO: "Perfil falso",
  SPAM: "Spam",
  OTRO: "Otro motivo",
};

const TYPE: Record<string, string> = {
  PROFESSIONAL: "profesional",
  CLIENT: "cliente",
  VIEWER: "cliente",
  CREATOR: "creadora",
  ESTABLISHMENT: "local",
  SHOP: "tienda",
};

function PersonLine({ p }: { p: Person }) {
  const label = TYPE[p.profileType] || p.profileType.toLowerCase();
  const name = `@${p.username}`;
  return (
    <span>
      {p.profileType === "PROFESSIONAL" ? (
        <Link href={`/profesional/${p.id}`} target="_blank" className="font-semibold text-fuchsia-300 hover:underline">
          {name}
        </Link>
      ) : (
        <span className="font-semibold">{name}</span>
      )}{" "}
      <span className="text-white/50">({label})</span>
    </span>
  );
}

export default function ModerationPage() {
  const [items, setItems] = useState<Report[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(() => {
    apiFetch<{ reports: Report[] }>("/admin/moderation/reports")
      .then((res) => setItems(res.reports || []))
      .catch(() => {
        setItems([]);
        setError("No se pudieron cargar los reportes.");
      });
  }, []);

  useEffect(load, [load]);

  async function toggle(p: Person) {
    const verb = p.isActive ? "Ocultar" : "Volver a activar";
    if (!window.confirm(`${verb} la cuenta de @${p.username}?`)) return;
    setBusy(p.id);
    setError(null);
    try {
      await apiFetch(`/admin/profiles/${p.id}/toggle`, { method: "PUT", body: JSON.stringify({}) });
      load();
    } catch {
      setError("No se pudo cambiar el estado de la cuenta.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-6 text-white">
      <h1 className="text-2xl font-semibold">Moderación</h1>
      <p className="mt-1 text-sm text-white/70">Reportes hechos desde el chat, del más nuevo al más antiguo.</p>
      {error && <div className="mt-3 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-200">{error}</div>}
      <div className="mt-4 space-y-3">
        {items === null ? (
          <div className="rounded-2xl border border-white/10 bg-white/5 p-4 text-sm text-white/60">Cargando…</div>
        ) : items.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-white/5 p-4 text-sm text-white/60">Sin reportes.</div>
        ) : (
          items.map((r) => (
            <div key={r.id} className="rounded-2xl border border-white/10 bg-white/5 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-red-500/15 px-2.5 py-0.5 text-xs font-semibold text-red-200">
                  {REASON[r.reason] || r.reason}
                </span>
                <span className="text-xs text-white/50">{new Date(r.createdAt).toLocaleString("es-CL")}</span>
              </div>
              <div className="mt-2 text-sm leading-relaxed">
                <PersonLine p={r.reporter} /> reportó a <PersonLine p={r.reported} />
              </div>
              <ul className="mt-2 space-y-0.5 text-xs text-white/60">
                <li>
                  Entre ellos: @{r.reported.username} le mandó {r.messages.fromReported} mensajes y @{r.reporter.username}{" "}
                  le respondió {r.messages.fromReporter}.
                </li>
                <li>
                  @{r.reported.username}: reportado {r.reported.timesReported} {r.reported.timesReported === 1 ? "vez" : "veces"},
                  bloqueado {r.reported.timesBlocked} {r.reported.timesBlocked === 1 ? "vez" : "veces"}, escribió a{" "}
                  {r.reported.peopleWrittenTo} {r.reported.peopleWrittenTo === 1 ? "persona" : "personas"}. Cuenta desde el{" "}
                  {new Date(r.reported.createdAt).toLocaleDateString("es-CL")}.
                </li>
              </ul>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className={`text-xs ${r.reported.isActive ? "text-emerald-300" : "text-white/50"}`}>
                  Cuenta de @{r.reported.username}: {r.reported.isActive ? "activa" : "oculta"}
                </span>
                <button
                  type="button"
                  disabled={busy === r.reported.id}
                  onClick={() => toggle(r.reported)}
                  className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium hover:bg-white/10 disabled:opacity-50"
                >
                  {r.reported.isActive ? "Ocultar cuenta" : "Volver a activar"}
                </button>
              </div>
            </div>
          ))
        )}
      </div>
      <Link href="/admin" className="mt-5 inline-block text-sm text-fuchsia-300 hover:underline">
        Volver al panel admin
      </Link>
    </div>
  );
}
