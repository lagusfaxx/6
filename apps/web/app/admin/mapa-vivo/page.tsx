"use client";

import "mapbox-gl/dist/mapbox-gl.css";
import type mapboxgl from "mapbox-gl";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Crosshair, Loader2, MapPinned, RefreshCw } from "lucide-react";
import { apiFetch } from "../../../lib/api";

/*
 * Mapa en vivo: conexiones de los últimos 10 minutos con su ubicación
 * aproximada. Nada de esto se guarda en la base; sale de la presencia en
 * memoria de la API. Ubicación: GPS que la persona ya compartió (~100 m),
 * dirección del perfil (profesionales y locales) o ciudad de la conexión.
 */

type Kind = "profesional" | "comercio" | "cliente" | "visitante";
type Source = "gps" | "perfil" | "ip";
type Point = {
  id: string;
  kind: Kind;
  lat: number;
  lng: number;
  source: Source;
  section: string;
  path: string;
  device: string | null;
  agoSec: number;
  live: boolean;
  city: string | null;
  user: { username: string; displayName: string | null } | null;
};
type LiveMap = {
  windowMin: number;
  total: number;
  counts: Record<Kind, number>;
  located: Record<Kind, number>;
  bySource: Record<Source, number>;
  points: Point[];
  at: string;
};

const KINDS: { key: Kind; label: string; color: string }[] = [
  { key: "profesional", label: "Profesionales", color: "#e879f9" },
  { key: "comercio", label: "Locales y tiendas", color: "#fbbf24" },
  { key: "cliente", label: "Clientes con cuenta", color: "#38bdf8" },
  { key: "visitante", label: "Visitantes sin cuenta", color: "#cbd5e1" },
];
const COLOR: Record<Kind, string> = Object.fromEntries(KINDS.map((k) => [k.key, k.color])) as Record<Kind, string>;
const SOURCE_LABEL: Record<Source, string> = { gps: "GPS (~100 m)", perfil: "Dirección del perfil", ip: "Ciudad de la conexión (aprox.)" };
const POLL_MS = 15_000;
const SANTIAGO: [number, number] = [-70.65, -33.45];

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const ago = (s: number) => (s < 60 ? `hace ${s} s` : `hace ${Math.floor(s / 60)} min`);

