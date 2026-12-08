"use client";

/**
 * Cuerpo del home.
 *
 * Antes eran seis bloques apilados (carrusel de novedades + cuatro secciones
 * plegables + grilla de destacadas) antes de llegar al feed real. Cada uno era
 * un riel horizontal distinto sobre el mismo conjunto de perfiles.
 *
 * La evidencia de usabilidad va en contra de eso: en móvil la gente hace
 * scroll, no swipe, y de un carrusel prácticamente solo se ve la primera
 * lámina. Un grid vertical denso de fotos es lo que se escanea bien.
 *
 * Así que el cuerpo queda en dos piezas: la sección Gold (Diamond va más
 * arriba, sobre el mapa) y el grid infinito.
 */

import DestacadasGrid, { type DestacadaProfile } from "./DestacadasGrid";
import InfiniteFeed from "./InfiniteFeed";

type Props = {
  /** Perfiles del plan Gold. Diamond va arriba del mapa, no aquí. */
  goldProfiles: DestacadaProfile[];
  /** Perfiles que ya salieron más arriba en el inicio. */
  excludeIds?: string[];
};

export default function HomeFeed({ goldProfiles, excludeIds }: Props) {
  const gold = goldProfiles.slice(0, 10);

  return (
    <>
      {/* Cada rango aparece una sola vez: Diamond sobre el mapa y Gold aquí.
          Repetirlos en las dos zonas mostraba a la misma persona dos veces. */}
      {gold.length > 0 && <DestacadasGrid profiles={gold} tier="GOLD" />}

      {/* Sin filtro de categoría: con "escort,masajes" quedaban fuera las de
          otras categorías (experiencias íntimas, videollamadas) aunque sí
          salían en Novedades. El inicio muestra a todas. */}
      {/* El inicio es la vitrina: sin las "No disponible" (siguen en los
          listados) y con menos publicidad que los listados. */}
      <InfiniteFeed categorySlug="" adSlot="homeFeed" excludeIds={excludeIds} includeExpired={false} adFirst={12} adEvery={24} adMax={3} />
    </>
  );
}
