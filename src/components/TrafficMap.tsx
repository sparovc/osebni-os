"use client";

import { useEffect, useRef, useState } from "react";
import "leaflet/dist/leaflet.css";
import type { Map as LMap, LatLngBoundsExpression } from "leaflet";
import type { Severity, TrafficView } from "@/lib/promet";
import { cssColor } from "@/lib/looks";

const COLOR: Record<Severity, string> = {
  closed: "#e5243b",
  accident: "#ff7a00",
  jam: "#ffbf00",
  roadworks: "#2f6bff",
  other: "#8a90a0",
};

const LABEL: Record<Severity, string> = {
  closed: "Closed",
  accident: "Accident",
  jam: "Jam",
  roadworks: "Roadworks",
  other: "Other",
};

/** Builds popup content as DOM nodes, so text from promet.si is never parsed as HTML. */
function box(title: string, lines: string[], img?: string): HTMLElement {
  const d = document.createElement("div");
  d.className = "tm-pop";
  const b = document.createElement("strong");
  b.textContent = title;
  d.append(b);
  for (const l of lines.filter(Boolean)) {
    const p = document.createElement("div");
    p.textContent = l;
    d.append(p);
  }
  if (img) {
    const i = document.createElement("img");
    i.src = img;
    i.alt = title;
    i.loading = "lazy";
    d.append(i);
  }
  return d;
}

/** Zoomable map of the user's traffic: home, events on watched roads or nearby, chosen cameras. */
const TRIP = ["#7a3cff", "#00a3a3", "#d6336c", "#2b8a3e", "#e8590c"];

export default function TrafficMap({
  t,
  here,
}: {
  t: TrafficView;
  here: [number, number] | null;
}) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<LMap | null>(null);
  const all = useRef<LatLngBoundsExpression | null>(null);
  const [view, setView] = useState<"here" | "all">("here");

  useEffect(() => {
    let dead = false;
    (async () => {
      const L = (await import("leaflet")).default;
      if (dead || !el.current) return;
      if (!map.current) {
        map.current = L.map(el.current, {
          zoomControl: true,
          attributionControl: true,
          scrollWheelZoom: false,
        });
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 18,
          attribution:
            '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · traffic: promet.si',
        }).addTo(map.current);
      }
      const m = map.current;
      m.eachLayer((l) => {
        if (!(l instanceof L.TileLayer)) m.removeLayer(l);
      });
      const pts: [number, number][] = [t.homeAt];
      (t.trips ?? []).forEach((trip, i) => {
        if (trip.line.length < 2) return;
        const col = TRIP[i % TRIP.length];
        L.polyline(trip.line, { color: "#fff", weight: 8, opacity: 0.8 }).addTo(
          m,
        );
        L.polyline(trip.line, { color: col, weight: 4, opacity: 0.95 })
          .bindPopup(
            box(trip.name, [
              trip.km != null ? `${trip.km} km` : "",
              trip.minutes != null ? `≈${trip.minutes} min` : "",
            ]),
          )
          .addTo(m);
        L.circleMarker(trip.to, {
          radius: 6,
          color: "#fff",
          weight: 2,
          fillColor: col,
          fillOpacity: 1,
        })
          .bindPopup(box(trip.name, ["Trip destination"]))
          .addTo(m);
        pts.push(trip.to);
      });
      if (here) {
        L.circleMarker(here, {
          radius: 7,
          color: cssColor("--card", "#fff"),
          weight: 3,
          fillColor: cssColor("--blue", "#1c7cff"),
          fillOpacity: 1,
        })
          .bindPopup(box("You", ["Your current position"]))
          .addTo(m);
      }
      L.circleMarker(t.homeAt, {
        radius: 8,
        color: cssColor("--card", "#fff"),
        weight: 3,
        fillColor: cssColor("--alert", "#f2600c"),
        fillOpacity: 1,
      })
        .bindPopup(box(t.home || "Home", ["Your home"]))
        .addTo(m);
      for (const e of t.events ?? []) {
        if (!e.at) continue;
        pts.push(e.at);
        const extra = [
          `${LABEL[e.severity]}${e.road ? ` · ${e.road}` : ""}`,
          e.queueKm ? `Queue ${e.queueKm} km` : "",
          e.delayMin ? `Delay ${e.delayMin} min` : "",
          e.description,
        ];
        L.circleMarker(e.at, {
          radius: 9,
          color: "#111",
          weight: 1.5,
          fillColor: COLOR[e.severity],
          fillOpacity: 0.95,
        })
          .bindPopup(box(e.title, extra), { maxWidth: 280 })
          .addTo(m);
      }
      for (const c of t.cameras ?? []) {
        if (!c.at) continue;
        pts.push(c.at);
        L.circleMarker(c.at, {
          radius: 7,
          color: "#fff",
          weight: 2,
          fillColor: "#111",
          fillOpacity: 1,
        })
          .bindPopup(box(`📷 ${c.title}`, [c.region], c.src), {
            maxWidth: 300,
            minWidth: 240,
          })
          .addTo(m);
      }
      if (here) pts.push(here);
      all.current = L.latLngBounds(pts).pad(0.15);
      if (view === "all" && pts.length > 1)
        m.fitBounds(all.current, { maxZoom: 12 });
      else m.setView(here ?? t.homeAt, 11);
    })();
    return () => {
      dead = true;
    };
  }, [t, here, view]);

  useEffect(
    () => () => {
      map.current?.remove();
      map.current = null;
    },
    [],
  );

  return (
    <>
      <div ref={el} className="tmap" role="region" aria-label="Traffic map" />
      <ul className="tmap-key small">
        {(Object.keys(COLOR) as Severity[]).map((k) => (
          <li key={k}>
            <i style={{ background: COLOR[k] }} />
            {LABEL[k]}
          </li>
        ))}
        <li>
          <i className="cam" />
          Camera
        </li>
        <li>
          <i style={{ background: "var(--blue)", borderColor: "var(--card)" }} />
          You
        </li>
        <li>
          <i style={{ background: "var(--alert)", borderColor: "var(--card)" }} />
          Home
        </li>
        <li className="tmap-view">
          <button
            type="button"
            className="chip"
            onClick={() => setView((v) => (v === "all" ? "here" : "all"))}
          >
            {view === "all" ? "Back to me" : "Show everything"}
          </button>
        </li>
      </ul>
    </>
  );
}
