"use client";

import { type ReactNode, useEffect } from "react";
import {
  GPS_AT_KEY,
  LocationFilterContext,
  useLocationFilterState,
} from "../hooks/useLocationFilter";

export default function LocationFilterProvider({ children }: { children: ReactNode }) {
  const value = useLocationFilterState();

  // Request GPS after first paint — deferred so it doesn't block LCP.
  // Children render immediately with no location (showing default/featured
  // content), then re-render with distance once GPS resolves.
  /* Con el permiso ya dado, el GPS guardado se actualiza en silencio si
     tiene más de 30 min (no se le vuelve a preguntar a nadie). */
  useEffect(() => {
    if (!navigator.geolocation || !navigator.permissions?.query) return;
    let at = 0;
    try {
      at = Number(localStorage.getItem(GPS_AT_KEY)) || 0;
    } catch {}
    if (Date.now() - at < 30 * 60 * 1000) return;
    navigator.permissions
      .query({ name: "geolocation" as PermissionName })
      .then((p) => {
        if (p.state !== "granted") return;
        navigator.geolocation.getCurrentPosition(
          (pos) => value.setGps([pos.coords.latitude, pos.coords.longitude]),
          () => {},
          { enableHighAccuracy: false, timeout: 8000, maximumAge: 5 * 60 * 1000 },
        );
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!value.state.gpsLocation && value.state.mode === "gps" && navigator.geolocation) {
      // Wait for idle time or 2s max before requesting GPS
      const request = () => {
        navigator.geolocation.getCurrentPosition(
          (pos) => value.setGps([pos.coords.latitude, pos.coords.longitude]),
          () => {},
          { enableHighAccuracy: false, timeout: 4000 }
        );
      };

      if (typeof requestIdleCallback === "function") {
        const id = requestIdleCallback(request, { timeout: 2000 });
        return () => cancelIdleCallback(id);
      }
      const timer = setTimeout(request, 1000);
      return () => clearTimeout(timer);
    }
  }, []);

  return (
    <LocationFilterContext.Provider value={value}>
      {children}
    </LocationFilterContext.Provider>
  );
}
