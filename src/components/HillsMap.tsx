"use client";

import { useEffect, useRef, useState } from "react";
import "leaflet/dist/leaflet.css";
import type { Map as LMap, TileLayer } from "leaflet";
import { cssColor } from "@/lib/looks";
import { climbCount, metres, type Peak } from "@/lib/hills";
import Seg from "./Seg";

/** Every summit with a position: climbed ones filled, wishes as rings, and the saved tracks. */
export default function HillsMap({ peaks, onOpen }: { peaks: Peak[]; onOpen: (p: Peak) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<LMap | null>(null);
  const tiles = useRef<TileLayer | null>(null);
  const open = useRef(onOpen);
  const fitted = useRef(false);
  const [show, setShow] = useState<"all" | "climbed" | "wish">("all");
  const [base, setBase] = useState<"topo" | "osm">("topo");
  const [ready, setReady] = useState(false);
  useEffect(() => {
    open.current = onOpen;
  }, [onOpen]);
  const at = peaks.filter((p) => p.lat != null && p.lon != null);
  const list = at.filter((p) => (show === "climbed" ? climbCount(p) > 0 : show === "wish" ? p.wish : true));
  const key = list.map((p) => `${p.id}${climbCount(p)}${p.wish}${p.routes.length}`).join();

  useEffect(() => {
    let dead = false;
    (async () => {
      const L = (await import("leaflet")).default;
      if (dead || !el.current || map.current) return;
      map.current = L.map(el.current, { scrollWheelZoom: false }).setView([46.2, 14.6], 8);
      setReady(true);
    })();
    return () => {
      dead = true;
    };
  }, []);
  useEffect(() => {
    if (!ready) return;
    (async () => {
      const L = (await import("leaflet")).default;
      const m = map.current;
      if (!m) return;
      if (tiles.current) m.removeLayer(tiles.current);
      const osm = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
      tiles.current =
        base === "topo"
          ? L.tileLayer("https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", { maxZoom: 17, attribution: `${osm}, SRTM · &copy; <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)` })
          : L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: osm });
      tiles.current.addTo(m);
      tiles.current.bringToBack();
    })();
  }, [base, ready]);
  useEffect(() => {
    if (!ready) return;
    (async () => {
      const L = (await import("leaflet")).default;
      const m = map.current;
      if (!m) return;
      m.eachLayer((l) => {
        if (!(l instanceof L.TileLayer)) m.removeLayer(l);
      });
      const pts: [number, number][] = [];
      for (const p of list) {
        for (const r of p.routes) if (r.track) L.polyline(r.track, { color: cssColor("--alert", "#f2600c"), weight: 3, opacity: 0.9 }).bindTooltip(r.name).addTo(m);
        const n = climbCount(p);
        const pop = document.createElement("div");
        pop.className = "tm-pop";
        const b = document.createElement("strong");
        b.textContent = p.name;
        const s = document.createElement("div");
        s.textContent = [p.ele != null ? metres(p.ele) : "", n ? `climbed ${n}×` : "", p.wish ? "on the wishlist" : ""].filter(Boolean).join(" · ");
        const go = document.createElement("button");
        go.className = "link";
        go.textContent = "Open";
        go.onclick = () => open.current(p);
        pop.append(b, s, go);
        L.circleMarker([p.lat!, p.lon!], {
          radius: n ? Math.min(12, 7 + Math.log2(n)) : 7,
          color: n ? "#fff" : cssColor("--blue", "#1c7cff"),
          weight: n ? 2 : 4,
          fillColor: n ? cssColor("--ok", "#0a7a3a") : "#fff",
          fillOpacity: 1,
        })
          .bindPopup(pop, { minWidth: 150 })
          .addTo(m);
        pts.push([p.lat!, p.lon!]);
      }
      if (pts.length && !fitted.current) {
        m.fitBounds(L.latLngBounds(pts), { padding: [30, 30], maxZoom: 12 });
        fitted.current = true;
      }
    })();
    // `key` says what the list shows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ready]);
  useEffect(
    () => () => {
      map.current?.remove();
      map.current = null;
    },
    [],
  );
  const off = peaks.length - at.length;
  return (
    <div className="single">
      <section className="card">
        <div className="st-head">
          <h2>Map</h2>
          <Seg value={base} role="group" aria-label="Map style">
            {(["topo", "osm"] as const).map((b) => (
              <button key={b} className={base === b ? "on" : ""} aria-pressed={base === b} onClick={() => setBase(b)}>
                {b === "topo" ? "Contours" : "Streets"}
              </button>
            ))}
          </Seg>
        </div>
        <div className="chips">
          {(
            [
              ["all", `All ${at.length}`],
              ["climbed", "Climbed"],
              ["wish", "Wishlist"],
            ] as const
          ).map(([k, l]) => (
            <button key={k} className={`chip${show === k ? " on" : ""}`} aria-pressed={show === k} onClick={() => setShow(k)}>
              {l}
            </button>
          ))}
        </div>
        <div ref={el} className="tmap hl-map" role="region" aria-label="Map of summits" />
        <ul className="tmap-key small">
          <li>
            <i style={{ background: "var(--ok)" }} /> Climbed, bigger the more often
          </li>
          <li>
            <i style={{ background: "#fff", borderColor: "var(--blue)", borderWidth: 3 }} /> Wishlist
          </li>
          <li>
            <i style={{ background: "var(--alert)" }} /> Your tracks
          </li>
        </ul>
        {off > 0 && (
          <p className="small muted">
            {off} {off === 1 ? "summit has" : "summits have"} no position and {off === 1 ? "isn't" : "aren't"} on the map.
          </p>
        )}
      </section>
    </div>
  );
}
