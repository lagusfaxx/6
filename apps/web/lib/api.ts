export type ApiError = { error: string; details?: any };

function normalizeBase(raw: string): string {
  const trimmed = (raw || "").trim().replace(/\/+$/, "");
  return trimmed;
}

export function getApiBase(): string {
  const envBase = normalizeBase(process.env.NEXT_PUBLIC_API_URL || "");
  if (typeof window === "undefined") {
    return envBase || "http://localhost:3001";
  }

  // Browser runtime:
  // - If env not set, infer api.<root-domain>
  // - If page is https but env is http, upgrade to https to avoid mixed content on desktop.
  const pageIsHttps = window.location.protocol === "https:";
  const host = window.location.hostname.replace(/^www\./, "");

  // Local development: use same host on port 3001
  const isLocal = /localhost|127\.0\.0\.1/.test(host);
  if (!envBase && isLocal) {
    return `${window.location.protocol}//${host}:3001`;
  }

  const inferred = `https://api.${host}`;

  let base = envBase || inferred;

  if (pageIsHttps && base.startsWith("http://")) {
    base = base.replace(/^http:\/\//, "https://");
  }

  // If someone accidentally shipped localhost in prod, fall back to inferred api host.
  if (pageIsHttps && /localhost|127\.0\.0\.1/.test(base)) {
    base = inferred;
  }

  return base;
}

export const API_URL = getApiBase();

export function resolveMediaUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = String(url).trim();
  if (!trimmed) return null;

  // Absolute URLs: keep as-is, but avoid mixed-content on https pages.
  if (trimmed.startsWith("blob:") || trimmed.startsWith("data:")) return trimmed;
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    if (typeof window !== "undefined" && window.location.protocol === "https:") {
      return trimmed.replace(/^http:\/\//, "https://");
    }
    return trimmed;
  }

  // Web-static assets (served by Next.js) must stay on the web origin.
  // Otherwise we'll rewrite "/brand/..." to the API domain and it 404s.
  if (
    trimmed.startsWith("/brand/") ||
    trimmed.startsWith("/icons/") ||
    trimmed.startsWith("/favicon") ||
    trimmed.startsWith("/_next/")
  ) {
    return trimmed;
  }

  const base = getApiBase();

  // Normalize to /path
  const path = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;

  // Uploads are served by the API under /uploads/*
  if (path.startsWith("/uploads/")) return `${base}${path}`;

  // Some records may store bare filenames (e.g. "avatar.jpg")
  // Detect this from the original, non-normalized value.
  if (!trimmed.includes("/")) return `${base}/uploads/${trimmed}`;

  return `${base}${path}`;
}


/* ─── Fotos en el tamaño justo (sin tocar las originales) ───
   Las fotos de perfil se subían a la web en tamaño completo (ej. 802×1200)
   para mostrarse en un círculo de 54 px o en una tarjeta. Pasan por el
   optimizador de Next (/_next/image), que achica y guarda en caché la
   versión pedida. La original no se modifica: si la versión achicada falla
   por cualquier motivo, `onError` vuelve a la original (lo de siempre). */

/** Anchos permitidos por next.config (deviceSizes + imageSizes). */
const IMAGE_WIDTHS = [64, 128, 256, 384, 640, 750, 828, 1080, 1200];

