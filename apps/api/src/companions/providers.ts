/**
 * Proveedores de IA para Acompañantes IA.
 *
 * Ambos se hablan con la API "compatible con OpenAI" (POST /chat/completions y
 * POST /images/generations). El proveedor elegido es SpicyAPI
 * (https://api.spicyapi.com/v1), pero sirve cualquiera con ese formato: se
 * cambia sólo con variables de entorno.
 *
 * El contenido explícito queda APAGADO salvo que se active a propósito con
 * AI_CHAT_ALLOW_EXPLICIT / AI_IMAGE_ALLOW_EXPLICIT, y sólo debe activarse con
 * un proveedor cuyos términos permitan expresamente contenido adulto.
 */
import { createHash } from "node:crypto";
import type { IntensityKey } from "./personas";

function env(name: string): string {
  return (process.env[name] || "").trim();
}

function flag(name: string): boolean {
  return /^(1|true|yes|si|sí)$/i.test(env(name));
}

function jsonEnv(name: string): Record<string, unknown> {
  const raw = env(name);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    console.error(`[ai-companions] ${name} no es JSON válido; se ignora`);
    return {};
  }
}

export function chatConfig() {
  const model = env("AI_CHAT_MODEL");
  return {
    baseUrl: env("AI_CHAT_API_URL").replace(/\/+$/, ""),
    apiKey: env("AI_CHAT_API_KEY"),
    model,
    /** Modelo para el plan VIP (p. ej. uno de mejor calidad). Si falta, se usa AI_CHAT_MODEL. */
    vipModel: env("AI_CHAT_MODEL_VIP") || model,
    /** Modelo barato para tareas internas (resúmenes, memoria, prompts de imagen). */
    utilityModel: env("AI_CHAT_UTILITY_MODEL") || model,
    allowExplicit: flag("AI_CHAT_ALLOW_EXPLICIT"),
    timeoutMs: Number(env("AI_CHAT_TIMEOUT_MS")) || 60_000,
    /** Parámetros propios del proveedor, p. ej. {"safety_mode":"companion"} en SpicyAPI. */
    extra: jsonEnv("AI_CHAT_EXTRA_JSON"),
  };
}

export function imageConfig() {
  return {
    baseUrl: env("AI_IMAGE_API_URL").replace(/\/+$/, ""),
    apiKey: env("AI_IMAGE_API_KEY"),
    model: env("AI_IMAGE_MODEL"),
    /** SpicyAPI usa "832*1216"; OpenAI y otros, "832x1216". */
    size: env("AI_IMAGE_SIZE") || "832x1216",
    /** Sólo se envía si se configura: SpicyAPI responde siempre con URL. */
    responseFormat: env("AI_IMAGE_RESPONSE_FORMAT"),
    allowExplicit: flag("AI_IMAGE_ALLOW_EXPLICIT"),
    timeoutMs: Number(env("AI_IMAGE_TIMEOUT_MS")) || 180_000,
    extra: jsonEnv("AI_IMAGE_EXTRA_JSON"),
  };
}

export function isChatConfigured(): boolean {
  const c = chatConfig();
  return Boolean(c.baseUrl && c.model);
}

export function isImageConfigured(): boolean {
  const c = imageConfig();
  return Boolean(c.baseUrl && c.model);
}

export function maxChatIntensity(): IntensityKey {
  return chatConfig().allowExplicit ? "explicito" : "picante";
}

export function maxImageIntensity(): IntensityKey {
  return imageConfig().allowExplicit ? "explicito" : "picante";
}

/**
 * Identificador opaco del usuario final para el proveedor (SpicyAPI lo usa
 * para sus límites y su moderación por usuario). Nunca se envía el id real
 * ni datos personales.
 */
export function providerUserId(userId: string): string {
  const salt = env("SESSION_SECRET") || "uzeed";
  return "u_" + createHash("sha256").update(`${salt}:${userId}`).digest("hex").slice(0, 32);
}

