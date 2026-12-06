"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "./api";

/**
 * Precio y días de prueba vigentes, leídos de la configuración de cobro
 * (GET /billing/public). Home, registro y planes los muestran desde aquí para
 * que nunca quede un número escrito a mano distinto del que se cobra.
 */
export type BillingPublic = {
  enabled: boolean;
  priceClp: number;
  trialDays: number;
  cardTrialDays: number;
  trialChoiceEnabled: boolean;
  /** La prueba termina al llegar a este número de clientes (0 = sin tope). */
  trialContactLimit?: number;
};

let cache: BillingPublic | null = null;
let inflight: Promise<BillingPublic | null> | null = null;

function load(): Promise<BillingPublic | null> {
  if (cache) return Promise.resolve(cache);
  if (!inflight) {
    inflight = apiFetch<BillingPublic>("/billing/public")
      .then((r) => (cache = r))
      .catch(() => null)
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

export function useBillingPublic(): BillingPublic | null {
  const [data, setData] = useState<BillingPublic | null>(cache);
  useEffect(() => {
    if (cache) return;
    let alive = true;
    load().then((r) => {
      if (alive && r) setData(r);
    });
    return () => {
      alive = false;
    };
  }, []);
  return data;
}

/** "30 días", "3 meses" (los meses sólo si es exacto y desde 60 días). */
export function trialLabel(days: number): string {
  if (days >= 60 && days % 30 === 0) return `${days / 30} meses`;
  return `${days} día${days === 1 ? "" : "s"}`;
}

/** Texto de la prueba gratis: "30 días gratis" (o "Prueba gratis" mientras carga). */
export function TrialText({ prefix = "", suffix = " gratis" }: { prefix?: string; suffix?: string }) {
  const b = useBillingPublic();
  if (!b) return <>{prefix}Prueba gratis</>;
  if (!b.enabled) return <>{prefix}Gratis</>;
  return (
    <>
      {prefix}
      {trialLabel(b.trialDays)}
      {suffix}
    </>
  );
}

/** " Hasta tus primeros 10 clientes." cuando la prueba tiene tope de contactos. */
export function TrialCapNote({ prefix = " " }: { prefix?: string }) {
  const b = useBillingPublic();
  const n = b?.enabled ? b.trialContactLimit ?? 0 : 0;
  if (n <= 0) return null;
  return <>{prefix}La prueba dura hasta tus primeros {n} clientes.</>;
}
