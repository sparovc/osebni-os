"use client";

import { useEffect, useRef } from "react";
import "leaflet/dist/leaflet.css";
import type { Map as LMap } from "leaflet";
import { spinColor } from "@/lib/spinColor";
import type { SpinIncident } from "./Spin";
import { cssColor } from "@/lib/looks";

/** Call-outs as coloured dots, with the search circle around the user (or home). */
export default function SpinMap({
  list,
  center,
  km,
  label,
}: {
  list: SpinIncident[];
  center: [number, number] | null;
  km: number | null;
  label: string;
}) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<LMap | null>(null);

  useEffect(() => {
    let dead = false;
    (async () => {
      const L = (await import("leaflet")).default;
      if (dead || !el.current) return;
      if (!map.current) {
        map.current = L.map(el.current, { scrollWheelZoom: false });
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 18,
          attribution:
            '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · call-outs: SPIN',
        }).addTo(map.current);
      }
      const m = map.current;
      m.eachLayer((l) => {
        if (!(l instanceof L.TileLayer)) m.removeLayer(l);
      });
      const pts: [number, number][] = [];
      for (const i of list) {
        const p = document.createElement("div");
        p.className = "tm-pop";
        const b = document.createElement("strong");
        b.textContent = i.what;
        const s = document.createElement("div");
        s.textContent = `${i.place} · ${new Date(i.at).toLocaleTimeString("en-GB", { timeZone: "Europe/Ljubljana", hour: "2-digit", minute: "2-digit" })}`;
        p.append(b, s);
        if (i.text) {
          const t = document.createElement("div");
          t.textContent = i.text;
          p.append(t);
        }
        L.circleMarker([i.lat, i.lon], {
          radius: 7,
          color: "#fff",
          weight: 2,
          fillColor: spinColor(i.type),
          fillOpacity: 0.95,
        })
          .bindPopup(p)
          .addTo(m);
        pts.push([i.lat, i.lon]);
      }
      if (center) {
        L.circleMarker(center, {
          radius: 6,
          color: "#111",
          weight: 2,
          fillColor: "#fff",
          fillOpacity: 1,
        })
          .bindTooltip(label)
          .addTo(m);
        if (km)
          L.circle(center, {
            radius: km * 1000,
            color: cssColor("--alert", "#f2600c"),
            weight: 1,
            fill: false,
            dashArray: "4 4",
          }).addTo(m);
      }
      if (center && km)
        m.fitBounds(L.latLng(center).toBounds(km * 2000), { padding: [8, 8] });
      else if (pts.length)
        m.fitBounds(L.latLngBounds(pts), { padding: [20, 20] });
      else m.setView(center ?? [46.12, 14.82], center ? 10 : 8);
    })();
    return () => {
      dead = true;
    };
  }, [list, center, km, label]);

  useEffect(
    () => () => {
      map.current?.remove();
      map.current = null;
    },
    [],
  );

  return <div ref={el} className="tmap spin-map" />;
}
