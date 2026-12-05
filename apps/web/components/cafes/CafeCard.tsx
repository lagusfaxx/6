import Link from "next/link";
import { Coffee, MapPin, Star } from "lucide-react";
import { cafeHref, comunaName, formatRating, type CafeCard as Cafe } from "../../lib/cafes";

/** Tarjeta del listado (componente de servidor: el HTML llega completo a Google). */
export default function CafeCard({ cafe, distanceKm, priority = false }: { cafe: Cafe; distanceKm?: number | null; priority?: boolean }) {
  const place = comunaName(cafe.comuna);
  return (
    <Link href={cafeHref(cafe)} className="group block rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/60">
      <div className="relative aspect-[4/3] overflow-hidden rounded-2xl border border-white/[0.08] bg-[#120d0a]">
        {cafe.cover ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={cafe.cover}
            alt={`${cafe.name}, café con piernas en ${place}`}
            loading={priority ? "eager" : "lazy"}
            className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-amber-900/40 via-[#2a1a12] to-transparent">
            <Coffee className="h-10 w-10 text-amber-200/20" />
          </div>
        )}
        {cafe.googleRating != null && (
          <span className="absolute left-3 top-3 flex items-center gap-1 rounded-full bg-black/65 px-2.5 py-1 text-[12px] font-semibold text-white backdrop-blur">
            <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
            {formatRating(cafe.googleRating)}
            <span className="font-normal text-white/60">Google</span>
          </span>
        )}
      </div>
      <div className="mt-3 px-0.5">
        <h3 className="truncate text-[15px] font-semibold text-white group-hover:text-amber-100">{cafe.name}</h3>
        <p className="mt-0.5 flex items-center gap-1 truncate text-[13px] text-white/50">
          <MapPin className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{cafe.address.split(",")[0]} · {place}</span>
        </p>
        <p className="mt-1 text-[12px] text-white/40">
          {cafe.googleRatingCount ? `${cafe.googleRatingCount.toLocaleString("es-CL")} reseñas en Google` : "Sin reseñas en Google"}
          {cafe.ratingCount > 0 && cafe.rating != null && <> · ★ {formatRating(cafe.rating)} en UZEED ({cafe.ratingCount})</>}
          {distanceKm != null && <> · a {distanceKm < 1 ? `${Math.round(distanceKm * 1000)} m` : `${distanceKm.toFixed(1).replace(".", ",")} km`}</>}
        </p>
      </div>
    </Link>
  );
}
