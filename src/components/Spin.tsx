"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { useHere } from "@/lib/useHere";
import type { Incident, MajorEvent } from "@/lib/spin";
import { spinColor } from "@/lib/spinColor";

const SpinMap = dynamic(() => import("./SpinMap"), {
  ssr: false,
  loading: () => <p className="muted small">Loading map…</p>,
});

export type SpinIncident = Incident & { km: number };
export type SpinData = {
  from: "here" | "home";
  /** The centre used, rounded to about 1 km. */
  at?: [number, number];
  km: number | null;
  checked?: number;
  incidents?: SpinIncident[];
  major?: (MajorEvent & { km: number | null })[];
  total?: number;
  map: string;
  error?: string;
  /** SPIN can't be read from the server at all: only the link to its map. */
  blocked?: boolean;
};

const RADII = [
  { id: "15", label: "15 km" },
  { id: "30", label: "30 km" },
  { id: "60", label: "60 km" },
  { id: "all", label: "Slovenia" },
];
const KINDS = ["Fire", "Road accident", "Technical help", "Other"];

const hm = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Ljubljana",
  hour: "2-digit",
  minute: "2-digit",
});
function ago(t: number, now: number) {
  const m = Math.max(0, Math.round((now - t) / 60000));
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
}

/**
 * Fire brigade and rescue call-outs from SPIN (spin3.sos112.si), the national 112 map: major events
 * (storms, floods) and every call-out of the last 24 hours around the user.
 */
