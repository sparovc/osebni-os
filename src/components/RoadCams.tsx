"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { camerasNear, km, MAX_CAMERAS, onMountainRoad, type Camera, type NearCamera } from "@/lib/promet";
import { allCameras, cameraSrc } from "@/lib/trafficBrowser";

/** promet.si's list of the DARS and DRSI cameras, asked from the browser (it refuses servers abroad). */
function useCameras(): { cams: Camera[] | null; error: string } {
  const [s, set] = useState<{ cams: Camera[] | null; error: string }>({ cams: null, error: "" });
  useEffect(() => {
    let dead = false;
    allCameras()
      .then((cams) => !dead && set({ cams, error: "" }))
      .catch((e) => !dead && set({ cams: null, error: (e as Error).message }));
    return () => {
      dead = true;
    };
  }, []);
  return s;
}
/** Changes every two minutes, so a page left open shows new pictures. */
export function useStamp() {
  const [stamp, setStamp] = useState(() => Math.floor(Date.now() / 120_000));
  useEffect(() => {
    const t = setInterval(() => setStamp(Math.floor(Date.now() / 120_000)), 30_000);
    return () => clearInterval(t);
  }, []);
  return stamp;
}

export function CamImg({ src, title }: { src: string; title: string }) {
  const [failed, setFailed] = useState("");
  if (failed === src) return <div className="tr-cam-off small muted">Camera image unavailable right now.</div>;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={`Traffic camera ${title}`} loading="lazy" onError={() => setFailed(src)} />
  );
}

const far = (n: number) => (n < 10 ? n.toFixed(1) : Math.round(n)) + " km away";
/** One camera: its newest picture (opens full size), the road and which way it looks. */
export function RoadCam({ c, stamp, children }: { c: { title: string; road: string; view: string; src: string; km?: number }; stamp: number; children?: ReactNode }) {
  const src = `${c.src}${c.src.includes("?") ? "&" : "?"}t=${stamp}`;
  return (
    <figure>
      <a href={src} target="_blank" rel="noreferrer" aria-label={`${c.title}: full size`}>
        <CamImg src={src} title={c.title} />
      </a>
      <figcaption className="small">
        <span>
          <b>{c.title}</b> <small className="muted">{[c.road, c.view, c.km != null ? far(c.km) : ""].filter(Boolean).join(" · ")}</small>
        </span>
        {children}
      </figcaption>
    </figure>
  );
}

const show = (c: NearCamera) => ({ ...c, src: cameraSrc(c) });
/** Road cameras around a summit or a start. Nothing at all when none is near. */
export function RoadCams({ title, at, n, within, children }: { title: string; at: [number, number]; n: number; within: number; children?: ReactNode }) {
  const { cams, error } = useCameras();
  const stamp = useStamp();
  const [lat, lon] = at;
  const near = useMemo(() => (cams ? camerasNear(cams, [lat, lon], { n, within, mountainFirst: true }) : null), [cams, lat, lon, n, within]);
  if (near && !near.length && !children) return null;
  return (
    <>
      <h3>{title}</h3>
      {near ? (
        <div className="tr-cams">
          {near.map((c) => (
            <RoadCam key={c.id} c={show(c)} stamp={stamp} />
          ))}
        </div>
      ) : (
        <p className="small muted">{error || "Loading…"}</p>
      )}
      <p className="small muted">
        {near && near.length > 0 && "Source: promet.si (DARS, DRSI). "}
        {children}
      </p>
    </>
  );
}

/** ZVSP lets others show its pictures only with written permission, so there is just a link. */
export const nearZvsp = (at: [number, number]) => km(at, [46.43, 14.23]) < 13;
export const ZvspLink = () => (
  <>
    ZVSP has live cameras of Zelenica, Ljubelj, Stol and Dobrča:{" "}
    <a href="https://www.zvsp.si/kamere-v-zivo" target="_blank" rel="noreferrer">
      open them ↗
    </a>
  </>
);

