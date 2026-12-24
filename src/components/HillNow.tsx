"use client";

import { useEffect, useRef, useState } from "react";
import type { CamPlace, Frame } from "@/lib/hillsWx";
import { metres, type Closure } from "@/lib/hills";
import { Avalanche, Cam, send, SnowList, type CamView, type Snow } from "./hillsUi";
import { ClosedList } from "./HillPeak";
import { MountainRoads } from "./RoadCams";

type Now = { cams: CamPlace[]; snow: Snow[]; closed: Closure[] | null; avalanche: string; home: [number, number] };

/** A camera place that loads its pictures when it scrolls into view, with a button per direction. */
function CamPlaceCard({ c }: { c: CamPlace }) {
  const el = useRef<HTMLDivElement>(null);
  const [dir, setDir] = useState(c.dirs[0]);
  const [seen, setSeen] = useState(false);
  const [got, setGot] = useState<{ dir: string; frames: Frame[] | null } | null>(null);
  // Until the user picks a direction, one without pictures is skipped for the next.
  const [picked, setPicked] = useState(false);
  useEffect(() => {
    if (!el.current) return;
    const o = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && setSeen(true), { rootMargin: "300px" });
    o.observe(el.current);
    return () => o.disconnect();
  }, []);
  useEffect(() => {
    if (!seen) return;
    let dead = false;
    send("GET", `/api/hills/now?cam=${encodeURIComponent(c.id)}&dir=${dir}`)
      .then((j) => !dead && setGot({ dir, frames: j.frames }))
      .catch(() => !dead && setGot({ dir, frames: null }));
    return () => {
      dead = true;
    };
  }, [seen, c.id, dir]);
  const ready = got?.dir === dir ? got : null;
  const empty = !!ready && !ready.frames?.length;
  const next = empty && !picked ? c.dirs[c.dirs.indexOf(dir) + 1] : undefined;
  useEffect(() => {
    if (next) setDir(next);
  }, [next]);
  const off = empty && !picked && !next;
  const view: CamView | null = ready?.frames?.length ? { ...c, dir, km: null, frames: ready.frames } : null;
  return (
    <div ref={el} className={`hl-place${off ? " off" : ""}`}>
      {view ? (
        <Cam key={dir} c={view} />
      ) : (
        <div className="hl-nocam">
          <b>{c.name}</b>
          <small className="muted">
            {c.ele != null ? `${metres(c.ele)} · ` : ""}
            {ready ? "no picture right now" : "loading…"}
          </small>
        </div>
      )}
      {c.dirs.length > 1 && !off && (
        <div className="hl-dirs" role="group" aria-label={`${c.name}: direction`}>
          {c.dirs.map((d) => (
            <button key={d} className={`chip${d === dir ? " on" : ""}`} aria-pressed={d === dir} onClick={() => {
                setPicked(true);
                setDir(d);
              }}>
              {d}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** The mountains right now: ARSO's cameras and snow, and the paths PZS has closed. */
export default function HillNow() {
  const [d, setD] = useState<Now | null>(null);
  const [err, setErr] = useState("");
  const [allSnow, setAllSnow] = useState(false);
  useEffect(() => {
    send("GET", "/api/hills/now").then(setD).catch((e) => setErr(e.message));
  }, []);
  if (!d)
    return (
      <div className="single">
        <section className="card">
          <h2>Conditions</h2>
          <p className={err ? "err" : "muted"}>{err || "Loading…"}</p>
        </section>
      </div>
    );
  const snow = allSnow ? d.snow : d.snow.slice(0, 8);
  return (
    <div className="hl-now">
      <div className="hl-col">
        <section className="card hl-cams-card">
          <h2>Mountain cameras</h2>
          {d.cams.length ? (
            <>
              <p className="small muted">Slide back over the last three hours. Vir: ARSO.</p>
              <div className="hl-cams">
                {d.cams.map((c) => (
                  <CamPlaceCard key={c.id} c={c} />
                ))}
              </div>
            </>
          ) : (
            <p className="muted">ARSO&apos;s cameras aren&apos;t answering right now.</p>
          )}
        </section>
        <MountainRoads home={d.home} />
      </div>
      <div className="hl-col">
        <section className="card">
          <h2>Snow depth</h2>
          {snow.length ? <SnowList list={snow} /> : <p className="muted">No snow measured above 500 m.</p>}
          {d.snow.length > 8 && (
            <button className="link" onClick={() => setAllSnow(!allSnow)}>
              {allSnow ? "Highest 8" : `All ${d.snow.length} stations`}
            </button>
          )}
          <Avalanche url={d.avalanche} />
          <p className="small muted">Vir: ARSO.</p>
        </section>
        <section className="card">
          <h2>Closed paths</h2>
          {d.closed === null || !d.closed.length ? <p className="muted">The list couldn&apos;t be read right now.</p> : <ClosedList list={d.closed} />}
          <p className="small muted">
            From the Alpine Association of Slovenia (PZS).{" "}
            <a href="https://stanje-poti.pzs.si/" target="_blank" rel="noreferrer">
              Open their list ↗
            </a>
          </p>
        </section>
      </div>
    </div>
  );
}
