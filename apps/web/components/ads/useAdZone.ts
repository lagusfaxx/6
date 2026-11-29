"use client";

import { useEffect, useState } from "react";
import useMe from "../../hooks/useMe";
import { NO_ADS_PROFILE_TYPES, loadAdsConfig, type AdSlotName } from "./AdSlot";

/**
 * zoneid de un espacio si a este usuario le corresponde ver anuncios, o null.
 * `ready` indica que ya se sabe la respuesta (config y sesión cargadas).
 */
export default function useAdZone(slot: AdSlotName): { zoneId: string | null; ready: boolean } {
  const { me, loading } = useMe();
  const [cfg, setCfg] = useState<{ zoneId: string | null } | null>(null);

  useEffect(() => {
    let alive = true;
    loadAdsConfig().then((c) => {
      if (alive) setCfg({ zoneId: c?.enabled ? c.zones[slot] || null : null });
    });
    return () => {
      alive = false;
    };
  }, [slot]);

  const hidden = NO_ADS_PROFILE_TYPES.has(String(me?.user?.profileType || "").toUpperCase());
  return { zoneId: cfg && !hidden ? cfg.zoneId : null, ready: Boolean(cfg) && !loading };
}
