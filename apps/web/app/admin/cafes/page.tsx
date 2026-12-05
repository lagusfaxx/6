"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Coffee,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  ImagePlus,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Star,
  Trash2,
  X,
} from "lucide-react";
import useMe from "../../../hooks/useMe";
import { canOpenAdmin, isFullAdmin } from "../../../lib/adminAccess";
import { apiFetch, friendlyErrorMessage } from "../../../lib/api";
import { SELECTABLE_COMUNAS, nearestComuna, resolveComuna } from "../../../lib/comunas";
import { cafeHref, comunaName, type CafePhoto } from "../../../lib/cafes";
import MfaConfirmDialog from "../../../components/MfaConfirmDialog";

type AdminCafe = {
  id: string;
  slug: string;
  name: string;
  comuna: string;
  address: string;
  phone: string | null;
  websiteUrl: string | null;
  description: string | null;
  latitude: number | null;
  longitude: number | null;
  photos: CafePhoto[];
  ownPhotos: string[];
  googlePlaceId: string | null;
  googleRating: number | null;
  googleRatingCount: number | null;
  googleSyncedAt: string | null;
  isPublished: boolean;
  rating: number | null;
  ratingCount: number;
};

type SearchResult = {
  placeId: string;
  name: string;
  address: string;
  latitude: number | null;
  longitude: number | null;
  rating: number | null;
  ratingCount: number | null;
  businessStatus: string | null;
  imported: { id: string; slug: string } | null;
};

const COMUNA_OPTIONS = [...SELECTABLE_COMUNAS].sort((a, b) => a.name.localeCompare(b.name, "es"));

/** Comuna sugerida a partir de la dirección de Google y, si no, de las coordenadas. */
function guessComuna(address: string, lat: number | null, lng: number | null) {
  const parts = address.split(",").map((s) => s.trim()).slice(1);
  for (const p of parts) {
    const c = resolveComuna(p.replace(/^\d{6,7}\s*/, ""));
    if (c) return c.slug;
  }
  if (lat != null && lng != null) return nearestComuna(lat, lng, 30)?.slug || "";
  return "";
}

function ComunaSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="rounded-xl border border-white/10 bg-[#120d18] px-3 py-2 text-sm text-white focus:border-amber-400/40 focus:outline-none"
    >
      <option value="">Comuna…</option>
      {COMUNA_OPTIONS.map((c) => (
        <option key={c.slug} value={c.slug}>{c.name}</option>
      ))}
    </select>
  );
}

const input = "w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm text-white placeholder:text-white/30 focus:border-amber-400/40 focus:outline-none";

