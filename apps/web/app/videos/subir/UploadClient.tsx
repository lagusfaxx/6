"use client";

import Link from "next/link";
import TubeNav from "../../../components/tube/TubeNav";
import { useRef, useState } from "react";
import { Film, Loader2, UploadCloud, CheckCircle2, X } from "lucide-react";
import { getApiBase } from "../../../lib/api";
import { extractVideoPoster } from "../../../lib/videoPoster";
import { TUBE_CATEGORIES } from "../../../lib/tube";
import useMe from "../../../hooks/useMe";

const MAX_MB = 1024;

type Phase = "idle" | "uploading" | "done" | "error";

export default function UploadClient() {
  const { me, loading } = useMe();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [poster, setPoster] = useState<Blob | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [tags, setTags] = useState("");
  const [category, setCategory] = useState("");
  const [accept, setAccept] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [videoId, setVideoId] = useState<string | null>(null);

  async function pick(f: File | null) {
    setError(null);
    if (!f) return;
    if (!f.type.startsWith("video/") && !/\.(mp4|m4v|mov|webm|mkv)$/i.test(f.name)) return setError("Elige un archivo de video (MP4, MOV o WebM).");
    if (f.size > MAX_MB * 1024 * 1024) return setError(`El video pesa más de ${MAX_MB} MB.`);
    setFile(f);
    if (preview) URL.revokeObjectURL(preview);
    setPreview(URL.createObjectURL(f));
    if (!title) setTitle(f.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").slice(0, 120));
    setPoster(await extractVideoPoster(f).catch(() => null));
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return setError("Selecciona un video.");
    if (title.trim().length < 4) return setError("El título debe tener al menos 4 caracteres.");
    if (!accept) return setError("Debes confirmar los derechos y la mayoría de edad.");

    const form = new FormData();
    form.append("title", title.trim());
    form.append("description", description.trim());
    form.append("tags", tags);
    form.append("category", category);
    form.append("acceptTerms", "true");
    if (poster) form.append("poster", poster, "poster.jpg");
    form.append("file", file, file.name);

    setPhase("uploading");
    setProgress(0);
    setError(null);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${getApiBase()}/tube/upload`);
    xhr.withCredentials = true;
    xhr.upload.onprogress = (ev) => ev.lengthComputable && setProgress(ev.loaded / ev.total);
    xhr.onload = () => {
      let body: any = null;
      try { body = JSON.parse(xhr.responseText); } catch { /* proxy */ }
      if (xhr.status >= 200 && xhr.status < 300) {
        setVideoId(body?.video?.id || null);
        setPhase("done");
      } else {
        setPhase("error");
        setError(body?.message || (xhr.status === 413 ? "El archivo es demasiado pesado." : xhr.status === 401 ? "Tu sesión se cerró. Vuelve a iniciar sesión." : "No se pudo subir. Intenta de nuevo."));
      }
    };
    xhr.onerror = () => {
      setPhase("error");
      setError("Se cortó la conexión. Revisa tu internet e intenta de nuevo.");
    };
    xhr.send(form);
  }

  if (!loading && !me?.user) {
    return (
      <Shell>
        <div className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-8 text-center">
          <p className="text-white/70">Inicia sesión para subir videos.</p>
          <Link href="/login?next=/videos/subir" className="mt-4 inline-flex rounded-xl bg-gradient-to-r from-fuchsia-600 to-violet-600 px-5 py-2.5 text-sm font-semibold">Iniciar sesión</Link>
        </div>
      </Shell>
    );
  }

  if (phase === "done") {
    return (
      <Shell>
        <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/[0.06] p-8 text-center">
          <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-400" />
          <h2 className="mt-3 text-xl font-bold">¡Video subido!</h2>
          <p className="mt-1 text-sm text-white/60">Lo estamos procesando para que se reproduzca en todos los dispositivos. En unos minutos aparece en el listado.</p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link href="/videos/mis-videos" className="rounded-xl bg-gradient-to-r from-fuchsia-600 to-violet-600 px-5 py-2.5 text-sm font-semibold">Ver mis videos y estadísticas</Link>
            <button type="button" onClick={() => { setPhase("idle"); setFile(null); setPreview(null); setTitle(""); setDescription(""); setTags(""); setVideoId(null); }} className="rounded-xl border border-white/10 px-5 py-2.5 text-sm">
              Subir otro
            </button>
          </div>
          {videoId && <p className="mt-4 text-xs text-white/35">ID: {videoId}</p>}
        </div>
      </Shell>
    );
  }

  const field = "w-full rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2.5 text-sm text-white placeholder:text-white/30 outline-none focus:border-fuchsia-500/50";

  return (
    <Shell>
      <form onSubmit={submit} className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div>
          {preview ? (
            <div className="relative overflow-hidden rounded-2xl bg-black ring-1 ring-white/10">
              <video src={preview} controls playsInline className="aspect-video w-full" />
              <button type="button" onClick={() => { setFile(null); setPreview(null); }} aria-label="Quitar video" className="absolute right-2 top-2 rounded-full bg-black/70 p-1.5 hover:bg-black">
                <X className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); void pick(e.dataTransfer.files?.[0] || null); }}
              className="flex aspect-[16/8] w-full flex-col sm:aspect-video items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-white/15 bg-white/[0.02] text-white/60 transition hover:border-fuchsia-500/50 hover:text-white"
            >
              <UploadCloud className="h-12 w-12" />
              <span className="font-semibold">Arrastra tu video o toca para elegirlo</span>
              <span className="text-xs text-white/40">MP4, MOV o WebM · hasta {MAX_MB} MB</span>
            </button>
          )}
          <input ref={inputRef} type="file" accept="video/mp4,video/quicktime,video/webm,video/x-matroska,.mp4,.mov,.m4v,.webm,.mkv" className="hidden" onChange={(e) => void pick(e.target.files?.[0] || null)} />
          {file && <p className="mt-2 flex items-center gap-2 text-xs text-white/45"><Film className="h-3.5 w-3.5" /> {file.name} · {(file.size / 1024 / 1024).toFixed(1)} MB</p>}
        </div>

        <div className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-white/60" htmlFor="t">Título *</label>
            <input id="t" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} className={field} placeholder="Un título descriptivo ayuda a que te encuentren en Google" />
            <p className="mt-1 text-right text-[11px] text-white/30">{title.length}/120</p>
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-white/60" htmlFor="d">Descripción</label>
            <textarea id="d" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={3000} rows={4} className={field} placeholder="Cuenta de qué trata el video" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-white/60" htmlFor="c">Categoría</label>
              <select id="c" value={category} onChange={(e) => setCategory(e.target.value)} className={field}>
                <option value="">Sin categoría</option>
                {TUBE_CATEGORIES.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-white/60" htmlFor="g">Etiquetas</label>
              <input id="g" value={tags} onChange={(e) => setTags(e.target.value)} className={field} placeholder="chilena, casero, pareja" />
            </div>
          </div>
          <label className="flex items-start gap-3 rounded-xl border border-white/[0.07] bg-white/[0.02] p-3 text-xs leading-relaxed text-white/60">
            <input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} className="mt-0.5 h-4 w-4 accent-fuchsia-500" />
            <span>Confirmo que soy dueña/o del contenido, que todas las personas que aparecen son mayores de 18 años y dieron su consentimiento, y acepto los <Link href="/terminos" className="text-fuchsia-300 underline">Términos</Link>.</span>
          </label>

          {error && <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-sm text-rose-200">{error}</p>}

          {phase === "uploading" ? (
            <div className="rounded-xl border border-white/10 p-4">
              <div className="mb-2 flex items-center justify-between text-sm">
                <span className="inline-flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Subiendo…</span>
                <span className="tabular-nums">{Math.round(progress * 100)}%</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-white/10">
                <div className="h-full bg-gradient-to-r from-fuchsia-500 to-violet-500 transition-[width]" style={{ width: `${Math.round(progress * 100)}%` }} />
              </div>
            </div>
          ) : (
            <button type="submit" disabled={!file} className="w-full rounded-xl bg-gradient-to-r from-fuchsia-600 to-violet-600 py-3 text-sm font-bold shadow-glow-fuchsia transition hover:brightness-110 disabled:opacity-50">
              Publicar video
            </button>
          )}
        </div>
      </form>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-[#050508] px-3 pb-16 text-white sm:px-6">
      <TubeNav />
      <div className="mx-auto max-w-5xl">
        <div className="mb-6 flex items-center justify-between gap-3">
          <div>
            <Link href="/videos" className="text-xs text-white/45 hover:text-white">← UZEED Videos</Link>
            <h1 className="mt-1 text-xl font-black sm:text-2xl">Subir video</h1>
          </div>
          <Link href="/videos/mis-videos" className="rounded-xl border border-white/10 px-3 py-2 text-sm text-white/70 hover:text-white">Mis videos</Link>
        </div>
        {children}
      </div>
    </div>
  );
}
