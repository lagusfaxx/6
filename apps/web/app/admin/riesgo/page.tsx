"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Ban, Check, ChevronDown, Link2, Loader2, Search, ShieldAlert, ShieldCheck, Users } from "lucide-react";
import useMe from "../../../hooks/useMe";
import { canOpenAdmin } from "../../../lib/adminAccess";
import { apiFetch } from "../../../lib/api";
import Avatar from "../../../components/Avatar";

/**
 * Perfiles sospechosos: la API los marca (sin ocultarlos) cuando parecen
 * falsos o creados en serie (mismo aparato, correo con el mismo patrón,
 * texto copiado, fecha de nacimiento inventada). Aquí se aprueban o se
 * bloquean, solos o con todas sus cuentas vinculadas.
 */

type RiskUser = {
  id: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
  city: string | null;
  profileType: string;
  isActive: boolean;
  isVerified: boolean;
  createdAt: string;
  riskScore: number | null;
  riskReasons: string[];
  riskHoldAt: string | null;
  riskReviewedAt: string | null;
};

type SearchUser = {
  id: string;
  username: string;
  displayName: string | null;
  email: string;
  avatarUrl: string | null;
  city: string | null;
  isActive: boolean;
  createdAt: string;
  riskHoldAt: string | null;
};

type Linked = {
  id: string;
  username: string;
  displayName: string | null;
  city: string | null;
  isActive: boolean;
  riskHoldAt: string | null;
  createdAt: string;
  via: Array<"aparato" | "conexion" | "correo" | "texto">;
};

const VIA_LABEL: Record<Linked["via"][number], string> = {
  aparato: "Mismo aparato",
  conexion: "Misma conexión",
  correo: "Correo parecido",
  texto: "Mismo texto",
};

function scoreTone(score: number | null) {
  const s = score ?? 0;
  if (s >= 60) return "border-red-500/30 bg-red-500/15 text-red-200";
  if (s >= 30) return "border-amber-500/30 bg-amber-500/15 text-amber-200";
  return "border-white/10 bg-white/[0.05] text-white/60";
}

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleString("es-CL", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

function LinkedList({ userId }: { userId: string }) {
  const [data, setData] = useState<{ linked: Linked[] } | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    apiFetch<{ linked: Linked[] }>(`/admin/risk/users/${userId}/linked`)
      .then(setData)
      .catch(() => setError(true));
  }, [userId]);
  if (error) return <p className="mt-2 text-xs text-red-300">No se pudieron cargar las cuentas vinculadas.</p>;
  if (!data)
    return (
      <div className="mt-3 flex items-center gap-2 text-xs text-white/40">
        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Buscando cuentas vinculadas…
      </div>
    );
  if (!data.linked.length) return <p className="mt-2 text-xs text-white/40">Sin cuentas vinculadas.</p>;
  return (
    <ul className="mt-3 divide-y divide-white/[0.05] rounded-xl border border-white/[0.06] bg-black/20">
      {data.linked.map((l) => (
        <li key={l.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2 text-xs">
          <Link href={`/profesional/${l.id}`} target="_blank" className="font-semibold text-white/85 hover:underline">
            @{l.username}
          </Link>
          {l.city && <span className="text-white/40">{l.city}</span>}
          <span className="text-white/30">· {fmtDate(l.createdAt)}</span>
          {l.riskHoldAt ? (
            <span className="rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] text-red-300">Retenida</span>
          ) : l.isActive ? (
            <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">Publicada</span>
          ) : (
            <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-white/50">Oculta</span>
          )}
          <span className="ml-auto flex flex-wrap gap-1">
            {l.via.map((v) => (
              <span key={v} className="rounded-full border border-fuchsia-400/20 bg-fuchsia-500/10 px-2 py-0.5 text-[10px] text-fuchsia-200">
                {VIA_LABEL[v]}
              </span>
            ))}
          </span>
        </li>
      ))}
    </ul>
  );
}