/** Passes and roads to trailheads, for the state of the road before a trip. */
export function MountainRoads({ home }: { home: [number, number] }) {
  const { cams, error } = useCameras();
  const stamp = useStamp();
  const [all, setAll] = useState(false);
  const [lat, lon] = home;
  const list = useMemo(() => (cams ? camerasNear(cams.filter(onMountainRoad), [lat, lon], { n: 60, within: 400 }) : null), [cams, lat, lon]);
  return (
    <section className="card hl-cams-card">
      <h2>Mountain roads</h2>
      {!list ? (
        <p className="muted">{error || "Loading…"}</p>
      ) : (
        <>
          <p className="small muted">
            Passes and roads to trailheads, nearest to home first. Source: promet.si (DRSI). <ZvspLink />
          </p>
          <div className="tr-cams">
            {(all ? list : list.slice(0, 9)).map((c) => (
              <RoadCam key={c.id} c={show(c)} stamp={stamp} />
            ))}
          </div>
          {list.length > 9 && (
            <button className="link" onClick={() => setAll(!all)}>
              {all ? "Nearest 9" : `All ${list.length} cameras`}
            </button>
          )}
        </>
      )}
    </section>
  );
}

const plain = (t: string) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const KINDS = { all: "All", hills: "Mountain roads", motorway: "Motorways", other: "Other roads" } as const;
type Which = keyof typeof KINDS;
/** Every road camera in Slovenia with its picture, nearest to home first; ★ keeps it on the Traffic page. */
export function CameraFinder({ home, chosen, onToggle }: { home: [number, number]; chosen: string[]; onToggle: (id: string) => void }) {
  const { cams, error } = useCameras();
  const stamp = useStamp();
  const [q, setQ] = useState("");
  const [which, setWhich] = useState<Which>("all");
  const [n, setN] = useState(12);
  const [lat, lon] = home;
  const list = useMemo(() => {
    const words = plain(q).split(/\s+/).filter(Boolean);
    return camerasNear(cams ?? [], [lat, lon], { n: 1000, within: 1000 }).filter((c) => {
      const fast = /^[AH]\d/.test(c.road);
      if (which === "hills" ? !onMountainRoad(c) : which === "motorway" ? !fast : which === "other" ? fast : false) return false;
      const text = plain(`${c.title} ${c.about} ${c.region}`);
      return words.every((w) => text.includes(w));
    });
  }, [cams, lat, lon, q, which]);
  if (!cams) return <p className="muted small">{error || "Loading cameras…"}</p>;
  const full = chosen.length >= MAX_CAMERAS;
  return (
    <div className="cam-find">
      <input
        type="search"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setN(12);
        }}
        placeholder="A place or a road: Ljubelj, Karavanke, A2, G2-101"
        aria-label="Find a camera"
      />
      <div className="chips">
        {(Object.keys(KINDS) as Which[]).map((k) => (
          <button
            key={k}
            className={`chip${which === k ? " on" : ""}`}
            aria-pressed={which === k}
            onClick={() => {
              setWhich(k);
              setN(12);
            }}
          >
            {KINDS[k]}
          </button>
        ))}
      </div>
      <p className="small muted">
        {list.length} {list.length === 1 ? "camera" : "cameras"}, nearest to home first.
        {full ? ` You keep ${MAX_CAMERAS}, the most there's room for: remove one to add another.` : ""}
      </p>
      <div className="tr-cams">
        {list.slice(0, n).map((c) => {
          const on = chosen.includes(c.id);
          return (
            <RoadCam key={c.id} c={show(c)} stamp={stamp}>
              <button className={`chip${on ? " on" : ""}`} aria-pressed={on} disabled={!on && full} onClick={() => onToggle(c.id)} aria-label={on ? `Remove ${c.title}` : `Keep ${c.title}`}>
                {on ? "✓ Kept" : "+ Keep"}
              </button>
            </RoadCam>
          );
        })}
      </div>
      {list.length > n && (
        <button className="btn ghost" onClick={() => setN(n + 24)}>
          Show more
        </button>
      )}
    </div>
  );
}
