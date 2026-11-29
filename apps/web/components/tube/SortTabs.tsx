import Link from "next/link";
import { TUBE_SORTS, type TubeSort } from "../../lib/tube";

export default function SortTabs({ sort, hrefFor }: { sort: TubeSort; hrefFor: (s: TubeSort) => string }) {
  return (
    <div className="flex gap-1 self-start overflow-x-auto rounded-xl border border-white/[0.07] bg-white/[0.02] p-1 [scrollbar-width:none]">
      {TUBE_SORTS.map((s) => (
        <Link
          key={s.value}
          href={hrefFor(s.value)}
          rel={s.value === "recientes" ? undefined : "nofollow"}
          className={`shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition ${sort === s.value ? "bg-gradient-to-r from-fuchsia-600/90 to-violet-600/90 text-white" : "text-white/60 hover:text-white"}`}
        >
          {s.label}
        </Link>
      ))}
    </div>
  );
}