export default function AdminRiskPage() {
  const { me, loading } = useMe();
  const isAdmin = canOpenAdmin(me?.user);
  const [all, setAll] = useState(false);
  const [users, setUsers] = useState<RiskUser[]>([]);
  const [pending, setPending] = useState(0);
  const [loadingList, setLoadingList] = useState(true);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoadingList(true);
    setError(null);
    try {
      const res = await apiFetch<{ users: RiskUser[]; pending: number }>(`/admin/risk/queue${all ? "?all=1" : ""}`);
      setUsers(res?.users ?? []);
      setPending(res?.pending ?? 0);
    } catch {
      setError("No se pudo cargar la cola.");
      setUsers([]);
    } finally {
      setLoadingList(false);
    }
  }, [all]);

  useEffect(() => {
    if (!loading && isAdmin) load();
  }, [loading, isAdmin, load]);

  useEffect(() => {
    if (!success) return;
    const t = setTimeout(() => setSuccess(null), 5000);
    return () => clearTimeout(t);
  }, [success]);

  /* Retener a mano: se busca por correo, usuario, nombre, teléfono o enlace
     y se elige la cuenta viendo su foto (los nombres se repiten). */
  const [holdQuery, setHoldQuery] = useState("");
  const [found, setFound] = useState<SearchUser[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [holdingId, setHoldingId] = useState<string | null>(null);

  async function searchAccounts(e: React.FormEvent) {
    e.preventDefault();
    const q = holdQuery.trim();
    if (q.length < 2) return;
    setSearching(true);
    setError(null);
    try {
      const res = await apiFetch<{ users: SearchUser[] }>(`/admin/risk/search?q=${encodeURIComponent(q)}`);
      setFound(res.users ?? []);
    } catch (err: any) {
      setError(err?.body?.message || "No se pudo buscar.");
    } finally {
      setSearching(false);
    }
  }

  async function holdUser(u: SearchUser) {
    if (!window.confirm(`¿Retener a ${u.displayName || u.username} (@${u.username})? Su perfil se oculta, al entrar se le pide verificarse y le llega un correo.`)) return;
    setHoldingId(u.id);
    setError(null);
    try {
      const res = await apiFetch<{ username: string; alreadyHeld: boolean }>("/admin/risk/hold", {
        method: "POST",
        body: JSON.stringify({ userId: u.id }),
      });
      setSuccess(res.alreadyHeld ? `@${res.username} ya estaba retenida.` : `@${res.username} retenida. Se le envió el correo para verificarse.`);
      setFound((list) => list?.map((x) => (x.id === u.id ? { ...x, riskHoldAt: new Date().toISOString(), isActive: false } : x)) ?? null);
      load();
    } catch (err: any) {
      setError(err?.body?.message || "No se pudo retener.");
    } finally {
      setHoldingId(null);
    }
  }

  /* Liberar una cuenta retenida (por error o porque ya se comprobó que es real):
     vuelve a publicarse y sale de la cola. */
  async function releaseUser(u: SearchUser) {
    if (!window.confirm(`¿Liberar a ${u.displayName || u.username} (@${u.username})? Su perfil vuelve a publicarse.`)) return;
    setHoldingId(u.id);
    setError(null);
    try {
      await apiFetch(`/admin/risk/users/${u.id}/review`, { method: "POST", body: JSON.stringify({ action: "approve" }) });
      setSuccess(`@${u.username} liberada y publicada.`);
      setFound((list) => list?.map((x) => (x.id === u.id ? { ...x, riskHoldAt: null, isActive: true } : x)) ?? null);
      load();
    } catch (err: any) {
      setError(err?.body?.message || "No se pudo liberar.");
    } finally {
      setHoldingId(null);
    }
  }

  async function review(u: RiskUser, action: "approve" | "block" | "block_linked") {
    if (action === "block_linked" && !window.confirm(`¿Retener a @${u.username} y a todas sus cuentas del mismo aparato o correo? Se ocultan, deben verificarse y les llega un correo.`)) return;
    setBusyId(u.id);
    setError(null);
    try {
      const res = await apiFetch<{ updated: string[] }>(`/admin/risk/users/${u.id}/review`, {
        method: "POST",
        body: JSON.stringify({ action }),
      });
      const names = (res?.updated ?? []).map((n) => `@${n}`).join(", ");
      setSuccess(action === "approve" ? `@${u.username} marcada como real.` : `Retenidas (se les envió el correo): ${names}.`);
      load();
    } catch (e: any) {
      setError(e?.message || "No se pudo guardar.");
    } finally {
      setBusyId(null);
    }
  }

  if (loading) return <div className="p-6 text-white/70">Cargando...</div>;
  if (!isAdmin) return <div className="p-6 text-white/70">Acceso restringido.</div>;

  return (
    <div className="mx-auto max-w-3xl px-4 py-6 text-white">
      <div className="flex items-center gap-3">
        <Link
          href="/admin"
          className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/[0.06] text-white/70 transition hover:bg-white/10"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold">
            <ShieldAlert className="h-5 w-5 text-fuchsia-400" />
            Perfiles en riesgo
          </h1>
          <p className="text-xs text-white/40">
            Perfiles nuevos que parecen falsos o creados en serie. Siguen publicados: tú decides si retenerlos (se ocultan, deben verificarse y les llega un correo).
          </p>
        </div>
        {pending > 0 && (
          <span className="ml-auto shrink-0 rounded-full border border-red-500/30 bg-red-500/15 px-2.5 py-1 text-xs font-semibold text-red-200">
            {pending} por revisar
          </span>
        )}
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {[
          { v: false, label: "Por revisar" },
          { v: true, label: "Todos con riesgo (30 días)" },
        ].map((t) => (
          <button
            key={String(t.v)}
            onClick={() => setAll(t.v)}
            className={`rounded-full border px-3 py-1.5 text-xs transition ${
              all === t.v
                ? "border-fuchsia-400/40 bg-fuchsia-500/15 text-fuchsia-200"
                : "border-white/10 bg-white/[0.03] text-white/60 hover:bg-white/[0.06]"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <form onSubmit={searchAccounts} className="mt-4 flex gap-2">
        <input
          value={holdQuery}
          onChange={(e) => setHoldQuery(e.target.value)}
          placeholder="Retener cuenta: correo, usuario, nombre, teléfono o link"
          className="min-w-0 flex-1 rounded-xl border border-white/10 bg-black/25 px-3 py-2.5 text-sm outline-none transition placeholder:text-white/30 focus:border-fuchsia-500/30"
        />
        <button
          type="submit"
          disabled={searching || holdQuery.trim().length < 2}
          className="flex shrink-0 items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.05] px-3 py-2 text-xs font-semibold text-white/80 transition hover:bg-white/[0.1] disabled:opacity-50"
        >
          {searching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />} Buscar
        </button>
      </form>

      {found && (
        <div className="mt-2 rounded-2xl border border-white/[0.08] bg-white/[0.02] p-2">
          {found.length === 0 ? (
            <p className="px-2 py-3 text-center text-xs text-white/45">No encontramos ninguna cuenta con eso.</p>
          ) : (
            <ul className="divide-y divide-white/[0.05]">
              {found.map((u) => (
                <li key={u.id} className="flex items-center gap-3 px-2 py-2.5">
                  <Avatar src={u.avatarUrl} alt={u.displayName || u.username} size={56} />
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold">
                      <Link href={`/profesional/${u.id}`} target="_blank" className="truncate hover:underline">
                        {u.displayName || u.username}
                      </Link>
                      {u.riskHoldAt ? (
                        <span className="rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-normal text-red-300">Retenida</span>
                      ) : !u.isActive ? (
                        <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-normal text-white/50">Oculta</span>
                      ) : null}
                    </p>
                    <p className="truncate text-[11px] text-white/45">
                      @{u.username} · {u.email}
                    </p>
                    <p className="text-[11px] text-white/35">
                      {u.city ? `${u.city} · ` : ""}registrada {fmtDate(u.createdAt)}
                    </p>
                  </div>
                  {u.riskHoldAt ? (
                    <button
                      type="button"
                      onClick={() => releaseUser(u)}
                      disabled={holdingId === u.id}
                      className="flex shrink-0 items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/20 disabled:opacity-40"
                    >
                      {holdingId === u.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                      Liberar
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => holdUser(u)}
                      disabled={holdingId === u.id}
                      className="flex shrink-0 items-center gap-1.5 rounded-xl border border-red-500/25 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-200 transition hover:bg-red-500/20 disabled:opacity-40"
                    >
                      {holdingId === u.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Ban className="h-3.5 w-3.5" />}
                      Retener
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {error && <div className="mt-4 rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-200">{error}</div>}
      {success && (
        <div className="mt-4 rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">{success}</div>
      )}

      {loadingList ? (
        <div className="mt-12 flex justify-center text-white/40">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : users.length === 0 ? (
        <div className="mt-8 rounded-2xl border border-white/[0.06] bg-white/[0.02] p-8 text-center text-sm text-white/45">
          {all ? "Ningún perfil nuevo con riesgo." : "No hay perfiles sospechosos por revisar. 🎉"}
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          {users.map((u) => {
            const pendingReview = !u.riskReviewedAt;
            return (
              <div key={u.id} className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4">
                <div className="flex items-start gap-3">
                  <Avatar src={u.avatarUrl} alt={u.displayName || u.username} size={44} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link href={`/profesional/${u.id}`} target="_blank" className="text-sm font-semibold hover:underline">
                        {u.displayName || u.username}
                      </Link>
                      {u.isVerified && (
                        <span className="flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">
                          <ShieldCheck className="h-2.5 w-2.5" /> Verificada
                        </span>
                      )}
                      {u.riskHoldAt ? (
                        <span className="rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] text-red-300">
                          Retenida
                        </span>
                      ) : !u.isActive ? (
                        <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-white/50">Oculta</span>
                      ) : (
                        <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-200">Sospechosa · sigue publicada</span>
                      )}
                    </div>
                    <p className="text-[11px] text-white/40">
                      @{u.username}
                      {u.city ? ` · ${u.city}` : ""} · registrada {fmtDate(u.createdAt)}
                    </p>
                  </div>
                  <span className={`shrink-0 rounded-full border px-2.5 py-1 text-xs font-bold tabular-nums ${scoreTone(u.riskScore)}`}>
                    {u.riskScore ?? 0}/100
                  </span>
                </div>

                {u.riskReasons.length > 0 && (
                  <ul className="mt-3 space-y-1 rounded-xl border border-white/[0.06] bg-black/20 px-3 py-2.5 text-xs text-white/70">
                    {u.riskReasons.map((r) => (
                      <li key={r} className="flex gap-2">
                        <span className="text-fuchsia-400">•</span>
                        <span>{r}</span>
                      </li>
                    ))}
                  </ul>
                )}

                <button
                  onClick={() => setOpen((o) => ({ ...o, [u.id]: !o[u.id] }))}
                  className="mt-3 flex items-center gap-1.5 text-xs text-fuchsia-300 hover:text-fuchsia-200"
                >
                  <Link2 className="h-3.5 w-3.5" /> Cuentas vinculadas
                  <ChevronDown className={`h-3.5 w-3.5 transition ${open[u.id] ? "rotate-180" : ""}`} />
                </button>
                {open[u.id] && <LinkedList userId={u.id} />}

                {(pendingReview || all) && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      onClick={() => review(u, "block_linked")}
                      disabled={busyId === u.id}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-red-500/25 bg-red-500/10 px-3 py-2.5 text-xs font-semibold text-red-200 transition hover:bg-red-500/20 disabled:opacity-50"
                    >
                      <Users className="h-3.5 w-3.5" /> Retener con vinculadas
                    </button>
                    <button
                      onClick={() => review(u, "block")}
                      disabled={busyId === u.id}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5 text-xs font-semibold text-white/70 transition hover:bg-white/[0.08] hover:text-red-300 disabled:opacity-50"
                    >
                      <Ban className="h-3.5 w-3.5" /> Retener
                    </button>
                    <button
                      onClick={() => review(u, "approve")}
                      disabled={busyId === u.id}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-fuchsia-600 to-violet-600 px-3 py-2.5 text-xs font-bold text-white transition hover:brightness-110 disabled:opacity-50"
                    >
                      {busyId === u.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                      Es real
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
