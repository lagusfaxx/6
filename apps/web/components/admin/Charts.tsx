"use client";

import { useRef, useState } from "react";

/**
 * Gráficos livianos en SVG para el panel (sin dependencias). Se adaptan al
 * ancho del contenedor (teléfono incluido) y muestran el valor al tocar o
 * pasar el mouse. Colores validados contra el fondo oscuro del admin
 * (#0a0b14): fucsia #c026d3 y ámbar #d97706 (pasan las pruebas de daltonismo).
 */

export const SERIES = { fuchsia: "#c026d3", amber: "#d97706", emerald: "#10b981", prev: "#6b6d80" } as const;

type Point = { label: string } & Record<string, number | string | null>;

const H = 160;
const PAD_TOP = 12;
const PAD_BOTTOM = 22;

function niceMax(v: number) {
  if (v <= 4) return 4;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

/** Índice del punto más cercano al puntero. */
function useHover(count: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [idx, setIdx] = useState<number | null>(null);
  const onMove = (clientX: number) => {
    const el = ref.current;
    if (!el || count === 0) return;
    const r = el.getBoundingClientRect();
    const x = Math.min(Math.max(clientX - r.left, 0), r.width);
    setIdx(Math.min(count - 1, Math.max(0, Math.round((x / r.width) * (count - 1)))));
  };
  const handlers = {
    onPointerMove: (e: React.PointerEvent) => onMove(e.clientX),
    onPointerDown: (e: React.PointerEvent) => onMove(e.clientX),
    onPointerLeave: () => setIdx(null),
  };
  return { ref, idx, handlers };
}

function Tooltip({ x, children }: { x: number; children: React.ReactNode }) {
  // x en 0..1: se ancla a la izquierda o derecha para no salirse en el teléfono.
  const right = x > 0.6;
  return (
    <div
      className="pointer-events-none absolute top-0 z-10 min-w-[7rem] rounded-lg border border-white/10 bg-[#14152a]/95 px-2.5 py-1.5 text-[11px] shadow-xl backdrop-blur"
      style={right ? { right: `${(1 - x) * 100}%`, marginRight: 8 } : { left: `${x * 100}%`, marginLeft: 8 }}
    >
      {children}
    </div>
  );
}

const fmt = (n: number) => n.toLocaleString("es-CL");

/** Línea con área: periodo actual y, punteado, el anterior. Un solo eje. */
export function TrendChart({
  data,
  valueKey,
  prevKey,
  color = SERIES.fuchsia,
  name,
  prevName = "Periodo anterior",
}: {
  data: Point[];
  valueKey: string;
  prevKey?: string;
  color?: string;
  name: string;
  prevName?: string;
}) {
  const { ref, idx, handlers } = useHover(data.length);
  const vals = data.map((d) => Number(d[valueKey]) || 0);
  const prevs = prevKey ? data.map((d) => (d[prevKey] == null ? null : Number(d[prevKey]))) : [];
  const max = niceMax(Math.max(1, ...vals, ...prevs.map((v) => v ?? 0)));
  const W = 100;
  const innerH = H - PAD_TOP - PAD_BOTTOM;
  const x = (i: number) => (data.length <= 1 ? W / 2 : (i / (data.length - 1)) * W);
  const y = (v: number) => PAD_TOP + innerH - (v / max) * innerH;
  const line = (arr: (number | null)[]) =>
    arr.map((v, i) => (v == null ? "" : `${i === 0 || arr[i - 1] == null ? "M" : "L"}${x(i)},${y(v)}`)).join(" ");
  const area = `${line(vals)} L${x(vals.length - 1)},${y(0)} L${x(0)},${y(0)} Z`;
  const ticks = data.length <= 8 ? data.map((_, i) => i) : [0, Math.round((data.length - 1) / 2), data.length - 1];
  const gid = `g-${valueKey}-${color.slice(1)}`;

  return (
    <div>
      {prevKey && (
        <div className="mb-2 flex items-center gap-4 text-[11px] text-white/55">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-4 rounded" style={{ background: color }} /> {name}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0 w-4 border-t-2 border-dashed" style={{ borderColor: SERIES.prev }} /> {prevName}
          </span>
        </div>
      )}
      <div ref={ref} className="relative touch-pan-y select-none" {...handlers}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="block h-40 w-full overflow-visible">
          <defs>
            <linearGradient id={gid} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity="0.28" />
              <stop offset="100%" stopColor={color} stopOpacity="0" />
            </linearGradient>
          </defs>
          {[0.25, 0.5, 0.75, 1].map((f) => (
            <line key={f} x1="0" x2={W} y1={y(max * f)} y2={y(max * f)} stroke="rgba(255,255,255,0.06)" vectorEffect="non-scaling-stroke" />
          ))}
          <line x1="0" x2={W} y1={y(0)} y2={y(0)} stroke="rgba(255,255,255,0.14)" vectorEffect="non-scaling-stroke" />
          {prevKey && (
            <path d={line(prevs)} fill="none" stroke={SERIES.prev} strokeWidth="1.5" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
          )}
          <path d={area} fill={`url(#${gid})`} />
          <path d={line(vals)} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          {idx != null && (
            <line x1={x(idx)} x2={x(idx)} y1={PAD_TOP} y2={y(0)} stroke="rgba(255,255,255,0.3)" vectorEffect="non-scaling-stroke" />
          )}
        </svg>
        {/* Marcador y ejes en HTML para que no se deformen con el ancho. */}
        {idx != null && (
          <span
            className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#0a0b14]"
            style={{ left: `${(x(idx) / W) * 100}%`, top: `${(y(vals[idx]) / H) * 100}%`, background: color }}
          />
        )}
        <span className="pointer-events-none absolute right-0 text-[10px] tabular-nums text-white/30" style={{ top: `${(y(max) / H) * 100}%`, transform: "translateY(-120%)" }}>
          {fmt(max)}
        </span>
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-4 text-[10px] text-white/35">
          {ticks.map((i) => (
            <span
              key={i}
              className="absolute whitespace-nowrap"
              style={{ left: `${(x(i) / W) * 100}%`, transform: i === 0 ? "none" : i === data.length - 1 ? "translateX(-100%)" : "translateX(-50%)" }}
            >
              {String(data[i]?.label ?? "")}
            </span>
          ))}
        </div>
        {idx != null && (
          <Tooltip x={x(idx) / W}>
            <p className="font-semibold text-white/85">{String(data[idx].label)}</p>
            <p className="mt-0.5 flex items-center gap-1.5 text-white/75">
              <span className="h-2 w-2 rounded-full" style={{ background: color }} /> {name}: <b className="tabular-nums text-white">{fmt(vals[idx])}</b>
            </p>
            {prevKey && prevs[idx] != null && (
              <p className="flex items-center gap-1.5 text-white/55">
                <span className="h-2 w-2 rounded-full" style={{ background: SERIES.prev }} /> Antes: <span className="tabular-nums">{fmt(prevs[idx] as number)}</span>
              </p>
            )}
          </Tooltip>
        )}
      </div>
    </div>
  );
}

/** Barras por día/hora; con dos series, agrupadas lado a lado (nunca dos ejes). */
export function BarsChart({
  data,
  series,
}: {
  data: Point[];
  series: { key: string; name: string; color: string }[];
}) {
  const { ref, idx, handlers } = useHover(data.length);
  const max = niceMax(Math.max(1, ...data.flatMap((d) => series.map((s) => Number(d[s.key]) || 0))));
  const innerH = H - PAD_TOP - PAD_BOTTOM;
  const n = data.length || 1;
  const ticks = data.length <= 8 ? data.map((_, i) => i) : [0, Math.round((data.length - 1) / 2), data.length - 1];

  return (
    <div>
      {series.length > 1 && (
        <div className="mb-2 flex items-center gap-4 text-[11px] text-white/55">
          {series.map((s) => (
            <span key={s.key} className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} /> {s.name}
            </span>
          ))}
        </div>
      )}
      <div ref={ref} className="relative touch-pan-y select-none" {...handlers}>
        <div className="relative h-40 w-full">
          {[0.25, 0.5, 0.75, 1].map((f) => (
            <span key={f} className="absolute inset-x-0 border-t border-white/[0.06]" style={{ top: PAD_TOP + innerH * (1 - f) }} />
          ))}
          <span className="absolute right-0 text-[10px] tabular-nums text-white/30" style={{ top: PAD_TOP - 13 }}>
            {fmt(max)}
          </span>
          <div className="absolute inset-x-0 flex items-end gap-[2px]" style={{ top: PAD_TOP, height: innerH }}>
            {data.map((d, i) => (
              <div key={i} className={`flex h-full flex-1 items-end justify-center gap-[1px] ${idx === i ? "opacity-100" : idx != null ? "opacity-60" : ""}`}>
                {series.map((s) => {
                  const v = Number(d[s.key]) || 0;
                  return (
                    <span
                      key={s.key}
                      className="block min-w-0 flex-1 rounded-t-[3px]"
                      style={{ height: v ? `${Math.max(2, (v / max) * 100)}%` : 0, background: s.color, maxWidth: series.length > 1 ? 14 : 22 }}
                    />
                  );
                })}
              </div>
            ))}
          </div>
          <span className="absolute inset-x-0 border-t border-white/[0.14]" style={{ top: PAD_TOP + innerH }} />
          <div className="absolute inset-x-0 bottom-0 h-4 text-[10px] text-white/35">
            {ticks.map((i) => (
              <span
                key={i}
                className="absolute whitespace-nowrap"
                style={{ left: `${((i + 0.5) / n) * 100}%`, transform: i === 0 && n > 8 ? "translateX(-25%)" : i === n - 1 && n > 8 ? "translateX(-75%)" : "translateX(-50%)" }}
              >
                {String(data[i]?.label ?? "")}
              </span>
            ))}
          </div>
        </div>
        {idx != null && data[idx] && (
          <Tooltip x={(idx + 0.5) / n}>
            <p className="font-semibold text-white/85">{String(data[idx].label)}</p>
            {series.map((s) => (
              <p key={s.key} className="mt-0.5 flex items-center gap-1.5 text-white/75">
                <span className="h-2 w-2 rounded-sm" style={{ background: s.color }} /> {s.name}: <b className="tabular-nums text-white">{fmt(Number(data[idx][s.key]) || 0)}</b>
              </p>
            ))}
          </Tooltip>
        )}
      </div>
    </div>
  );
}

/** Lista con barra horizontal (rankings: fuentes, comunas, secciones). */
export function RankBars({
  items,
  color = SERIES.fuchsia,
  format = fmt,
}: {
  items: { label: React.ReactNode; value: number; key: string; sub?: React.ReactNode }[];
  color?: string;
  format?: (n: number) => string;
}) {
  const max = Math.max(1, ...items.map((i) => i.value));
  if (!items.length) return <p className="py-4 text-center text-xs text-white/35">Sin datos en este periodo.</p>;
  return (
    <ul className="space-y-2.5">
      {items.map((it) => (
        <li key={it.key}>
          <div className="flex items-baseline justify-between gap-2 text-xs">
            <span className="min-w-0 truncate text-white/75">{it.label}</span>
            <span className="shrink-0 font-semibold tabular-nums text-white/90">{format(it.value)}</span>
          </div>
          {it.sub && <div className="text-[10px] text-white/35">{it.sub}</div>}
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
            <div className="h-full rounded-full" style={{ width: `${(it.value / max) * 100}%`, background: color }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
