/**
 * Datos públicos de cobro para componentes de servidor. Misma fuente que
 * useBillingPublic (GET /billing/public), así el precio y la prueba que se
 * muestran en las landings son los que de verdad se cobran.
 */
export type BillingPublicServer = {
  enabled: boolean;
  priceClp: number;
  trialDays: number;
  trialContactLimit: number;
};

const API =
  process.env.NEXT_PUBLIC_API_URL || process.env.API_URL || "https://api.uzeed.cl";

export async function getBillingPublicServer(): Promise<BillingPublicServer | null> {
  try {
    const res = await fetch(`${API.replace(/\/+$/, "")}/billing/public`, {
      next: { revalidate: 300 },
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return null;
    const d = await res.json();
    const priceClp = Number(d?.priceClp);
    if (!Number.isFinite(priceClp) || priceClp <= 0) return null;
    return {
      enabled: Boolean(d?.enabled),
      priceClp,
      trialDays: Math.max(0, Number(d?.trialDays) || 0),
      trialContactLimit: Math.max(0, Number(d?.trialContactLimit) || 0),
    };
  } catch {
    return null;
  }
}

export function formatClp(n: number): string {
  return `$${Math.round(n).toLocaleString("es-CL")}`;
}

/** "14 días o hasta tus primeros 10 contactos, lo que ocurra primero". */
export function trialText(b: BillingPublicServer | null): string {
  if (!b || b.trialDays <= 0) return "un periodo de prueba";
  const days = `${b.trialDays} días`;
  if (b.trialContactLimit > 0) {
    return `${days} o hasta tus primeros ${b.trialContactLimit} contactos, lo que ocurra primero`;
  }
  return days;
}

/** "$6.990 al mes" o, si no se pudo leer, un texto sin cifras. */
export function priceText(b: BillingPublicServer | null): string {
  return b ? `${formatClp(b.priceClp)} al mes` : "un plan mensual";
}

/** Reemplaza {precio} y {prueba} en los textos de las landings. */
export function fillBilling(text: string, b: BillingPublicServer | null): string {
  return text.replace(/\{precio\}/g, priceText(b)).replace(/\{prueba\}/g, trialText(b));
}