export class ProviderError extends Error {
  constructor(message: string, public status?: number) {
    super(message);
  }
}

/** El proveedor retuvo la salida por su propia moderación (se devuelve el cobro). */
export class ProviderWithheldError extends Error {
  constructor() {
    super("PROVIDER_WITHHELD");
  }
}

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

export async function chatComplete(
  messages: ChatMessage[],
  opts: { maxTokens?: number; temperature?: number; utility?: boolean; vip?: boolean; userId?: string; json?: boolean } = {},
): Promise<string> {
  const c = chatConfig();
  if (!c.baseUrl || !c.model) throw new ProviderError("AI_CHAT_NOT_CONFIGURED");

  const res = await fetch(`${c.baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(c.apiKey ? { Authorization: `Bearer ${c.apiKey}` } : {}),
    },
    body: JSON.stringify({
      ...(opts.utility ? {} : c.extra),
      model: opts.utility ? c.utilityModel : opts.vip ? c.vipModel : c.model,
      messages,
      max_tokens: opts.maxTokens ?? 500,
      temperature: opts.temperature ?? 0.9,
      ...(opts.json ? { response_format: { type: "json_object" } } : {}),
      ...(opts.userId ? { user: providerUserId(opts.userId) } : {}),
    }),
    signal: AbortSignal.timeout(c.timeoutMs),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new ProviderError(`chat provider ${res.status}: ${body.slice(0, 300)}`, res.status);
  }
  const data = (await res.json()) as any;
  if (typeof data?.cost_usd === "number") {
    console.log(`[ai-companions] chat${opts.utility ? " (interno)" : ""} costo USD ${data.cost_usd}`);
  }
  const text = data?.choices?.[0]?.message?.content;
  if (typeof text !== "string" || !text.trim()) throw new ProviderError("chat provider: respuesta vacía");
  return text.trim();
}

export async function generateImage(params: {
  prompt: string;
  negativePrompt: string;
  seed: number;
  userId?: string;
}): Promise<{ buffer: Buffer; costUsd: number | null }> {
  const c = imageConfig();
  if (!c.baseUrl || !c.model) throw new ProviderError("AI_IMAGE_NOT_CONFIGURED");

  const res = await fetch(`${c.baseUrl}/images/generations`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(c.apiKey ? { Authorization: `Bearer ${c.apiKey}` } : {}),
    },
    body: JSON.stringify({
      ...c.extra,
      model: c.model,
      prompt: params.prompt,
      negative_prompt: params.negativePrompt,
      seed: params.seed,
      n: 1,
      size: c.size,
      ...(c.responseFormat ? { response_format: c.responseFormat } : {}),
      ...(params.userId ? { user: providerUserId(params.userId) } : {}),
    }),
    signal: AbortSignal.timeout(c.timeoutMs),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new ProviderError(`image provider ${res.status}: ${body.slice(0, 300)}`, res.status);
  }
  const data = (await res.json()) as any;
  const costUsd = typeof data?.cost_usd === "number" ? data.cost_usd : null;
  const item = data?.data?.[0];

  if (!item && Number(data?.withheld) > 0) throw new ProviderWithheldError();

  if (item?.b64_json) {
    return { buffer: Buffer.from(String(item.b64_json), "base64"), costUsd };
  }
  if (typeof item?.url === "string" && /^https:\/\//.test(item.url)) {
    // Se descarga y se guarda en nuestro almacenamiento privado: la URL del
    // proveedor nunca llega al navegador.
    const img = await fetch(item.url, { signal: AbortSignal.timeout(60_000) });
    if (!img.ok) throw new ProviderError(`image download ${img.status}`);
    const mimeType = img.headers.get("content-type") || "";
    if (mimeType && !mimeType.startsWith("image/")) throw new ProviderError("image download: no es una imagen");
    return { buffer: Buffer.from(await img.arrayBuffer()), costUsd };
  }
  throw new ProviderError("image provider: respuesta sin imagen");
}