export default function AdminCafesPage() {
  const { me, loading } = useMe();
  const user = me?.user ?? null;
  const allowed = canOpenAdmin(user);
  const canDestroy = isFullAdmin(user);

  const [cafes, setCafes] = useState<AdminCafe[]>([]);
  const [configured, setConfigured] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);
  const [filter, setFilter] = useState("");

  const [q, setQ] = useState("café con piernas santiago centro");
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [importComuna, setImportComuna] = useState<Record<string, string>>({});
  const [importing, setImporting] = useState<string | null>(null);

  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminCafe | null>(null);
  const [showNew, setShowNew] = useState(false);

  const notify = (ok: boolean, text: string) => {
    setToast({ ok, text });
    setTimeout(() => setToast(null), 4000);
  };

  const load = useCallback(async () => {
    try {
      const r = await apiFetch<{ cafes: AdminCafe[]; placesConfigured: boolean }>("/admin/cafes");
      setCafes(r.cafes);
      setConfigured(r.placesConfigured);
    } catch (err) {
      notify(false, friendlyErrorMessage(err));
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (allowed) load();
  }, [allowed, load]);

  const replace = (c: Partial<AdminCafe> & { id: string }) => setCafes((list) => list.map((x) => (x.id === c.id ? { ...x, ...c } : x)));

  const search = async () => {
    setSearching(true);
    try {
      const r = await apiFetch<{ results: SearchResult[] }>(`/admin/cafes/google-search?q=${encodeURIComponent(q)}`);
      setResults(r.results);
      const guesses: Record<string, string> = {};
      for (const res of r.results) guesses[res.placeId] = guessComuna(res.address, res.latitude, res.longitude);
      setImportComuna((prev) => ({ ...guesses, ...prev }));
    } catch (err) {
      notify(false, friendlyErrorMessage(err));
    } finally {
      setSearching(false);
    }
  };

  const importPlace = async (r: SearchResult) => {
    const comuna = importComuna[r.placeId];
    if (!comuna) return notify(false, "Elige la comuna antes de importar.");
    setImporting(r.placeId);
    try {
      const out = await apiFetch<{ cafe: { id: string; slug: string } }>("/admin/cafes/import", {
        method: "POST",
        body: JSON.stringify({ placeId: r.placeId, comuna }),
      });
      setResults((list) => list?.map((x) => (x.placeId === r.placeId ? { ...x, imported: out.cafe } : x)) ?? null);
      notify(true, `${r.name} importado y publicado.`);
      await load();
    } catch (err) {
      notify(false, friendlyErrorMessage(err));
    } finally {
      setImporting(null);
    }
  };

  const save = async (id: string, data: Record<string, unknown>) => {
    setBusy(id);
    try {
      const r = await apiFetch<{ cafe: AdminCafe }>(`/admin/cafes/${id}`, { method: "PUT", body: JSON.stringify(data) });
      replace(r.cafe);
      return true;
    } catch (err) {
      notify(false, friendlyErrorMessage(err));
      return false;
    } finally {
      setBusy(null);
    }
  };

  const sync = async (c: AdminCafe) => {
    setBusy(c.id);
    try {
      const r = await apiFetch<{ cafe: AdminCafe }>(`/admin/cafes/${c.id}/sync`, { method: "POST" });
      replace(r.cafe);
      notify(true, "Datos de Google actualizados.");
    } catch (err) {
      notify(false, friendlyErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const upload = async (c: AdminCafe, files: FileList) => {
    const fd = new FormData();
    Array.from(files).slice(0, 10).forEach((f) => fd.append("files", f));
    setBusy(c.id);
    try {
      await apiFetch(`/admin/cafes/${c.id}/photos`, { method: "POST", body: fd });
      await load();
      notify(true, "Fotos subidas.");
    } catch (err) {
      notify(false, friendlyErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const removePhoto = async (c: AdminCafe, url: string) => {
    setBusy(c.id);
    try {
      await apiFetch(`/admin/cafes/${c.id}/photos`, { method: "DELETE", body: JSON.stringify({ url }) });
      await load();
    } catch (err) {
      notify(false, friendlyErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return f ? cafes.filter((c) => `${c.name} ${c.address} ${comunaName(c.comuna)}`.toLowerCase().includes(f)) : cafes;
  }, [cafes, filter]);

  if (loading) return <div className="p-8 text-white/50">Cargando…</div>;
  if (!allowed) return <div className="p-8 text-white/60">No tienes acceso.</div>;

  const published = cafes.filter((c) => c.isPublished).length;

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 text-white">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link href="/admin" className="flex h-9 w-9 items-center justify-center rounded-full bg-white/5 hover:bg-white/10" aria-label="Volver">
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <h1 className="flex items-center gap-2 text-xl font-bold"><Coffee className="h-5 w-5 text-amber-300" /> Café con piernas</h1>
            <p className="text-[13px] text-white/50">{cafes.length} cafés · {published} publicados</p>
          </div>
        </div>
        <div className="flex gap-2">
          <Link href="/cafe-con-piernas" target="_blank" className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-sm text-white/80 hover:bg-white/10">
            <ExternalLink className="h-4 w-4" /> Ver sección
          </Link>
          <button type="button" onClick={() => setShowNew((v) => !v)} className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-sm text-white/80 hover:bg-white/10">
            <Plus className="h-4 w-4" /> Agregar a mano
          </button>
        </div>
      </div>

      {!configured && (
        <div className="mt-5 flex gap-3 rounded-2xl border border-amber-400/30 bg-amber-500/10 p-4 text-sm text-amber-100">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            Falta la clave de Google. Agrega <code className="rounded bg-black/30 px-1">GOOGLE_PLACES_API_KEY</code> en las variables de la API en Coolify
            (Places API (New) activada en Google Cloud) y reinicia la API. Mientras tanto puedes agregar cafés a mano.
          </div>
        </div>
      )}

      {showNew && <NewCafe onDone={async () => { setShowNew(false); await load(); notify(true, "Café creado (sin publicar)."); }} onError={(t) => notify(false, t)} />}

      {/* Buscar en Google */}
      <section className="mt-6 rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4">
        <h2 className="text-[15px] font-semibold">Importar desde Google</h2>
        <form
          className="mt-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            search();
          }}
        >
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ej: café con piernas providencia" className={input} />
          <button type="submit" disabled={searching || !configured} className="flex shrink-0 items-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-600 px-4 py-2 text-sm font-semibold disabled:opacity-40">
            {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />} Buscar
          </button>
        </form>
        {results && (
          <ul className="mt-4 divide-y divide-white/[0.06]">
            {results.length === 0 && <li className="py-3 text-sm text-white/50">Sin resultados.</li>}
            {results.map((r) => (
              <li key={r.placeId} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">
                    {r.name}
                    {r.businessStatus && r.businessStatus !== "OPERATIONAL" && (
                      <span className="ml-2 rounded bg-rose-500/20 px-1.5 py-0.5 text-[11px] text-rose-200">{r.businessStatus === "CLOSED_PERMANENTLY" ? "Cerrado" : "Cerrado temporalmente"}</span>
                    )}
                  </p>
                  <p className="truncate text-[12px] text-white/50">{r.address}</p>
                  {r.rating != null && (
                    <p className="mt-0.5 flex items-center gap-1 text-[12px] text-white/60">
                      <Star className="h-3 w-3 fill-amber-400 text-amber-400" /> {r.rating} · {r.ratingCount} reseñas
                    </p>
                  )}
                </div>
                {r.imported ? (
                  <span className="flex shrink-0 items-center gap-1.5 text-[13px] text-emerald-300"><Check className="h-4 w-4" /> Importado</span>
                ) : (
                  <div className="flex shrink-0 gap-2">
                    <ComunaSelect value={importComuna[r.placeId] || ""} onChange={(v) => setImportComuna((m) => ({ ...m, [r.placeId]: v }))} />
                    <button
                      type="button"
                      disabled={importing === r.placeId}
                      onClick={() => importPlace(r)}
                      className="flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-sm font-medium hover:bg-white/15 disabled:opacity-50"
                    >
                      {importing === r.placeId ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />} Importar
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Listado */}
      <section className="mt-8">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-[15px] font-semibold">Cafés</h2>
          <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filtrar…" className={`${input} max-w-[220px]`} />
        </div>
        {!loaded ? (
          <p className="mt-4 text-sm text-white/50">Cargando…</p>
        ) : shown.length === 0 ? (
          <p className="mt-4 text-sm text-white/50">Aún no hay cafés. Búscalos en Google arriba.</p>
        ) : (
          <ul className="mt-4 space-y-3">
            {shown.map((c) => (
              <li key={c.id} className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-3">
                <div className="flex gap-3">
                  <div className="h-16 w-20 shrink-0 overflow-hidden rounded-xl bg-[#120d0a]">
                    {c.photos[0] ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={c.photos[0].thumb} alt="" className="h-full w-full object-cover" loading="lazy" />
                    ) : (
                      <div className="flex h-full items-center justify-center"><Coffee className="h-5 w-5 text-white/20" /></div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate font-medium">{c.name}</p>
                      <span className={`rounded-full px-2 py-0.5 text-[11px] ${c.isPublished ? "bg-emerald-500/15 text-emerald-200" : "bg-white/10 text-white/50"}`}>
                        {c.isPublished ? "Publicado" : "Oculto"}
                      </span>
                    </div>
                    <p className="truncate text-[12px] text-white/50">{comunaName(c.comuna)} · {c.address}</p>
                    <p className="mt-0.5 text-[12px] text-white/45">
                      {c.googleRating != null ? `★ ${c.googleRating} Google (${c.googleRatingCount})` : "Sin Google"}
                      {c.ratingCount > 0 && ` · ★ ${c.rating} UZEED (${c.ratingCount})`}
                      {` · ${c.photos.length} fotos`}
                      {c.googleSyncedAt && ` · Google al ${new Date(c.googleSyncedAt).toLocaleDateString("es-CL")}`}
                    </p>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  <button type="button" disabled={busy === c.id} onClick={() => save(c.id, { isPublished: !c.isPublished })} className="flex items-center gap-1.5 rounded-lg bg-white/[0.06] px-2.5 py-1.5 text-[12px] hover:bg-white/10">
                    {c.isPublished ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />} {c.isPublished ? "Ocultar" : "Publicar"}
                  </button>
                  <button type="button" onClick={() => setEditing(editing === c.id ? null : c.id)} className="flex items-center gap-1.5 rounded-lg bg-white/[0.06] px-2.5 py-1.5 text-[12px] hover:bg-white/10">
                    <Pencil className="h-3.5 w-3.5" /> Editar
                  </button>
                  {c.googlePlaceId && (
                    <button type="button" disabled={busy === c.id || !configured} onClick={() => sync(c)} className="flex items-center gap-1.5 rounded-lg bg-white/[0.06] px-2.5 py-1.5 text-[12px] hover:bg-white/10 disabled:opacity-40">
                      <RefreshCw className={`h-3.5 w-3.5 ${busy === c.id ? "animate-spin" : ""}`} /> Actualizar de Google
                    </button>
                  )}
                  <PhotoButton disabled={busy === c.id} onFiles={(f) => upload(c, f)} />
                  {c.isPublished && (
                    <Link href={cafeHref(c)} target="_blank" className="flex items-center gap-1.5 rounded-lg bg-white/[0.06] px-2.5 py-1.5 text-[12px] hover:bg-white/10">
                      <ExternalLink className="h-3.5 w-3.5" /> Ver ficha
                    </Link>
                  )}
                  {canDestroy && (
                    <button type="button" onClick={() => setDeleteTarget(c)} className="flex items-center gap-1.5 rounded-lg bg-rose-500/10 px-2.5 py-1.5 text-[12px] text-rose-200 hover:bg-rose-500/20">
                      <Trash2 className="h-3.5 w-3.5" /> Eliminar
                    </button>
                  )}
                </div>
                {c.ownPhotos.length > 0 && (
                  <div className="mt-3 flex gap-2 overflow-x-auto">
                    {c.ownPhotos.map((url) => (
                      <div key={url} className="relative h-14 w-14 shrink-0 overflow-hidden rounded-lg">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={url} alt="" className="h-full w-full object-cover" />
                        <button type="button" onClick={() => removePhoto(c, url)} className="absolute right-0.5 top-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-black/70" aria-label="Quitar foto">
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                {editing === c.id && (
                  <EditCafe
                    cafe={c}
                    busy={busy === c.id}
                    onCancel={() => setEditing(null)}
                    onSave={async (data) => {
                      if (await save(c.id, data)) {
                        setEditing(null);
                        notify(true, "Guardado.");
                      }
                    }}
                  />
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {toast && (
        <div className={`fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-xl px-4 py-2.5 text-sm shadow-lg ${toast.ok ? "bg-emerald-600" : "bg-rose-600"}`}>{toast.text}</div>
      )}

      <MfaConfirmDialog
        open={deleteTarget !== null}
        title="Eliminar café"
        description={`Se borra ${deleteTarget?.name || ""} con sus opiniones. Ingresa el código de Google Authenticator para confirmar.`}
        confirmLabel="Eliminar"
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async (code) => {
          if (!deleteTarget) return;
          await apiFetch(`/admin/cafes/${deleteTarget.id}`, { method: "DELETE", headers: { "x-2fa-code": code } });
          setDeleteTarget(null);
          await load();
          notify(true, "Eliminado.");
        }}
      />
    </div>
  );
}

function PhotoButton({ disabled, onFiles }: { disabled: boolean; onFiles: (f: FileList) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" disabled={disabled} onClick={() => ref.current?.click()} className="flex items-center gap-1.5 rounded-lg bg-white/[0.06] px-2.5 py-1.5 text-[12px] hover:bg-white/10 disabled:opacity-40">
        <ImagePlus className="h-3.5 w-3.5" /> Subir fotos
      </button>
      <input
        ref={ref}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files?.length) onFiles(e.target.files);
          e.target.value = "";
        }}
      />
    </>
  );
}

function EditCafe({ cafe, busy, onCancel, onSave }: { cafe: AdminCafe; busy: boolean; onCancel: () => void; onSave: (d: Record<string, unknown>) => void }) {
  const [f, setF] = useState({
    name: cafe.name,
    slug: cafe.slug,
    comuna: cafe.comuna,
    address: cafe.address,
    phone: cafe.phone || "",
    websiteUrl: cafe.websiteUrl || "",
    description: cafe.description || "",
    latitude: cafe.latitude?.toString() || "",
    longitude: cafe.longitude?.toString() || "",
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <div className="mt-3 grid gap-2 border-t border-white/[0.06] pt-3 sm:grid-cols-2">
      <label className="text-[12px] text-white/50">Nombre<input className={input} value={f.name} onChange={set("name")} /></label>
      <label className="text-[12px] text-white/50">Dirección web (slug)<input className={input} value={f.slug} onChange={set("slug")} /></label>
      <label className="text-[12px] text-white/50">Comuna<div><ComunaSelect value={f.comuna} onChange={(v) => setF((x) => ({ ...x, comuna: v }))} /></div></label>
      <label className="text-[12px] text-white/50">Dirección<input className={input} value={f.address} onChange={set("address")} /></label>
      <label className="text-[12px] text-white/50">Teléfono<input className={input} value={f.phone} onChange={set("phone")} /></label>
      <label className="text-[12px] text-white/50">Sitio web<input className={input} value={f.websiteUrl} onChange={set("websiteUrl")} placeholder="https://" /></label>
      <label className="text-[12px] text-white/50">Latitud<input className={input} value={f.latitude} onChange={set("latitude")} /></label>
      <label className="text-[12px] text-white/50">Longitud<input className={input} value={f.longitude} onChange={set("longitude")} /></label>
      <label className="text-[12px] text-white/50 sm:col-span-2">
        Descripción (texto propio: ayuda al SEO; deja una línea en blanco entre párrafos)
        <textarea className={`${input} min-h-[110px]`} value={f.description} onChange={set("description")} />
      </label>
      <div className="flex gap-2 sm:col-span-2">
        <button type="button" disabled={busy} onClick={() => onSave(f)} className="flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-600 px-4 py-2 text-sm font-semibold disabled:opacity-50">
          {busy && <Loader2 className="h-4 w-4 animate-spin" />} Guardar
        </button>
        <button type="button" onClick={onCancel} className="rounded-xl bg-white/[0.06] px-4 py-2 text-sm hover:bg-white/10">Cancelar</button>
      </div>
    </div>
  );
}

function NewCafe({ onDone, onError }: { onDone: () => void; onError: (t: string) => void }) {
  const [f, setF] = useState({ name: "", comuna: "", address: "", latitude: "", longitude: "" });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <section className="mt-5 grid gap-2 rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4 sm:grid-cols-2">
      <h2 className="text-[15px] font-semibold sm:col-span-2">Nuevo café (sin Google)</h2>
      <input className={input} placeholder="Nombre" value={f.name} onChange={set("name")} />
      <ComunaSelect value={f.comuna} onChange={(v) => setF((x) => ({ ...x, comuna: v }))} />
      <input className={`${input} sm:col-span-2`} placeholder="Dirección" value={f.address} onChange={set("address")} />
      <input className={input} placeholder="Latitud (opcional)" value={f.latitude} onChange={set("latitude")} />
      <input className={input} placeholder="Longitud (opcional)" value={f.longitude} onChange={set("longitude")} />
      <div className="sm:col-span-2">
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await apiFetch("/admin/cafes", { method: "POST", body: JSON.stringify(f) });
              onDone();
            } catch (err) {
              onError(friendlyErrorMessage(err));
            } finally {
              setBusy(false);
            }
          }}
          className="flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-600 px-4 py-2 text-sm font-semibold disabled:opacity-50"
        >
          {busy && <Loader2 className="h-4 w-4 animate-spin" />} Crear
        </button>
      </div>
    </section>
  );
}
