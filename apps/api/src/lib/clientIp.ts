import { BlockList, isIP } from "net";
import type { NextFunction, Request, Response } from "express";

/**
 * IP real del visitante detrás de Cloudflare → Traefik (Coolify) → API.
 *
 * Con `trust proxy 1`, Express tomaba como IP la del nodo de Cloudflare: miles
 * de personas compartían esa IP, así que los límites contra fuerza bruta
 * (login, códigos, registros) se repartían entre todos y un atacante los
 * esquivaba mientras bloqueaba a usuarios legítimos.
 *
 * Regla, sin confiar en nada que el visitante pueda inventar:
 *  1. Se recorre la cadena (X-Forwarded-For + quien se conectó) de derecha a
 *     izquierda saltando las IPs privadas (Traefik y la red interna de Docker).
 *  2. La primera IP pública es quien se conectó a nuestro servidor.
 *  3. Si esa IP es de Cloudflare, la IP real es CF-Connecting-IP (la pone
 *     Cloudflare y pisa lo que mande el visitante).
 *  4. Si no es de Cloudflare (alguien entró directo al servidor), esa misma IP
 *     es el visitante: lo que haya escrito en las cabeceras se ignora.
 *
 * Rangos publicados por Cloudflare: https://www.cloudflare.com/ips/
 */
const CLOUDFLARE_V4 = [
  "173.245.48.0/20", "103.21.244.0/22", "103.22.200.0/22", "103.31.4.0/22",
  "141.101.64.0/18", "108.162.192.0/18", "190.93.240.0/20", "188.114.96.0/20",
  "197.234.240.0/22", "198.41.128.0/17", "162.158.0.0/15", "104.16.0.0/13",
  "104.24.0.0/14", "172.64.0.0/13", "131.0.72.0/22",
];
const CLOUDFLARE_V6 = [
  "2400:cb00::/32", "2606:4700::/32", "2803:f800::/32", "2405:b500::/32",
  "2405:8100::/32", "2a06:98c0::/29", "2c0f:f248::/32",
];
const PRIVATE_V4 = ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "127.0.0.0/8", "169.254.0.0/16", "100.64.0.0/10"];
const PRIVATE_V6 = ["::1/128", "fc00::/7", "fe80::/10"];

function buildList(v4: string[], v6: string[]): BlockList {
  const list = new BlockList();
  for (const c of v4) {
    const [a, p] = c.split("/");
    list.addSubnet(a, Number(p), "ipv4");
  }
  for (const c of v6) {
    const [a, p] = c.split("/");
    list.addSubnet(a, Number(p), "ipv6");
  }
  return list;
}

const cloudflare = buildList(CLOUDFLARE_V4, CLOUDFLARE_V6);
const privateNets = buildList(PRIVATE_V4, PRIVATE_V6);

/** "::ffff:1.2.3.4" → "1.2.3.4"; quita espacios. Devuelve null si no es IP. */
export function normalizeIp(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  let ip = raw.trim();
  if (ip.toLowerCase().startsWith("::ffff:") && isIP(ip.slice(7)) === 4) ip = ip.slice(7);
  return isIP(ip) ? ip : null;
}

function inList(list: BlockList, ip: string): boolean {
  return list.check(ip, isIP(ip) === 6 ? "ipv6" : "ipv4");
}

export function isCloudflareIp(ip: string): boolean {
  return inList(cloudflare, ip);
}

/** IP real del visitante según la regla de arriba. */
export function resolveClientIp(req: Request): string | null {
  const xff = typeof req.headers["x-forwarded-for"] === "string" ? req.headers["x-forwarded-for"].split(",") : [];
  const chain = [...xff, req.socket?.remoteAddress || ""].map(normalizeIp).filter((x): x is string => Boolean(x));
  let edge: string | null = null;
  for (let i = chain.length - 1; i >= 0; i--) {
    if (!inList(privateNets, chain[i])) {
      edge = chain[i];
      break;
    }
  }
  if (!edge) {
    // Toda la cadena es interna: o es tráfico propio (health checks, pruebas)
    // o Cloudflare llega por un túnel interno. Si viene CF-Connecting-IP se usa
    // esa (sólo puede ponerla algo de dentro de la red); si no, la interna.
    // Nunca se deja a todo el mundo con la misma IP: el límite general de la
    // API (600/min) bloquearía el sitio entero.
    return normalizeIp(req.headers["cf-connecting-ip"]) || chain[0] || null;
  }
  if (isCloudflareIp(edge)) return normalizeIp(req.headers["cf-connecting-ip"]) || edge;
  return edge;
}

/**
 * Reemplaza req.ip por la IP real para todo lo que viene después (límites de
 * intentos, bloqueos, registros). La IP que calculaba Express queda en
 * req.proxyIp por si algo la necesita (la lista de IPs del MCP).
 */
export function realClientIp(req: Request, _res: Response, next: NextFunction) {
  const previous = req.ip;
  const real = resolveClientIp(req);
  (req as any).proxyIp = previous;
  if (real) Object.defineProperty(req, "ip", { value: real, configurable: true, enumerable: true });
  next();
}
