"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowRight, Eye, MapPin, MousePointerClick } from "lucide-react";
import { PLAN_WHERE, clp, num, unitLabel, type AdPlansData } from "../../lib/adPlans";

/**
 * Simulador de la landing /publicidad: elige plan, duración y (si aplica)
 * comunas, y muestra precio, vistas y clicks estimados con el tráfico real
 * de los últimos 30 días. Todo se calcula aquí con los datos de /ads/plans.
 */
const pct = (x: number) => `${(x * 100).toLocaleString("es-CL", { maximumFractionDigits: 1 })}%`;

export default function AdSimulator({ data }: { data: AdPlansData }) {
  const [code, setCode] = useState(data.plans.find((p) => p.code === "COMUNA") ? "COMUNA" : data.plans[0]?.code);
  const plan = data.plans.find((p) => p.code === code) ?? data.plans[0];
  const [units, setUnits] = useState(1);
  const freeComunas = data.comunas.filter((c) => !c.taken);
  const [zones, setZones] = useState<string[]>(freeComunas[0] ? [freeComunas[0].slug] : []);

  const result = useMemo(() => {
    if (!plan) return null;
    if (plan.needsZone) {
      const chosen = data.comunas.filter((c) => zones.includes(c.slug));
      const price = chosen.reduce((s, c) => s + c.priceClp, 0) * units;
      const views = chosen.reduce((s, c) => s + c.estimate.views, 0) * units;
      return { price, views, low: Math.round(views * data.ctrRange.low), high: Math.round(views * data.ctrRange.high) };
    }
    const e = plan.estimate;
    const views = (e?.views ?? 0) * units;
    return {
      price: plan.priceClp * units,
      views,
      low: Math.round(views * data.ctrRange.low),
      high: Math.round(views * data.ctrRange.high),
    };
  }, [plan, zones, units, data]);

  if (!plan || !result) return null;
  const toggleZone = (slug: string) =>
    setZones((z) => (z.includes(slug) ? z.filter((x) => x !== slug) : z.length >= 5 ? z : [...z, slug]));
  const costPerClick = result.high ? Math.round(result.price / ((result.low + result.high) / 2)) : 0;
  const crearHref = `/publicidad/crear?plan=${plan.code}&units=${units}${plan.needsZone && zones.length ? `&zones=${zones.join(",")}` : ""}`;

  return (
    <div className="editor-card grid gap-6 p-5 sm:p-6 lg:grid-cols-[1.2fr_1fr]">
      <div>
        <label className="text-[12px] font-semibold uppercase tracking-wider text-white/45">Plan</label>
        <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {data.plans.map((p) => (
            <button
              key={p.code}
              type="button"
              onClick={() => {
                setCode(p.code);
                setUnits(1);
              }}
              className={`rounded-xl border px-3 py-2.5 text-left text-[13px] transition ${
                p.code === plan.code ? "border-fuchsia-400/60 bg-fuchsia-500/15 text-white" : "border-white/10 bg-white/[0.03] text-white/70 hover:border-white/25"
              }`}
            >
              <span className="block font-semibold">{p.name}</span>
              <span className="text-[11px] text-white/45">{p.needsZone ? "desde " : ""}{clp(p.priceClp)} / {p.unit}</span>
            </button>
          ))}
        </div>

        <label className="mt-5 block text-[12px] font-semibold uppercase tracking-wider text-white/45">
          Duración: {units} {unitLabel(plan.unit, units)}
        </label>
        <input
          type="range"
          min={1}
          max={plan.maxUnits}
          value={units}
          onChange={(e) => setUnits(Number(e.target.value))}
          className="mt-2 w-full accent-fuchsia-500"
          aria-label="Duración"
        />

        {plan.needsZone && (
          <div className="mt-5">
            <p className="text-[12px] font-semibold uppercase tracking-wider text-white/45">
              Comunas ({zones.length}/5)
            </p>
            <div className="mt-2 flex max-h-48 flex-wrap gap-1.5 overflow-y-auto pr-1">
              {data.comunas.map((c) => (
                <button
                  key={c.slug}
                  type="button"
                  disabled={c.taken}
                  onClick={() => toggleZone(c.slug)}
                  title={c.taken ? "Ya tiene anunciante exclusivo" : `${num(c.views)} visitas al mes`}
                  className={`rounded-full border px-2.5 py-1 text-[12px] transition ${
                    c.taken
                      ? "cursor-not-allowed border-white/5 text-white/25 line-through"
                      : zones.includes(c.slug)
                        ? "border-fuchsia-400/60 bg-fuchsia-500/20 text-white"
                        : "border-white/10 text-white/65 hover:border-white/30"
                  }`}
                >
                  {c.name} · {clp(c.priceClp)}
                </button>
              ))}
            </div>
          </div>
        )}
        <p className="mt-4 text-[12px] text-white/45">
          <MapPin className="mr-1 inline h-3.5 w-3.5" />
          Dónde sale: {PLAN_WHERE[plan.code]}.{" "}
          {!plan.needsZone && plan.maxConcurrent > 1 && `Hasta ${plan.maxConcurrent} anunciantes se turnan el espacio.`}
          {!plan.needsZone && plan.freeSlots === 0 && " Hoy no quedan cupos."}
        </p>
      </div>

      <div className="flex flex-col justify-between rounded-2xl border border-white/10 bg-black/30 p-5">
        <div>
          <p className="text-[12px] uppercase tracking-wider text-white/45">Total</p>
          <p className="text-4xl font-extrabold tracking-tight">{clp(result.price)}</p>
          <p className="text-[12px] text-white/45">
            {units} {unitLabel(plan.unit, units)}
          </p>
          <div className="mt-5 grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-white/[0.04] p-3">
              <Eye className="h-4 w-4 text-fuchsia-300" />
              <p className="mt-1 text-xl font-bold">~{num(result.views)}</p>
              <p className="text-[11px] text-white/45">vistas del banner</p>
            </div>
            <div className="rounded-xl bg-white/[0.04] p-3">
              <MousePointerClick className="h-4 w-4 text-fuchsia-300" />
              <p className="mt-1 text-xl font-bold">
                {num(result.low)}–{num(result.high)}
              </p>
              <p className="text-[11px] text-white/45">clicks a tu sitio</p>
            </div>
          </div>
          {costPerClick > 0 && (
            <p className="mt-3 text-[12px] text-white/50">≈ {clp(costPerClick)} por click en promedio.</p>
          )}
        </div>
        <div className="mt-5">
          <Link href={crearHref} className="btn-primary w-full justify-center px-5 py-3 text-[15px]">
            Crear mi campaña <ArrowRight className="ml-2 h-4 w-4" />
          </Link>
          <p className="mt-2 text-[11px] leading-relaxed text-white/35">
            Estimación con las visitas reales de los últimos 30 días, si eres el único anunciante del espacio. Los
            clicks suponen que entre el {pct(data.ctrRange.low)} y el {pct(data.ctrRange.high)} de quienes ven el
            banner lo tocan; depende de tu imagen y tu oferta. No es una garantía.
          </p>
        </div>
      </div>
    </div>
  );
}