export default function Spin() {
  const here = useHere();
  const [radius, setRadius] = useState("30");
  const [kind, setKind] = useState("all");
  const [open, setOpen] = useState<string | null>(null);
  const [d, setD] = useState<SpinData | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const lat = here ? Math.round(here.at[0] * 100) / 100 : null;
  const lon = here ? Math.round(here.at[1] * 100) / 100 : null;

  const load = useCallback(async () => {
    const q = new URLSearchParams({ km: radius });
    // Rounded to about 1 km: enough for distances.
    if (lat != null && lon != null) {
      q.set("lat", String(lat));
      q.set("lon", String(lon));
    }
    try {
      const r = await fetch(`/api/spin?${q}`);
      setD(await r.json());
    } catch {
      setD({
        from: "home",
        km: null,
        map: "https://spin3.sos112.si/javno/zemljevid",
        error: "Can't load call-outs.",
      });
    }
    setNow(Date.now());
  }, [radius, lat, lon]);

  useEffect(() => {
    load();
    const t = setInterval(load, 180_000);
    return () => clearInterval(t);
  }, [load]);

  const list = useMemo(
    () =>
      (d?.incidents ?? []).filter((i) =>
        kind === "all"
          ? true
          : kind === "Other"
            ? !KINDS.includes(i.type)
            : i.type === kind,
      ),
    [d, kind],
  );
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const i of d?.incidents ?? [])
      c[KINDS.includes(i.type) ? i.type : "Other"] =
        (c[KINDS.includes(i.type) ? i.type : "Other"] ?? 0) + 1;
    return c;
  }, [d]);
  const sent = d?.at;
  const center = useMemo<[number, number] | null>(
    () => (sent ? [sent[0], sent[1]] : null),
    // The same place gives the same array, so the map doesn't redraw on every refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sent?.[0], sent?.[1]],
  );
  const where = d?.from === "here" ? "you" : "home";

  if (d?.blocked)
    return (
      <div className="grid outside part-spin-off">
        <section className="card spin">
          <h2>Emergencies · SPIN</h2>
          <div className="spin-down">
            <p>
              Fire brigade and rescue call-outs of the last day, with places on
              a map, are on SPIN, the national 112 map.
            </p>
            <p className="muted small">{d.error}</p>
            <a className="btn" href={d.map} target="_blank" rel="noreferrer">
              Open the SPIN map ↗
            </a>
          </div>
        </section>
      </div>
    );

  return (
    <div className="grid outside part-spin">
      <div className="outside-col">
        <section className="card spin">
          <h2>
            Emergencies · {d?.km ? `${d.km} km around ${where}` : "Slovenia"}
          </h2>
          <div className="chips spin-chips">
            {RADII.map((r) => (
              <button
                key={r.id}
                className={radius === r.id ? "chip on" : "chip"}
                onClick={() => setRadius(r.id)}
              >
                {r.label}
              </button>
            ))}
          </div>
          {!d ? (
            <p className="muted">Loading call-outs…</p>
          ) : d.error ? (
            <div className="spin-down">
              <p className="muted">{d.error}</p>
              <a className="btn" href={d.map} target="_blank" rel="noreferrer">
                Open the SPIN map ↗
              </a>
            </div>
          ) : (
            <>
              {!!d.major?.length && (
                <div className="spin-major">
                  <h3>{d.km ? "Major events nearby" : "Major events"}</h3>
                  {d.major.map((m, i) => (
                    <div key={i} className="spin-mj" title={m.text}>
                      <b>{m.what}</b> in {m.place}
                      {m.calls != null && (
                        <span className="muted">
                          {" "}
                          · {m.calls} call{m.calls === 1 ? "" : "s"}
                        </span>
                      )}
                      {m.km != null && (
                        <span className="muted"> · ~{m.km} km</span>
                      )}
                    </div>
                  ))}
                </div>
              )}
              <div className="chips spin-chips">
                <button
                  className={kind === "all" ? "chip on" : "chip"}
                  onClick={() => setKind("all")}
                >
                  All {d.incidents?.length ?? 0}
                </button>
                {KINDS.filter((k) => counts[k]).map((k) => (
                  <button
                    key={k}
                    className={kind === k ? "chip on" : "chip"}
                    onClick={() => setKind(k)}
                  >
                    <i
                      className="spin-dot"
                      style={{ background: spinColor(k) }}
                    />
                    {k} {counts[k]}
                  </button>
                ))}
              </div>
              {!list.length ? (
                <p className="muted">
                  No call-outs in the last 24 hours
                  {d.km ? ` within ${d.km} km` : ""}.
                </p>
              ) : (
                <ul className="spin-list">
                  {list.map((i) => (
                    <li
                      key={i.id}
                      className={open === i.id ? "open" : ""}
                      onClick={() =>
                        i.text && setOpen(open === i.id ? null : i.id)
                      }
                    >
                      <i
                        className="spin-dot"
                        style={{ background: spinColor(i.type) }}
                      />
                      <div className="spin-main">
                        <div>
                          <b>{i.what}</b>
                          {i.what !== i.type && (
                            <span className="muted"> · {i.type}</span>
                          )}
                        </div>
                        <div className="muted small">
                          {i.place} · {i.km} km · {hm.format(i.at)} (
                          {ago(i.at, now)})
                        </div>
                        {i.text && open === i.id && (
                          <p className="spin-text" lang="sl">
                            {i.text}
                          </p>
                        )}
                      </div>
                      {i.text && (
                        <span className="spin-more muted small">
                          {open === i.id ? "less" : "report"}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <p className="muted small">
                Source:{" "}
                <a href={d.map} target="_blank" rel="noreferrer">
                  SPIN, Uprava RS za zaščito in reševanje ↗
                </a>
                {d.checked ? ` · checked ${ago(d.checked, now)}` : ""}. Places
                are approximate; reports are in Slovene.
              </p>
            </>
          )}
        </section>
      </div>
      <div className="outside-col">
        <section className="card">
          <h2>Map</h2>
          {d && !d.error ? (
            <SpinMap
              list={list}
              center={center}
              km={d.km}
              label={where === "you" ? "You" : "Home"}
            />
          ) : (
            <p className="muted small">
              The map shows call-outs once SPIN answers.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
