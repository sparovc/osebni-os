"use client";

import { useEffect, useState } from "react";

export type Here = { at: [number, number]; accuracy: number } | null;

const KEY = "oos-here";

/**
 * The device's current position, for centring maps. Asked once per browser session
 * (the browser itself remembers the permission); null until known or if refused.
 */
export function useHere(): Here {
  const [here, setHere] = useState<Here>(null);
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(KEY);
      if (saved) {
        const h = JSON.parse(saved) as {
          at: [number, number];
          accuracy: number;
          t: number;
        };
        setHere(h);
        // Fresh enough for a map; still refresh quietly below.
        if (Date.now() - h.t < 10 * 60e3) return;
      }
    } catch {}
    if (!("geolocation" in navigator)) return;
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const h = {
          at: [p.coords.latitude, p.coords.longitude] as [number, number],
          accuracy: p.coords.accuracy,
        };
        setHere(h);
        try {
          sessionStorage.setItem(KEY, JSON.stringify({ ...h, t: Date.now() }));
        } catch {}
      },
      () => {},
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 5 * 60e3 },
    );
  }, []);
  return here;
}