function isOptimizableUpload(src: string): URL | null {
  let u: URL;
  try {
    u = new URL(src);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const apiHost = (() => {
    try {
      return new URL(getApiBase()).hostname;
    } catch {
      return "";
    }
  })();
  if (u.hostname !== "api.uzeed.cl" && u.hostname !== apiHost) return null;
  if (!u.pathname.startsWith("/uploads/")) return null;
  // GIF animados y videos, tal cual.
  if (/\.(gif|mp4|webm|mov|m4v)$/i.test(u.pathname)) return null;
  return u;
}

/** URL de la foto achicada al ancho dado, o la original si no corresponde. */
export function optimizedImageUrl(src: string | null | undefined, width: number): string | null {
  if (!src) return null;
  const u = isOptimizableUpload(src);
  if (!u) return src;
  const w = IMAGE_WIDTHS.find((x) => x >= width) ?? 1200;
  // Calidad 80: a 70 la piel se veía algo más suave al ampliar. En un
  // sitio donde las fotos venden, se prefiere nitidez a unos KB menos.
  return `/_next/image?url=${encodeURIComponent(u.toString())}&w=${w}&q=80`;
}

/**
 * Props para un <img> con la foto achicada y respaldo a la original.
 * `widths`: anchos para el srcset; `sizes`: ancho en pantalla.
 */
export function optimizedImgProps(
  src: string,
  opts: { widths: number[]; sizes: string; onFinalError?: (img: HTMLImageElement) => void },
): { src: string; srcSet?: string; sizes?: string; onError: (e: { currentTarget: HTMLImageElement }) => void } {
  const u = isOptimizableUpload(src);
  if (!u) {
    return { src, onError: (e) => opts.onFinalError?.(e.currentTarget) };
  }
  const widths = opts.widths;
  return {
    src: optimizedImageUrl(src, widths[Math.min(1, widths.length - 1)]) || src,
    // Sin repetidos: dos anchos pedidos pueden caer en la misma versión.
    srcSet: [...new Set(widths.map((w) => IMAGE_WIDTHS.find((x) => x >= w) ?? 1200))]
      .map((w) => `${optimizedImageUrl(src, w)} ${w}w`)
      .join(", "),
    sizes: opts.sizes,
    onError: (e) => {
      const img = e.currentTarget;
      if (img.dataset.orig === "1") {
        opts.onFinalError?.(img);
        return;
      }
      // Falló la versión achicada: se muestra la original, como antes.
      img.dataset.orig = "1";
      img.removeAttribute("srcset");
      img.removeAttribute("sizes");
      img.src = src;
    },
  };
}

function flattenValidation(details: any): string | null {
  const fieldErrors = details?.fieldErrors as Record<string, string[] | undefined> | undefined;
  if (!fieldErrors) return null;
  const messages = Object.values(fieldErrors).flatMap((arr) => arr || []);
  if (!messages.length) return null;
  return messages.join(" ");
}

export class ApiHttpError extends Error {
  status: number;
  body: any;

  constructor(message: string, status: number, body: any) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

export function isAuthError(err: any): boolean {
  return Boolean(err && (err.status === 401 || err.status === 403));
}

export function friendlyErrorMessage(err: any): string {
  const status = err?.status;
  if (status === 429) return "Demasiadas solicitudes, intenta en unos segundos.";
  if (status === 401) return "Inicia sesión para continuar.";
  if (status === 403) return err?.body?.message || "No tienes permisos para realizar esta acción.";
  if (err?.body?.message) return err.body.message;
  const detailsMsg = flattenValidation(err?.body?.details);
  if (detailsMsg) return detailsMsg;
  const raw = err?.message || "Ocurrió un error";
  if (raw === "PROFILE_TYPE_INVALID") return "No pudimos crear tu cuenta: tipo de perfil inválido. Actualiza la página e intenta nuevamente.";
  if (raw === "CATEGORY_INVALID") return "La categoría seleccionada no existe. Actualiza la página e intenta nuevamente.";
  if (raw === "UNAUTHENTICATED") return "Inicia sesión para continuar.";
  return raw;
}

export function isRateLimitError(err: any): boolean {
  return Boolean(err && err.status === 429);
}

/** Validate redirect target is a safe relative path (prevents open redirect) */
export function safeRedirect(target: string | null | undefined, fallback = "/"): string {
  if (!target) return fallback;
  const trimmed = target.trim();
  // Only allow relative paths starting with /
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return fallback;
  // Block protocol-relative URLs and javascript: schemes
  try {
    const url = new URL(trimmed, "http://localhost");
    if (url.hostname !== "localhost") return fallback;
  } catch {
    return fallback;
  }
  return trimmed;
}

/* En registro e inicio de sesión se manda el id del navegador (el mismo de
   las estadísticas): la API lo usa para frenar perfiles creados en serie
   desde un mismo aparato. */
function authVisitorHeader(path: string): Record<string, string> {
  if (typeof window === "undefined" || !path.startsWith("/auth/")) return {};
  try {
    const vid = window.localStorage.getItem("uzeed_vid");
    return vid && /^[A-Za-z0-9-]{8,64}$/.test(vid) ? { "X-Uzeed-Vid": vid } : {};
  } catch {
    return {};
  }
}

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const base = getApiBase();
  const url = `${base}${path}`;
  const headers = {
    ...(init?.headers || {}),
    ...(init?.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
    ...authVisitorHeader(path),
  };
  const opts: RequestInit = { ...init, credentials: "include", headers };

  let res = await fetch(url, opts);

  // Retry once on 429, respecting Retry-After header
  if (res.status === 429) {
    const retryAfter = res.headers.get("Retry-After");
    const parsed = retryAfter ? parseInt(retryAfter, 10) : NaN;
    const delaySec = !isNaN(parsed) ? Math.max(1, Math.min(parsed, 5)) : 2;
    await new Promise((r) => setTimeout(r, delaySec * 1000));
    res = await fetch(url, opts);
  }

  if (!res.ok) {
    let body: any = null;
    try {
      body = await res.json();
    } catch {
      body = { error: `HTTP_${res.status}` };
    }
    const msg = (body && (body.error || body.message)) || `HTTP_${res.status}`;
    // Admin sessions with TOTP enrolled need to clear the challenge before
    // any /admin/* call succeeds. Bounce them to /login once — the login
    // page auto-detects the pending challenge and shows the TOTP form.
    if (
      typeof window !== "undefined" &&
      res.status === 401 &&
      (body?.error === "TWO_FACTOR_PENDING") &&
      !window.location.pathname.startsWith("/login")
    ) {
      const next = window.location.pathname + window.location.search;
      window.location.replace(`/login?next=${encodeURIComponent(next)}`);
    }
    throw new ApiHttpError(msg, res.status, body);
  }
  return (await res.json()) as T;
}

/**
 * POST multipart con avance de subida (fetch no informa el avance; XHR sí).
 * Devuelve y falla igual que apiFetch: ApiHttpError con el body del servidor,
 * o TypeError("Failed to fetch") si se corta la conexión.
 * onProgress recibe 0-100 mientras suben los bytes; al llegar a 100 el
 * servidor recién empieza a procesar las fotos.
 */
export function apiUpload<T>(path: string, form: FormData, onProgress?: (pct: number) => void): Promise<T> {
  const url = `${getApiBase()}${path}`;
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.withCredentials = true;
    for (const [k, v] of Object.entries(authVisitorHeader(path))) xhr.setRequestHeader(k, v);
    if (onProgress) {
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && e.total > 0) onProgress(Math.min(100, Math.round((e.loaded / e.total) * 100)));
      };
      xhr.upload.onload = () => onProgress(100);
    }
    xhr.onerror = () => reject(new TypeError("Failed to fetch"));
    xhr.ontimeout = () => reject(new TypeError("Failed to fetch"));
    xhr.onabort = () => reject(new TypeError("Failed to fetch"));
    xhr.onload = () => {
      let body: any = null;
      try {
        body = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        body = null;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(body as T);
        return;
      }
      if (!body) body = { error: `HTTP_${xhr.status}` };
      const msg = (body && (body.error || body.message)) || `HTTP_${xhr.status}`;
      reject(new ApiHttpError(msg, xhr.status, body));
    };
    xhr.send(form);
  });
}

/* ─── In-memory GET cache with TTL + promise dedup ─── */
const _cache = new Map<string, { data: any; ts: number }>();
const _inflight = new Map<string, Promise<any>>();
const DEFAULT_CACHE_TTL = 30_000; // 30 seconds

export function cachedApiFetch<T>(
  path: string,
  ttl: number = DEFAULT_CACHE_TTL,
): Promise<T> {
  const now = Date.now();
  const cached = _cache.get(path);
  if (cached && now - cached.ts < ttl) {
    return Promise.resolve(cached.data as T);
  }

  const inflight = _inflight.get(path);
  if (inflight) return inflight as Promise<T>;

  const promise = apiFetch<T>(path)
    .then((data) => {
      _cache.set(path, { data, ts: Date.now() });
      _inflight.delete(path);
      return data;
    })
    .catch((err) => {
      _inflight.delete(path);
      throw err;
    });

  _inflight.set(path, promise);
  return promise;
}
