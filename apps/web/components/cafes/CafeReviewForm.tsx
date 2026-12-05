"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Loader2, Star } from "lucide-react";
import { apiFetch, friendlyErrorMessage } from "../../lib/api";
import useMe from "../../hooks/useMe";

/** Opinión del usuario (una por café; si ya opinó, la puede cambiar). */
export default function CafeReviewForm({ slug, path }: { slug: string; path: string }) {
  const { me, loading } = useMe();
  const [stars, setStars] = useState(0);
  const [hover, setHover] = useState(0);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [had, setHad] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!me?.user) return;
    apiFetch<{ mine: { stars: number; comment: string | null } | null }>(`/cafes/${slug}/mine`)
      .then((r) => {
        if (r.mine) {
          setStars(r.mine.stars);
          setComment(r.mine.comment || "");
          setHad(true);
        }
      })
      .catch(() => {});
  }, [me?.user, slug]);

  if (loading) return null;
  if (!me?.user) {
    return (
      <p className="rounded-2xl border border-white/[0.08] bg-white/[0.02] px-4 py-3 text-sm text-white/55">
        <Link href={`/login?next=${encodeURIComponent(path)}`} className="font-medium text-amber-200 hover:text-amber-100">Inicia sesión</Link> para dejar tu opinión.
      </p>
    );
  }

  const submit = async () => {
    if (!stars) return setError("Elige de 1 a 5 estrellas.");
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/cafes/${slug}/review`, { method: "POST", body: JSON.stringify({ stars, comment }) });
      setDone(true);
      setHad(true);
    } catch (err: any) {
      setError(err?.body?.message || friendlyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4">
      <p className="text-sm font-medium text-white/85">{had ? "Tu opinión" : "¿Fuiste? Deja tu opinión"}</p>
      <div className="mt-2 flex gap-1" onMouseLeave={() => setHover(0)}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            aria-label={`${n} estrellas`}
            onMouseEnter={() => setHover(n)}
            onClick={() => { setStars(n); setDone(false); }}
            className="p-0.5"
          >
            <Star className={`h-7 w-7 transition ${(hover || stars) >= n ? "fill-amber-400 text-amber-400" : "text-white/20"}`} />
          </button>
        ))}
      </div>
      <textarea
        value={comment}
        onChange={(e) => { setComment(e.target.value); setDone(false); }}
        maxLength={600}
        rows={3}
        placeholder="Atención, café, ambiente… (opcional)"
        className="mt-3 w-full resize-none rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm text-white placeholder:text-white/30 focus:border-amber-400/40 focus:outline-none"
      />
      {error && <p className="mt-2 text-[13px] text-rose-300">{error}</p>}
      <div className="mt-3 flex items-center gap-3">
        <button type="button" disabled={busy} onClick={submit} className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-600 px-4 py-2 text-sm font-semibold text-white transition hover:brightness-110 disabled:opacity-50">
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
          {had ? "Actualizar" : "Publicar opinión"}
        </button>
        {done && <span className="text-[13px] text-emerald-300">¡Gracias! Se verá en unos minutos.</span>}
      </div>
    </div>
  );
}
