"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Clock, Loader2, LogOut, ScanFace, ShieldAlert, XCircle } from "lucide-react";
import { apiFetch } from "../lib/api";
import useMe from "../hooks/useMe";

/**
 * Cuenta retenida por riesgo (perfil falso o creado en serie, ver
 * apps/api/src/risk). Mientras dure, la app entera se reemplaza por esta
 * pantalla: su perfil está oculto y lo único que puede hacer es verificarse
 * (3 fotos de la cara). Cuando el equipo aprueba la verificación, vuelve todo.
 */

/** Rutas que se pueden abrir con la cuenta retenida. */
const ALLOWED_PREFIXES = ["/verificacion", "/cuenta/verificar", "/ayuda", "/contacto", "/terminos", "/privacidad"];

export function isAccountHoldAllowedPath(pathname: string) {
  return ALLOWED_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** ¿La cuenta con sesión está retenida? (dato de /auth/me). */
export function useAccountHold() {
  const { me } = useMe();
  return Boolean(me?.user?.accountHold);
}

type HoldState = {
  held: boolean;
  verification: { status: "PENDING" | "SUBMITTED" | "APPROVED" | "REJECTED" | "EXPIRED"; rejectReason: string | null } | null;
};

async function logout() {
  await apiFetch("/auth/logout", { method: "POST" }).catch(() => {});
  window.location.href = "/";
}

/** Pantalla que reemplaza a toda la app mientras la cuenta está retenida. */
export function AccountHoldScreen() {
  const [state, setState] = useState<HoldState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    apiFetch<HoldState>("/risk/me")
      .then(setState)
      .catch(() => setState({ held: true, verification: null }));
  }, []);

  useEffect(load, [load]);

  async function verifyNow() {
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ path: string }>("/risk/me/verify", { method: "POST" });
      window.location.href = res.path;
    } catch (e: any) {
      setError(e?.body?.message || "No pudimos abrir la verificación. Intenta de nuevo.");
      setBusy(false);
      load();
    }
  }

  const status = state?.verification?.status;
  const inReview = status === "SUBMITTED";
  const rejected = status === "REJECTED";

  // Ya no está retenida (la aprobaron mientras tenía la app abierta).
  if (state && !state.held) {
    return (
      <Shell icon={<ShieldAlert className="h-6 w-6 text-emerald-300" />} title="Tu cuenta está activa">
        <p className="mt-2 text-sm text-white/60">Tu verificación fue aprobada. Ya puedes usar UZEED con normalidad.</p>
        {/* Recarga completa a propósito: vuelve a cargar la cuenta ya liberada. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a
          href="/"
          className="mt-5 flex w-full items-center justify-center rounded-xl bg-gradient-to-r from-violet-600 to-fuchsia-600 px-5 py-3.5 text-sm font-semibold text-white"
        >
          Ir al inicio
        </a>
      </Shell>
    );
  }

  return (
    <Shell
      icon={inReview ? <Clock className="h-6 w-6 text-fuchsia-300" /> : <ShieldAlert className="h-6 w-6 text-fuchsia-300" />}
      title={inReview ? "Estamos revisando tu verificación" : "Tu cuenta necesita verificación"}
    >
      {inReview ? (
        <p className="mt-2 text-sm text-white/60">
          Ya recibimos tus fotos. Nuestro equipo las revisa y, cuando la aprobemos, tu perfil vuelve a publicarse. Te avisamos por correo.
        </p>
      ) : (
        <>
          <p className="mt-2 text-sm text-white/60">
            Detectamos actividad sospechosa en tu cuenta, por eso <b className="text-white/80">tu perfil está oculto</b> y no puedes
            recibir ni enviar mensajes por ahora.
          </p>
          <p className="mt-3 text-sm text-white/60">
            Para reactivarla, verifica que eres tú: son <b className="text-white/80">3 fotos de tu cara</b> y toma menos de un minuto.
          </p>
          {rejected && (
            <p className="mt-4 flex items-start gap-2 rounded-xl border border-red-500/25 bg-red-500/10 px-3 py-2.5 text-left text-sm text-red-100">
              <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Tu verificación anterior no fue aprobada
                {state?.verification?.rejectReason ? `: ${state.verification.rejectReason}` : "."} Inténtalo de nuevo con buena luz y la cara
                descubierta.
              </span>
            </p>
          )}
          <button
            type="button"
            onClick={verifyNow}
            disabled={busy || !state}
            className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-fuchsia-600 px-5 py-3.5 text-sm font-semibold text-white transition hover:shadow-[0_0_24px_rgba(168,85,247,0.35)] disabled:opacity-60"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ScanFace className="h-4 w-4" />}
            Verificar ahora
          </button>
          {error && <p className="mt-3 text-xs text-red-300">{error}</p>}
        </>
      )}
      <div className="mt-4 flex items-center justify-center gap-4 text-xs text-white/40">
        <Link href="/contacto" className="hover:text-white/70">
          ¿Es un error? Escríbenos
        </Link>
        <button type="button" onClick={logout} className="inline-flex items-center gap-1 hover:text-white/70">
          <LogOut className="h-3.5 w-3.5" /> Cerrar sesión
        </button>
      </div>
    </Shell>
  );
}

function Shell({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-[100svh] w-full items-center justify-center px-4 py-10 text-white">
      <div className="w-full max-w-sm rounded-3xl border border-fuchsia-500/20 bg-gradient-to-br from-violet-600/10 via-fuchsia-500/5 to-transparent p-6 text-center">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full border border-fuchsia-500/25 bg-fuchsia-500/10">
          {icon}
        </div>
        <h1 className="text-xl font-bold">{title}</h1>
        {children}
      </div>
    </div>
  );
}
