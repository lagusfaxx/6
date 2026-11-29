"use client";

import { useState } from "react";
import { Share2, ThumbsDown, ThumbsUp, Check } from "lucide-react";
import { apiFetch } from "../../lib/api";

export default function VideoActions({
  videoId,
  canReact,
  initialLikes,
  initialDislikes,
  initialReaction,
}: {
  videoId: string;
  canReact: boolean;
  initialLikes: number;
  initialDislikes: number;
  initialReaction: number;
}) {
  const [likes, setLikes] = useState(initialLikes);
  const [dislikes, setDislikes] = useState(initialDislikes);
  const [mine, setMine] = useState(initialReaction);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  async function react(value: 1 | -1) {
    if (busy) return;
    const next = mine === value ? 0 : value;
    setBusy(true);
    try {
      const res = await apiFetch<{ value: number; likeCount?: number; dislikeCount?: number }>(
        `/tube/videos/${encodeURIComponent(videoId)}/react`,
        { method: "POST", body: JSON.stringify({ value: next }) },
      );
      setMine(res.value);
      if (res.likeCount != null) setLikes(res.likeCount);
      if (res.dislikeCount != null) setDislikes(res.dislikeCount);
    } catch (err: any) {
      if (err?.status === 401) window.location.href = `/login?next=${encodeURIComponent(window.location.pathname)}`;
    } finally {
      setBusy(false);
    }
  }

  async function share() {
    const url = window.location.href;
    try {
      if (navigator.share) await navigator.share({ url, title: document.title });
      else {
        await navigator.clipboard.writeText(url);
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      }
    } catch {
      /* cancelado */
    }
  }

  const total = likes + dislikes;
  const pct = total ? Math.round((likes / total) * 100) : null;
  const btn = "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium transition active:scale-95 disabled:opacity-60";

  return (
    <div className="flex items-center gap-2 overflow-x-auto [scrollbar-width:none]">
      {canReact && (
        <>
          <button type="button" disabled={busy} onClick={() => react(1)} aria-pressed={mine === 1}
            className={`${btn} ${mine === 1 ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300" : "border-white/10 text-white/75 hover:text-white"}`}>
            <ThumbsUp className="h-4 w-4" /> {likes}
          </button>
          <button type="button" disabled={busy} onClick={() => react(-1)} aria-pressed={mine === -1}
            className={`${btn} ${mine === -1 ? "border-rose-500/50 bg-rose-500/15 text-rose-300" : "border-white/10 text-white/75 hover:text-white"}`}>
            <ThumbsDown className="h-4 w-4" /> {dislikes}
          </button>
          {pct != null && <span className="shrink-0 text-xs text-white/45">{pct}%</span>}
        </>
      )}
      <button type="button" onClick={share} className={`${btn} border-white/10 text-white/75 hover:text-white`}>
        {copied ? <Check className="h-4 w-4" /> : <Share2 className="h-4 w-4" />} <span>{copied ? "Copiado" : "Compartir"}</span>
      </button>
    </div>
  );
}
