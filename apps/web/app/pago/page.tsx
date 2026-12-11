"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  CreditCard, CheckCircle, Loader2, ChevronLeft,
  AlertCircle, Shield, Zap, RefreshCw, Landmark, MessageCircle,
} from "lucide-react";
import { apiFetch } from "../../lib/api";
import { useBillingPublic } from "../../lib/billingPublic";
import useSubscriptionStatus from "../../hooks/useSubscriptionStatus";
import useMe from "../../hooks/useMe";
import BankData from "../../components/marketplace/BankData";
import type { MarketTransferData } from "../../lib/marketplace";
import TrialContactsMeter from "../../components/billing/TrialContactsMeter";

type Tab = "pac" | "flow" | "transfer";

type TransferInfo = {
  available: boolean;
  priceClp: number;
  whatsapp: string | null;
  transferData: MarketTransferData | null;
};

export default function PagoPage() {
  const router = useRouter();
  const { me } = useMe();
  const { status: sub, loading: subLoading, refetch: refetchSub } = useSubscriptionStatus();

  // Abre en el pago único con Flow: es el más directo (paga y queda activa)
  // y no pide dejar la tarjeta inscrita. El PAC sigue a un toque.
  const [tab, setTab] = useState<Tab>("flow");

  // PAC subscription state
  const [pacBusy, setPacBusy] = useState(false);
  const [pacError, setPacError] = useState<string | null>(null);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelDone, setCancelDone] = useState(false);
  const [cancelMsg, setCancelMsg] = useState<string | null>(null);

  // Flow payment state
  const [flowBusy, setFlowBusy] = useState(false);
  const [flowError, setFlowError] = useState<string | null>(null);

  // Transferencia: datos de UZEED y WhatsApp donde se manda el comprobante
  const [transfer, setTransfer] = useState<TransferInfo | null>(null);
  const [transferBusy, setTransferBusy] = useState(false);
  const [transferError, setTransferError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<TransferInfo>("/billing/transfer-info")
      .then(setTransfer)
      .catch(() => setTransfer(null));
  }, []);

  const user = me?.user;
  // Tarifa vigente de la configuración de cobro (nunca un número fijo).
  const billingPublic = useBillingPublic();
  const price = sub?.subscriptionPrice ?? billingPublic?.priceClp ?? 0;
  // Mientras carga no se inventa un monto: se muestra "…".
  const priceText = price ? price.toLocaleString("es-CL") : "…";
  const isActive = sub?.isActive;
  const hasPAC = sub?.flowSubscriptionId && sub?.flowSubscriptionStatus === "active";
  const isTrialPeriod = sub?.trialActive && !sub?.membershipActive;
  // Bono por registrar la tarjeta: días extra de prueba y fecha del primer cobro.
  const cardBonusDays = sub?.cardTrial?.bonusDays ?? 0;
  const cardBonusEnds = sub?.cardTrial?.bonusEndsAt
    ? new Date(sub.cardTrial.bonusEndsAt).toLocaleDateString("es-CL", { day: "numeric", month: "long" })
    : null;

  // ── PAC: Step 1 — Register card (redirects to Flow) ──────────────
  const handleStartPAC = async () => {
    setPacError(null);
    setPacBusy(true);
    try {
      const data = await apiFetch<{ url: string; token: string }>("/billing/subscription/register-card", {
        method: "POST",
        body: JSON.stringify({}),
      });
      if (data?.url) {
        window.location.href = data.url;
      } else {
        setPacError("No se pudo iniciar el registro de tarjeta. Intenta de nuevo.");
      }
    } catch (err: any) {
      setPacError(err?.body?.message || err?.message || "Error al iniciar el registro de tarjeta.");
    } finally {
      setPacBusy(false);
    }
  };

  // ── Prueba sin tarjeta (perfil nuevo que todavía no elige) ─────────
  const [freeBusy, setFreeBusy] = useState(false);
  const handleFreeTrial = async () => {
    setPacError(null);
    setFreeBusy(true);
    try {
      await apiFetch("/billing/trial/start-free", { method: "POST", body: JSON.stringify({}) });
      router.push("/cuenta");
    } catch (err: any) {
      setPacError(err?.body?.message || "No se pudo activar tu prueba. Intenta de nuevo.");
      setFreeBusy(false);
    }
  };

  // ── Cancel PAC ───────────────────────────────────────────────────
  const handleCancelPAC = async () => {
    setCancelBusy(true);
    try {
      const r = await apiFetch<{ message?: string }>("/billing/subscription/cancel", { method: "POST" });
      setCancelMsg(r?.message || null);
      setCancelDone(true);
      refetchSub();
    } catch (err: any) {
      setPacError(err?.body?.message || err?.message || "Error al cancelar la suscripción.");
    } finally {
      setCancelBusy(false);
    }
  };

  // ── Flow payment ──────────────────────────────────────────────────
  const handleFlowPay = async () => {
    setFlowError(null);
    setFlowBusy(true);
    try {
      const data = await apiFetch<{ url: string }>("/billing/payment/flow", {
        method: "POST",
        body: JSON.stringify({}),
      });
      if (data?.url) {
        window.location.href = data.url;
      } else {
        setFlowError("No se pudo obtener la URL de pago. Intenta de nuevo.");
      }
    } catch (err: any) {
      setFlowError(err?.body?.message || err?.message || "Error al iniciar el pago con Flow.");
    } finally {
      setFlowBusy(false);
    }
  };

  // ── Transferencia: registra el pago pendiente y abre WhatsApp con el mensaje
  const handleTransferWhatsapp = async () => {
    if (!transfer?.whatsapp) return;
    setTransferError(null);
    setTransferBusy(true);
    try {
      await apiFetch("/billing/payment/transfer", {
        method: "POST",
        body: JSON.stringify({ channel: "whatsapp" }),
      });
      const who = user?.username ? `@${user.username}` : user?.email || "";
      const text =
        `Hola UZEED, envío el comprobante de transferencia de $${transfer.priceClp.toLocaleString("es-CL")} ` +
        `por la membresía mensual de ${who}${user?.email ? ` (${user.email})` : ""}.`;
      window.location.href = `https://wa.me/${transfer.whatsapp}?text=${encodeURIComponent(text)}`;
    } catch (err: any) {
      setTransferError(err?.body?.message || err?.message || "No se pudo registrar la transferencia.");
    } finally {
      setTransferBusy(false);
    }
  };

  if (!subLoading && sub?.billingEnabled === false) {
    return (
      <div className="mx-auto max-w-lg px-4 py-6 pb-24">
        <Link href="/cuenta" className="mb-5 inline-flex items-center gap-1.5 text-xs text-white/40 hover:text-white/70 transition">
          <ChevronLeft className="h-3.5 w-3.5" /> Volver a mi cuenta
        </Link>
        <div className="rounded-3xl border border-emerald-500/20 bg-emerald-500/[0.06] p-6 text-center">
          <CheckCircle className="mx-auto mb-3 h-8 w-8 text-emerald-400" />
          <h1 className="text-xl font-bold tracking-tight">Por ahora publicar es gratis</h1>
          <p className="mt-2 text-sm text-white/55">
            Tu perfil está visible sin pagar nada. Cuando empiece el cobro te avisaremos con tiempo para que actives tu plan.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-lg px-4 py-6 pb-24">
      {/* Back */}
      <Link href="/cuenta" className="mb-5 inline-flex items-center gap-1.5 text-xs text-white/40 hover:text-white/70 transition">
        <ChevronLeft className="h-3.5 w-3.5" /> Volver a mi cuenta
      </Link>

      {/* Plan card */}
      <div className="mb-6 rounded-3xl border border-fuchsia-500/20 bg-gradient-to-br from-violet-600/10 via-fuchsia-500/5 to-transparent p-5 relative overflow-hidden">
        <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-fuchsia-400/50 to-transparent" />
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-widest text-fuchsia-400/70 mb-1">Plan Profesional</p>
            <h1 className="text-2xl font-bold tracking-tight">
              ${priceText}
              <span className="text-base font-normal text-white/40 ml-1">CLP/mes</span>
            </h1>
            {isActive && sub?.daysRemaining ? (
              <p className="mt-1 text-xs text-emerald-400 flex items-center gap-1">
                <CheckCircle className="h-3 w-3" />
                Activa — vence en {sub.daysRemaining} días
                {hasPAC && <span className="text-fuchsia-400 ml-1">(renovación automática)</span>}
              </p>
            ) : sub?.inGrace && sub?.graceEndsAt ? (
              <p className="mt-1 text-xs text-amber-300">
                Tu perfil sigue visible hasta el{" "}
                {new Date(sub.graceEndsAt).toLocaleDateString("es-CL", { day: "numeric", month: "long" })}. Activa tu plan antes.
              </p>
            ) : (
              <p className="mt-1 text-xs text-white/40">Renueva tu suscripción mensual</p>
            )}
          </div>
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-fuchsia-500/10 border border-fuchsia-500/20">
            <Zap className="h-6 w-6 text-fuchsia-400" />
          </div>
        </div>
        <TrialContactsMeter contacts={sub?.trialContacts} className="mt-4" />

        {/* Included */}
        <ul className="mt-4 space-y-1.5">
          {["Perfil visible en directorio y búsquedas", "Mensajes directos con clientes", "Estadísticas de visitas", "Soporte prioritario"].map((item) => (
            <li key={item} className="flex items-center gap-2 text-xs text-white/60">
              <CheckCircle className="h-3.5 w-3.5 text-fuchsia-400 shrink-0" />
              {item}
            </li>
          ))}
        </ul>
      </div>

      {/* Active PAC info banner */}
      {hasPAC && !cancelDone && (
        <div className="mb-4 rounded-2xl border border-emerald-500/20 bg-emerald-500/[0.06] p-4 space-y-3">
          <div className="flex items-center gap-2">
            <RefreshCw className="h-4 w-4 text-emerald-400" />
            <p className="text-sm font-medium text-emerald-300">Pago automático activo</p>
          </div>
          <p className="text-xs text-white/50">
            {sub?.flowCardType && sub?.flowCardLast4
              ? `${sub.flowCardType} terminada en ${sub.flowCardLast4} — tu plan se renueva automáticamente cada mes.`
              : "Tu plan se renueva automáticamente cada mes. No necesitas hacer nada."}
          </p>
          <button
            onClick={handleCancelPAC}
            disabled={cancelBusy}
            className="text-xs text-red-400/70 hover:text-red-400 transition underline underline-offset-2"
          >
            {cancelBusy ? "Cancelando..." : "Cancelar pago automático"}
          </button>
        </div>
      )}

      {cancelDone && (
        <div className="mb-4 rounded-2xl border border-amber-500/20 bg-amber-500/[0.06] p-4">
          <p className="text-sm text-amber-300">
            {cancelMsg || "Suscripción cancelada. Mantendrás acceso hasta el fin del periodo actual."}
          </p>
        </div>
      )}

      {/* Payment method selector — only show if no active PAC */}
      {!hasPAC && (
        <>
          <div className="mb-4 flex rounded-2xl border border-white/[0.06] bg-white/[0.02] p-1 gap-1">
            <button
              type="button"
              onClick={() => setTab("pac")}
              className={`flex-1 flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-medium transition-all ${
                tab === "pac"
                  ? "bg-fuchsia-500/15 text-fuchsia-300 border border-fuchsia-500/25"
                  : "text-white/40 hover:text-white/60"
              }`}
            >
              <RefreshCw className="h-4 w-4" />
              PAC
            </button>
            <button
              type="button"
              onClick={() => setTab("flow")}
              className={`flex-1 flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-medium transition-all ${
                tab === "flow"
                  ? "bg-fuchsia-500/15 text-fuchsia-300 border border-fuchsia-500/25"
                  : "text-white/40 hover:text-white/60"
              }`}
            >
              <CreditCard className="h-4 w-4" />
              Pago único
            </button>
            {transfer?.available && (
              <button
                type="button"
                onClick={() => setTab("transfer")}
                className={`flex-1 flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-medium transition-all ${
                  tab === "transfer"
                    ? "bg-fuchsia-500/15 text-fuchsia-300 border border-fuchsia-500/25"
                    : "text-white/40 hover:text-white/60"
                }`}
              >
                <Landmark className="h-4 w-4" />
                Transferencia
              </button>
            )}
          </div>

          {/* ── PAC tab ── */}
          {tab === "pac" && (
            <div className="rounded-3xl border border-white/[0.07] bg-white/[0.02] p-5 space-y-4">
              <div>
                <h2 className="text-sm font-semibold mb-1">Pago Automatico con Cargo (PAC)</h2>
                <p className="text-xs text-white/50">
                  Registra tu tarjeta y activa el cobro automatico mensual.
                  Se cargara automaticamente cada mes sin que tengas que hacer nada.
                </p>
              </div>

              {cardBonusDays > 0 && cardBonusEnds && (
                <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/[0.07] p-3">
                  <p className="text-sm font-semibold text-emerald-300">
                    {sub?.needsTrialChoice ? `${cardBonusDays} días gratis con tu tarjeta` : `Te regalamos ${cardBonusDays} días más`}
                  </p>
                  <p className="mt-1 text-xs text-white/55">
                    Registra tu tarjeta y tu perfil {sub?.needsTrialChoice ? "queda" : "sigue"} gratis hasta el {cardBonusEnds}. El primer cobro de $
                    {priceText} es ese día.{" "}
                    {sub?.needsTrialChoice
                      ? "Puedes cancelar antes sin pagar nada."
                      : "Si cancelas antes, no pagas nada y vuelves a tu prueba normal."}
                  </p>
                </div>
              )}

              <div className="rounded-2xl border border-fuchsia-500/10 bg-fuchsia-500/[0.04] p-3 space-y-2">
                <div className="flex items-center gap-2 text-xs text-fuchsia-300">
                  <CheckCircle className="h-3.5 w-3.5 shrink-0" />
                  Renovación automática mensual
                </div>
                <div className="flex items-center gap-2 text-xs text-fuchsia-300">
                  <CheckCircle className="h-3.5 w-3.5 shrink-0" />
                  Cancela cuando quieras, sin penalización
                </div>
                <div className="flex items-center gap-2 text-xs text-fuchsia-300">
                  <Shield className="h-3.5 w-3.5 shrink-0" />
                  Pago seguro via Flow.cl
                </div>
              </div>

              {pacError && (
                <div className="flex items-start gap-2 rounded-xl bg-red-500/10 border border-red-500/20 px-3 py-2.5 text-xs text-red-300">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  {pacError}
                </div>
              )}

              <button
                onClick={handleStartPAC}
                disabled={pacBusy}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-fuchsia-600 px-5 py-3.5 text-sm font-semibold text-white transition-all hover:shadow-[0_0_24px_rgba(168,85,247,0.35)] disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {pacBusy ? (
                  <><Loader2 className="h-4 w-4 animate-spin" /> Redirigiendo a Flow...</>
                ) : (
                  <><CreditCard className="h-4 w-4" />{" "}
                    {cardBonusDays > 0
                      ? sub?.needsTrialChoice
                        ? `Registrar tarjeta y tener ${cardBonusDays} días gratis`
                        : `Registrar tarjeta (+${cardBonusDays} días gratis)`
                      : `Registrar tarjeta y activar PAC — $${priceText}/mes`}
                  </>
                )}
              </button>

              {sub?.needsTrialChoice && (
                <button
                  type="button"
                  onClick={handleFreeTrial}
                  disabled={pacBusy || freeBusy}
                  className="w-full text-center text-xs text-white/45 underline underline-offset-4 transition hover:text-white/75 disabled:opacity-50"
                >
                  {freeBusy ? "Activando…" : `Prefiero no dejar tarjeta: ${sub?.cardTrial?.trialDays ?? 14} días gratis`}
                </button>
              )}
            </div>
          )}

          {/* ── Transferencia: comprobante por WhatsApp ── */}
          {tab === "transfer" && transfer?.available && transfer.transferData && (
            <div className="rounded-3xl border border-white/[0.07] bg-white/[0.02] p-5 space-y-4">
              <div>
                <h2 className="text-sm font-semibold mb-1">Transferencia bancaria</h2>
                <p className="text-xs text-white/50">
                  Transfiere ${transfer.priceClp.toLocaleString("es-CL")} a la cuenta de UZEED y envíanos el comprobante por
                  WhatsApp. Activamos tu membresía por 30 días apenas lo revisemos.
                </p>
              </div>

              <BankData data={transfer.transferData} code={user?.username ? `@${user.username}` : "Membresía UZEED"} />

              {transferError && (
                <div className="flex items-start gap-2 rounded-xl bg-red-500/10 border border-red-500/20 px-3 py-2.5 text-xs text-red-300">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  {transferError}
                </div>
              )}

              <button
                onClick={handleTransferWhatsapp}
                disabled={transferBusy}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-[#25D366] px-5 py-3.5 text-sm font-semibold text-black transition-all hover:brightness-110 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {transferBusy ? (
                  <><Loader2 className="h-4 w-4 animate-spin" /> Abriendo WhatsApp...</>
                ) : (
                  <><MessageCircle className="h-4 w-4" /> Ya transferí: enviar comprobante por WhatsApp</>
                )}
              </button>
              <p className="text-[11px] text-white/35">
                Adjunta la foto o captura del comprobante en el chat que se abre.
              </p>
            </div>
          )}

          {/* ── Flow one-time tab ── */}
          {tab === "flow" && (
            <div className="rounded-3xl border border-white/[0.07] bg-white/[0.02] p-5 space-y-4">
              <div>
                <h2 className="text-sm font-semibold mb-1">Pago único con Flow.cl</h2>
                <p className="text-xs text-white/50">
                  Paga un mes con tarjeta de crédito, débito o transferencia bancaria. Deberás renovar manualmente cada mes.
                </p>
              </div>

              {/* Trust badges */}
              <div className="flex items-center gap-3 flex-wrap">
                {["Tarjeta débito/crédito", "Transferencia online", "Pago seguro SSL"].map((badge) => (
                  <span key={badge} className="inline-flex items-center gap-1 text-[10px] text-white/35 border border-white/[0.06] rounded-full px-2 py-0.5">
                    <Shield className="h-2.5 w-2.5" />
                    {badge}
                  </span>
                ))}
              </div>

              {user?.email && (
                <p className="text-xs text-white/40">
                  Se enviará el comprobante a: <span className="text-white/70">{user.email}</span>
                </p>
              )}

              {flowError && (
                <div className="flex items-start gap-2 rounded-xl bg-red-500/10 border border-red-500/20 px-3 py-2.5 text-xs text-red-300">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  {flowError}
                </div>
              )}

              <button
                onClick={handleFlowPay}
                disabled={flowBusy}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-fuchsia-600 px-5 py-3.5 text-sm font-semibold text-white transition-all hover:shadow-[0_0_24px_rgba(168,85,247,0.35)] disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {flowBusy ? (
                  <><Loader2 className="h-4 w-4 animate-spin" /> Redirigiendo a Flow...</>
                ) : (
                  <><CreditCard className="h-4 w-4" /> Pagar ${priceText} con Flow</>
                )}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
