"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ArrowLeft, CheckCircle2, Eye, ImagePlus, Loader2, MousePointerClick, Upload } from "lucide-react";
import useMe from "../../../hooks/useMe";
import { apiFetch, friendlyErrorMessage } from "../../../lib/api";
import { AD_RULES, PLAN_WHERE, clp, num, unitLabel, withComunaNames, type AdPlansData } from "../../../lib/adPlans";

type Quote = { priceClp: number; days: number; estimate: { views: number; clicksLow: number; clicksHigh: number }; available: boolean; reason: string | null };
type Banner = { url: string; width: number; height: number; bytes: number };

/**
 * Crear (o corregir) una campaña de publicidad. Se envía a revisión: el pago
 * se pide recién cuando el equipo la aprueba.
 */
export default function CrearCampanaClient() {
  const router = useRouter();
  const params = useSearchParams();
  const editId = params.get("edit");
  const { me, loading: meLoading } = useMe();

  const [data, setData] = useState<AdPlansData | null>(null);
  const [planCode, setPlanCode] = useState(params.get("plan") || "COMUNA");
  const [units, setUnits] = useState(Math.max(1, Number(params.get("units")) || 1));
  const [zones, setZones] = useState<string[]>((params.get("zones") || "").split(",").filter(Boolean));
  const [banner, setBanner] = useState<Banner | null>(null);
  const [businessName, setBusinessName] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [altText, setAltText] = useState("");
  const [accept, setAccept] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [zoneFilter, setZoneFilter] = useState("");
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    apiFetch<any>("/ads/plans")
      .then((d) => setData(withComunaNames(d)))
      .catch(() => setError("No pudimos cargar los planes. Recarga la página."));
  }, []);

  /* Corregir una campaña rechazada o en revisión: se cargan sus datos. */
  useEffect(() => {
    if (!editId || !me?.user) return;
    apiFetch<{ campaigns: any[] }>("/ads/campaigns/mine")
      .then(({ campaigns }) => {
        const c = campaigns.find((x) => x.id === editId);
        if (!c) return;
        setPlanCode(c.planCode);
        setUnits(c.durationUnits);
        setZones(c.zones || []);
        setBanner({ url: c.imageUrl, width: 1200, height: 1000, bytes: 0 });
        setBusinessName(c.businessName);
        setLinkUrl(c.linkUrl);
        setContactPhone(c.contactPhone || "");
        setAltText(c.altText || "");
      })
      .catch(() => {});
  }, [editId, me?.user]);

  const plan = data?.plans.find((p) => p.code === planCode) ?? data?.plans[0];
  useEffect(() => {
    if (plan && units > plan.maxUnits) setUnits(plan.maxUnits);
  }, [plan, units]);

  /* Precio y simulación en el servidor (mismo cálculo que cobra). */
  useEffect(() => {
    if (!plan) return;
    if (plan.needsZone && zones.length === 0) {
      setQuote(null);
      setQuoteError("Elige al menos una comuna.");
      return;
    }
    let alive = true;
    const t = setTimeout(() => {
      apiFetch<Quote>("/ads/quote", {
        method: "POST",
        body: JSON.stringify({ planCode: plan.code, durationUnits: units, zones: plan.needsZone ? zones : [] }),
      })
        .then((q) => {
          if (!alive) return;
          setQuote(q);
          setQuoteError(null);
        })
        .catch((err) => {
          if (!alive) return;
          setQuote(null);
          setQuoteError(err?.body?.message || "No se pudo calcular el precio.");
        });
    }, 250);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [plan, units, zones]);

  const comunas = useMemo(() => {
    const q = zoneFilter.trim().toLowerCase();
    return (data?.comunas || []).filter((c) => !q || c.name.toLowerCase().includes(q));
  }, [data, zoneFilter]);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setUploadError(null);
    // Revisión rápida en el teléfono antes de subir (la API vuelve a revisar).
    const rules = data?.rules;
    if (rules && file.size > rules.maxMb * 1024 * 1024) {
      setUploadError(`La imagen pesa más de ${rules.maxMb} MB.`);
      return;
    }
    const dims = await new Promise<{ w: number; h: number } | null>((resolve) => {
      const img = new Image();
      img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
      img.onerror = () => resolve(null);
      img.src = URL.createObjectURL(file);
    });
    if (dims && rules) {
      if (dims.w < rules.minWidth || dims.h < rules.minHeight) {
        setUploadError(`Tu imagen mide ${dims.w}×${dims.h} px. El mínimo es ${rules.minWidth}×${rules.minHeight} px (ideal ${rules.recommended}).`);
        return;
      }
      if (Math.abs(dims.w / dims.h - 1.2) / 1.2 > 0.08) {
        setUploadError(`Tu imagen mide ${dims.w}×${dims.h} px y debe tener proporción 6:5 (por ejemplo ${rules.recommended} px).`);
        return;
      }
    }
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const r = await apiFetch<Banner>("/ads/campaigns/upload", { method: "POST", body: fd });
      setBanner(r);
    } catch (err: any) {
      setUploadError(err?.body?.message || friendlyErrorMessage(err) || "No se pudo subir la imagen.");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const toggleZone = (slug: string) =>
    setZones((z) => (z.includes(slug) ? z.filter((x) => x !== slug) : z.length >= 5 ? z : [...z, slug]));

  const missing = [
    !banner && "sube tu banner",
    businessName.trim().length < 2 && "escribe el nombre de tu negocio",
    linkUrl.trim().length < 4 && "agrega el enlace",
    plan?.needsZone && zones.length === 0 && "elige una comuna",
    !accept && "acepta las normas",
  ].filter(Boolean) as string[];

  const submit = async () => {
    if (!plan || missing.length || sending) return;
    setSending(true);
    setError(null);
    try {
      const body = JSON.stringify({
        planCode: plan.code,
        durationUnits: units,
        zones: plan.needsZone ? zones : [],
        imageUrl: banner!.url,
        businessName,
        linkUrl,
        contactPhone,
        altText,
        acceptRules: true,
      });
      if (editId) await apiFetch(`/ads/campaigns/${editId}`, { method: "PUT", body });
      else await apiFetch("/ads/campaigns", { method: "POST", body });
      router.push("/publicidad/panel?enviada=1");
    } catch (err: any) {
      setError(err?.body?.message || friendlyErrorMessage(err) || "No se pudo enviar la campaña.");
      setSending(false);
    }
  };

  /* Sin sesión: crear cuenta o entrar, y volver aquí. */
  if (!meLoading && !me?.user) {
    const back = encodeURIComponent(`/publicidad/crear${typeof window !== "undefined" ? window.location.search : ""}`);
    return (
      <div className="mx-auto max-w-md px-4 py-12 text-center text-white">
        <h1 className="text-2xl font-bold">Crea tu campaña de publicidad</h1>
        <p className="mt-2 text-sm text-white/55">
          Necesitas una cuenta para enviar tu banner, pagar y ver tus estadísticas. Es gratis y toma un minuto.
        </p>
        <div className="mt-6 flex flex-col gap-3">
          <Link href={`/register?type=CLIENT&next=${back}`} className="btn-primary justify-center px-5 py-3">
            Crear cuenta
          </Link>
          <Link href={`/login?next=${back}`} className="btn-secondary justify-center px-5 py-3">
            Ya tengo cuenta
          </Link>
        </div>
        <Link href="/publicidad" className="mt-6 inline-block text-[13px] text-white/45 hover:text-white/70">
          Ver planes y precios
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-4 pb-24 pt-4 text-white">
      <Link href="/publicidad" className="inline-flex items-center gap-1.5 text-xs text-white/45 hover:text-white/70">
        <ArrowLeft className="h-3.5 w-3.5" /> Publicidad
      </Link>
      <h1 className="mt-3 text-2xl font-bold sm:text-3xl">{editId ? "Corregir campaña" : "Crear campaña"}</h1>
      <p className="mt-1 text-sm text-white/55">
        El equipo revisa tu banner antes de publicarlo. Pagas recién cuando está aprobado.
      </p>

      {!data ? (
        <div className="mt-10 flex justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-white/40" />
        </div>
      ) : (
        <div className="mt-6 grid gap-6 lg:grid-cols-[1.4fr_1fr]">
          <div className="space-y-6">
            {/* 1. Plan */}
            <section className="editor-card p-5">
              <h2 className="font-semibold">1. Plan</h2>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {data.plans.map((p) => (
                  <button
                    key={p.code}
                    type="button"
                    onClick={() => setPlanCode(p.code)}
                    disabled={!p.needsZone && p.freeSlots === 0}
                    className={`rounded-xl border p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-40 ${
                      p.code === plan?.code ? "border-fuchsia-400/60 bg-fuchsia-500/15" : "border-white/10 bg-white/[0.03] hover:border-white/25"
                    }`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-[14px] font-semibold">{p.name}</span>
                      <span className="text-[12px] text-white/60">
                        {p.needsZone ? "desde " : ""}
                        {clp(p.priceClp)}/{p.unit}
                      </span>
                    </span>
                    <span className="mt-0.5 block text-[12px] text-white/45">
                      {PLAN_WHERE[p.code]}
                      {!p.needsZone && p.freeSlots === 0 ? " · sin cupos" : ""}
                    </span>
                  </button>
                ))}
              </div>

              {plan && (
                <div className="mt-4">
                  <label className="text-[13px] text-white/70">
                    Duración: <strong>{units} {unitLabel(plan.unit, units)}</strong>
                  </label>
                  <input
                    type="range"
                    min={1}
                    max={plan.maxUnits}
                    value={units}
                    onChange={(e) => setUnits(Number(e.target.value))}
                    className="mt-1 w-full accent-fuchsia-500"
                  />
                </div>
              )}

              {plan?.needsZone && (
                <div className="mt-4">
                  <p className="text-[13px] text-white/70">Comunas (hasta 5)</p>
                  <input
                    value={zoneFilter}
                    onChange={(e) => setZoneFilter(e.target.value)}
                    placeholder="Buscar comuna…"
                    className="input mt-2 w-full"
                  />
                  <div className="mt-2 flex max-h-56 flex-wrap gap-1.5 overflow-y-auto">
                    {comunas.map((c) => (
                      <button
                        key={c.slug}
                        type="button"
                        disabled={c.taken}
                        onClick={() => toggleZone(c.slug)}
                        className={`rounded-full border px-2.5 py-1 text-[12px] ${
                          c.taken
                            ? "cursor-not-allowed border-white/5 text-white/25 line-through"
                            : zones.includes(c.slug)
                              ? "border-fuchsia-400/60 bg-fuchsia-500/20"
                              : "border-white/10 text-white/65 hover:border-white/30"
                        }`}
                        title={c.taken ? "Ya tiene anunciante exclusivo" : `${num(c.views)} visitas al mes`}
                      >
                        {c.name} · {clp(c.priceClp)}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </section>

            {/* 2. Banner */}
            <section className="editor-card p-5">
              <h2 className="font-semibold">2. Banner</h2>
              <p className="mt-1 text-[12px] text-white/50">
                {data.rules.recommended} px (proporción {data.rules.ratio}), {data.rules.formats.join(", ")}, hasta {data.rules.maxMb} MB.
              </p>
              <input
                ref={fileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => onFile(e.target.files?.[0])}
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={uploading}
                className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-white/20 bg-white/[0.02] px-4 py-6 text-sm text-white/70 hover:border-fuchsia-400/50"
              >
                {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : banner ? <Upload className="h-4 w-4" /> : <ImagePlus className="h-4 w-4" />}
                {uploading ? "Subiendo…" : banner ? "Cambiar imagen" : "Subir imagen"}
              </button>
              {uploadError && (
                <p className="mt-2 flex items-start gap-1.5 text-[13px] text-red-300">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {uploadError}
                </p>
              )}
              {banner && (
                <div className="mt-4">
                  <p className="text-[12px] text-white/45">Así se verá en el sitio:</p>
                  <div className="mx-auto mt-2 w-full max-w-[340px] rounded-2xl border border-white/[0.08] bg-[#0c0a14] p-1.5">
                    <div className="flex items-center justify-between px-1.5 pb-1.5 pt-0.5">
                      <span className="text-[9px] font-semibold uppercase tracking-[0.18em] text-white/35">Publicidad</span>
                      <span className="text-[9px] text-white/30">Anúnciate aquí</span>
                    </div>
                    <div className="overflow-hidden rounded-xl" style={{ aspectRatio: "6 / 5" }}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={banner.url} alt="Vista previa del banner" className="h-full w-full object-cover" />
                    </div>
                  </div>
                </div>
              )}
            </section>

            {/* 3. Datos */}
            <section className="editor-card space-y-3 p-5">
              <h2 className="font-semibold">3. Tu negocio</h2>
              <label className="block text-[13px] text-white/70">
                Nombre del negocio
                <input value={businessName} onChange={(e) => setBusinessName(e.target.value)} maxLength={80} className="input mt-1 w-full" placeholder="Ej: Motel Las Palmas" />
              </label>
              <label className="block text-[13px] text-white/70">
                Enlace del banner (sitio, WhatsApp, Instagram…)
                <input value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} className="input mt-1 w-full" placeholder="https://tusitio.cl" inputMode="url" />
              </label>
              <label className="block text-[13px] text-white/70">
                Teléfono de contacto (opcional, sólo para el equipo)
                <input value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} className="input mt-1 w-full" placeholder="+56 9 1234 5678" inputMode="tel" />
              </label>
              <label className="block text-[13px] text-white/70">
                Texto alternativo (opcional)
                <input value={altText} onChange={(e) => setAltText(e.target.value)} maxLength={120} className="input mt-1 w-full" placeholder="Ej: Motel Las Palmas, suites con jacuzzi en Maipú" />
              </label>
            </section>

            {/* 4. Normas */}
            <section className="editor-card p-5">
              <h2 className="font-semibold">4. Normas de publicidad</h2>
              <ul className="mt-2 space-y-1 text-[13px] text-white/60">
                {AD_RULES.map((r) => (
                  <li key={r}>• {r}</li>
                ))}
              </ul>
              <label className="mt-4 flex items-start gap-2 text-[13px] text-white/80">
                <input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} className="mt-0.5 h-4 w-4 accent-fuchsia-500" />
                Acepto las normas de publicidad y los{" "}
                <Link href="/terminos" className="text-fuchsia-300 underline-offset-2 hover:underline">términos de UZEED</Link>.
              </label>
            </section>
          </div>

          {/* Resumen */}
          <aside className="lg:sticky lg:top-20 lg:self-start">
            <div className="editor-card p-5">
              <h2 className="font-semibold">Resumen</h2>
              {plan && (
                <p className="mt-1 text-[13px] text-white/55">
                  {plan.name} · {units} {unitLabel(plan.unit, units)}
                  {plan.needsZone && zones.length > 0 && ` · ${zones.length} comuna${zones.length > 1 ? "s" : ""}`}
                </p>
              )}
              {quote ? (
                <>
                  <p className="mt-3 text-4xl font-extrabold">{clp(quote.priceClp)}</p>
                  <p className="text-[12px] text-white/45">{quote.days} días al aire desde que pagas</p>
                  <div className="mt-4 grid grid-cols-2 gap-2">
                    <div className="rounded-xl bg-white/[0.04] p-3">
                      <Eye className="h-4 w-4 text-fuchsia-300" />
                      <p className="mt-1 text-lg font-bold">~{num(quote.estimate.views)}</p>
                      <p className="text-[11px] text-white/45">vistas estimadas</p>
                    </div>
                    <div className="rounded-xl bg-white/[0.04] p-3">
                      <MousePointerClick className="h-4 w-4 text-fuchsia-300" />
                      <p className="mt-1 text-lg font-bold">
                        {num(quote.estimate.clicksLow)}–{num(quote.estimate.clicksHigh)}
                      </p>
                      <p className="text-[11px] text-white/45">clicks estimados</p>
                    </div>
                  </div>
                  {!quote.available && quote.reason && (
                    <p className="mt-3 flex items-start gap-1.5 text-[13px] text-amber-300">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {quote.reason}
                    </p>
                  )}
                </>
              ) : (
                <p className="mt-3 text-[13px] text-white/45">{quoteError || "Calculando…"}</p>
              )}

              {error && <p className="mt-3 rounded-lg bg-red-500/10 px-3 py-2 text-[13px] text-red-200">{error}</p>}
              <button
                type="button"
                onClick={submit}
                disabled={missing.length > 0 || sending || (quote ? !quote.available : true)}
                className="btn-primary mt-5 w-full justify-center px-5 py-3 disabled:opacity-50"
              >
                {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-2 h-4 w-4" />}
                {editId ? "Volver a enviar a revisión" : "Enviar a revisión"}
              </button>
              {missing.length > 0 && <p className="mt-2 text-[12px] text-white/45">Falta: {missing.join(", ")}.</p>}
              <p className="mt-3 text-[11px] leading-relaxed text-white/35">
                Las vistas y clicks son una estimación con el tráfico de los últimos 30 días, no una garantía.
              </p>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