export default function MapaVivoPage() {
  const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN || "";
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<mapboxgl.Map | null>(null);
  const mapboxRef = useRef<typeof mapboxgl | null>(null);
  const popupRef = useRef<mapboxgl.Popup | null>(null);
  const fittedRef = useRef(false);
  const [ready, setReady] = useState(false);
  const [data, setData] = useState<LiveMap | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [hidden, setHidden] = useState<Set<Kind>>(new Set());
  const [onlyLive, setOnlyLive] = useState(false);
  /* En el teléfono la leyenda parte cerrada para no tapar el mapa. */
  const [legendOpen, setLegendOpen] = useState(true);
  useEffect(() => {
    if (window.innerWidth < 640) setLegendOpen(false);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await apiFetch<LiveMap>("/admin/insights/live-map"));
      setError(null);
    } catch (err: any) {
      setError(err?.body?.message || "No se pudo cargar el mapa.");
    } finally {
      setLoading(false);
    }
  }, []);

  /* Actualización cada 15 s con la pestaña visible. */
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let alive = true;
    const tick = async () => {
      if (document.visibilityState === "visible") await load();
      if (alive) timer = setTimeout(tick, POLL_MS);
    };
    tick();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [load]);

  /* Mapa */
  useEffect(() => {
    if (!token || !containerRef.current || mapRef.current) return;
    let active = true;
    (async () => {
      const mod = await import("mapbox-gl");
      const mapbox = (mod.default ?? mod) as typeof mapboxgl;
      if (!active || !containerRef.current) return;
      mapbox.accessToken = token;
      mapboxRef.current = mapbox;
      const map = new mapbox.Map({ container: containerRef.current, style: "mapbox://styles/mapbox/dark-v11", center: SANTIAGO, zoom: 10 });
      map.addControl(new mapbox.NavigationControl({ showCompass: false }), "top-right");
      map.addControl(new mapbox.FullscreenControl(), "top-right");
      mapRef.current = map;
      map.on("load", () => {
        map.addSource("people", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        const color: mapboxgl.ExpressionSpecification = ["match", ["get", "kind"], ...KINDS.flatMap((k) => [k.key, k.color]), "#ffffff"];
        // Halo: conectados ahora (señal en los últimos 2,5 min)
        map.addLayer({
          id: "people-halo",
          type: "circle",
          source: "people",
          filter: ["==", ["get", "live"], true],
          paint: { "circle-color": color, "circle-radius": ["interpolate", ["linear"], ["zoom"], 5, 7, 14, 16], "circle-opacity": 0.18, "circle-blur": 0.6 },
        });
        // Ubicación por IP: más grande y transparente (es aproximada)
        map.addLayer({
          id: "people-ip",
          type: "circle",
          source: "people",
          filter: ["==", ["get", "source"], "ip"],
          paint: {
            "circle-color": color,
            "circle-radius": ["interpolate", ["linear"], ["zoom"], 5, 4, 14, 9],
            "circle-opacity": 0.45,
            "circle-stroke-width": 1,
            "circle-stroke-color": color,
            "circle-stroke-opacity": 0.7,
          },
        });
        // GPS (relleno) y perfil (con borde blanco)
        map.addLayer({
          id: "people-exact",
          type: "circle",
          source: "people",
          filter: ["!=", ["get", "source"], "ip"],
          paint: {
            "circle-color": color,
            "circle-radius": ["interpolate", ["linear"], ["zoom"], 5, 4, 14, 8],
            "circle-opacity": 0.95,
            "circle-stroke-width": ["case", ["==", ["get", "source"], "perfil"], 2, 0.5],
            "circle-stroke-color": ["case", ["==", ["get", "source"], "perfil"], "#ffffff", "#0b0b12"],
          },
        });
        for (const layer of ["people-exact", "people-ip"]) {
          map.on("mouseenter", layer, () => (map.getCanvas().style.cursor = "pointer"));
          map.on("mouseleave", layer, () => (map.getCanvas().style.cursor = ""));
          map.on("click", layer, (e) => {
            const f = e.features?.[0];
            if (!f) return;
            const p = JSON.parse(String(f.properties?.json || "{}")) as Point;
            const who = p.user
              ? `${esc(p.user.displayName || p.user.username)} <a href="/profile/${encodeURIComponent(p.user.username)}" target="_blank" style="color:#f0abfc">@${esc(p.user.username)}</a>`
              : "Sin cuenta";
            popupRef.current?.remove();
            popupRef.current = new mapbox.Popup({ closeButton: true, maxWidth: "260px" })
              .setLngLat([p.lng, p.lat])
              .setHTML(
                `<div style="font:12px/1.45 system-ui;color:#111">
                  <div style="font-weight:700;color:${COLOR[p.kind]};filter:brightness(.7)">${esc(KINDS.find((k) => k.key === p.kind)!.label.replace(/s$/, ""))}</div>
                  <div>${who}</div>
                  <div><b>Está en:</b> ${esc(p.section)}<br/><span style="color:#666">${esc(p.path.slice(0, 60))}</span></div>
                  <div><b>Ubicación:</b> ${esc(SOURCE_LABEL[p.source])}${p.city ? ` · ${esc(p.city)}` : ""}</div>
                  <div><b>Aparato:</b> ${esc(p.device || "—")} · ${p.live ? "<b style=color:#059669>conectado ahora</b>" : ago(p.agoSec)}</div>
                </div>`,
              )
              .addTo(map);
          });
        }
        setReady(true);
      });
    })();
    return () => {
      active = false;
      popupRef.current?.remove();
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, [token]);

  const visible = useMemo(
    () => (data?.points || []).filter((p) => !hidden.has(p.kind) && (!onlyLive || p.live)),
    [data, hidden, onlyLive],
  );

  /* Puntos al mapa */
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const src = map.getSource("people") as mapboxgl.GeoJSONSource | undefined;
    src?.setData({
      type: "FeatureCollection",
      features: visible.map((p) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: [p.lng, p.lat] },
        properties: { kind: p.kind, source: p.source, live: p.live, json: JSON.stringify(p) },
      })),
    });
    if (!fittedRef.current && visible.length) {
      fittedRef.current = true;
      fitTo(visible);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, visible]);

  function fitTo(points: Point[]) {
    const map = mapRef.current;
    const mapbox = mapboxRef.current;
    if (!map || !mapbox || !points.length) return;
    const b = new mapbox.LngLatBounds();
    for (const p of points) b.extend([p.lng, p.lat]);
    map.fitBounds(b, { padding: 60, maxZoom: 12, duration: 600 });
  }

  const toggle = (k: Kind) =>
    setHidden((h) => {
      const n = new Set(h);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });

  const topCities = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of visible) if (p.city) m.set(p.city, (m.get(p.city) || 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  }, [visible]);
  const sinUbicacion = data ? data.total - data.points.length : 0;

  return (
    <div className="flex h-[100svh] flex-col bg-[#07070d] text-white">
      <header className="flex flex-wrap items-center gap-3 border-b border-white/[0.06] px-4 py-3">
        <Link href="/admin" className="rounded-lg p-1.5 text-white/50 hover:bg-white/5 hover:text-white" aria-label="Volver al panel">
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <MapPinned className="h-5 w-5 text-fuchsia-300" />
        <div className="min-w-0">
          <h1 className="text-[15px] font-bold leading-tight">Mapa en vivo</h1>
          <p className="text-[11px] text-white/45">
            Conexiones de los últimos {data?.windowMin ?? 10} min · se actualiza cada 15 s
            {data && ` · ${new Date(data.at).toLocaleTimeString("es-CL")}`}
          </p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <label className="flex items-center gap-1.5 text-[12px] text-white/70">
            <input type="checkbox" checked={onlyLive} onChange={(e) => setOnlyLive(e.target.checked)} className="accent-emerald-500" />
            Sólo conectados ahora
          </label>
          <button onClick={() => fitTo(visible)} className="rounded-lg border border-white/10 p-2 text-white/60 hover:text-white" title="Ajustar a los puntos">
            <Crosshair className="h-4 w-4" />
          </button>
          <button onClick={load} className="rounded-lg border border-white/10 p-2 text-white/60 hover:text-white" title="Actualizar">
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          </button>
        </div>
      </header>

      <div className="relative min-h-0 flex-1">
        {token ? (
          /* Envuelto: el CSS de Mapbox pone position:relative al contenedor del
             mapa y le quitaba el "absolute inset-0" (quedaba con alto 0). */
          <div className="absolute inset-0">
            <div ref={containerRef} className="h-full w-full" />
          </div>
        ) : (
          <p className="p-6 text-sm text-white/60">Falta NEXT_PUBLIC_MAPBOX_TOKEN para mostrar el mapa.</p>
        )}

        {/* Leyenda y conteos */}
        <div className={`absolute left-3 top-3 z-10 max-w-[calc(100%-70px)] rounded-2xl border border-white/10 bg-black/75 p-3 text-[12px] backdrop-blur ${legendOpen ? "w-[230px]" : "w-auto"}`}>
          <button
            type="button"
            onClick={() => setLegendOpen((o) => !o)}
            className="flex w-full items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-white/45"
            aria-expanded={legendOpen}
          >
            <span>{data ? `${data.total} conectados` : "Cargando…"}</span>
            <span className="flex items-center gap-1 normal-case tracking-normal">
              {!legendOpen &&
                KINDS.map((k) => (
                  <span key={k.key} className="flex items-center gap-0.5 text-white/70">
                    <span className="h-2 w-2 rounded-full" style={{ background: k.color }} />
                    {data?.counts[k.key] ?? 0}
                  </span>
                ))}
              <span className="ml-1 text-white/40">{legendOpen ? "▴" : "▾"}</span>
            </span>
          </button>
          {legendOpen && (
          <>
          <ul className="mt-2 space-y-1">
            {KINDS.map((k) => (
              <li key={k.key}>
                <button onClick={() => toggle(k.key)} className={`flex w-full items-center gap-2 rounded-md px-1 py-0.5 text-left hover:bg-white/5 ${hidden.has(k.key) ? "opacity-35" : ""}`}>
                  <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: k.color }} />
                  <span className="flex-1">{k.label}</span>
                  <span className="tabular-nums text-white/80">{data?.counts[k.key] ?? "—"}</span>
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-3 space-y-1 border-t border-white/10 pt-2 text-[11px] text-white/55">
            <p className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-white" /> GPS: {data?.bySource.gps ?? 0}</p>
            <p className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full border-2 border-white bg-fuchsia-400" /> Dirección del perfil: {data?.bySource.perfil ?? 0}</p>
            <p className="flex items-center gap-2"><span className="h-3 w-3 rounded-full border border-white/70 bg-white/40" /> Ciudad de la conexión: {data?.bySource.ip ?? 0}</p>
            {sinUbicacion > 0 && <p className="text-white/40">Sin ubicación: {sinUbicacion}</p>}
          </div>
          {topCities.length > 0 && (
            <div className="mt-3 border-t border-white/10 pt-2 text-[11px] text-white/55">
              {topCities.map(([c, n]) => (
                <p key={c} className="flex justify-between"><span className="truncate">{c}</span><span className="tabular-nums">{n}</span></p>
              ))}
            </div>
          )}
          </>
          )}
        </div>

        {error && <p className="absolute bottom-3 left-3 z-10 rounded-lg bg-red-500/20 px-3 py-2 text-[12px] text-red-200">{error}</p>}
        {data && data.bySource.ip === 0 && sinUbicacion > 0 && (
          <p className="absolute bottom-3 right-3 z-10 max-w-xs rounded-lg border border-amber-400/30 bg-black/80 px-3 py-2 text-[11px] text-amber-100">
            Los visitantes sin GPS no tienen ubicación: activa en Cloudflare <b>Rules → Transform Rules → Managed Transforms → “Add visitor location headers”</b>.
          </p>
        )}
      </div>
    </div>
  );
}
