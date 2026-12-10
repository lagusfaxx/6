/**
 * Freno para proveedores externos. Si un proveedor responde 403/429/503
 * (bloqueo, límite de peticiones o protección anti-bots), se deja de llamarlo
 * por un rato en vez de insistir: insistir alarga el bloqueo. Mientras tanto
 * los videos caen al proveedor de respaldo y los bloques de fotos se ocultan.
 */

// 10 min: con 30, un 503 aislado dejaba al proveedor fuera media hora.
const PAUSE_MS = 10 * 60 * 1000;
const pausedUntil = new Map<string, number>();

export function providerKey(url: string): string {
  const host = (() => {
    try {
      return new URL(url).hostname;
    } catch {
      return "";
    }
  })();
  if (host.endsWith("pornhub.com")) return "pornhub";
  if (host.endsWith("eporner.com")) return "eporner";
  return host;
}

export function assertNotPaused(key: string) {
  const until = pausedUntil.get(key) || 0;
  if (until > Date.now()) throw new Error("UPSTREAM_PAUSED");
}

export function noteUpstreamStatus(key: string, status: number) {
  if (status !== 403 && status !== 429 && status !== 503) return;
  const already = (pausedUntil.get(key) || 0) > Date.now();
  pausedUntil.set(key, Date.now() + PAUSE_MS);
  if (!already) console.warn(`[tube] ${key} respondió ${status}: en pausa 10 min (se usa el respaldo).`);
}

export function upstreamPauseStatus(): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const [k, until] of pausedUntil) out[k] = until > Date.now() ? new Date(until).toISOString() : null;
  return out;
}
