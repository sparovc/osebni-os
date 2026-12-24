"use client";

import { useEffect, useRef, useState } from "react";
import type { CamView, Station } from "@/lib/hillsWx";
import { metres, parseWhen, type Gear, type Peak, type SummitDay, type Trip, type Verdict } from "@/lib/hills";

export type HillsData = { peaks: Peak[]; trips: Trip[]; gear: Gear[]; ai: boolean };
export type Day = SummitDay & { v: Verdict };
export type Snow = Station & { km?: number };
export type Pick = { name: string; alt?: string | null; ele: number | null; lat: number | null; lon: number | null };
/** Sends a change, shows the new data, and gives the answer or an error text. */
export type Act = (method: string, body?: unknown, query?: string) => Promise<{ error: string; j: Record<string, unknown> }>;
export type { CamView };

export async function send(method: string, url: string, body?: unknown) {
  const r = await fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "That didn't work. Try again.");
  return j;
}

export const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Ljubljana" }).format(new Date());
const dayFmt = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
/** "Today", "Sat 26 Dec". */
export const dayName = (d: string) => (d === today() ? "Today" : dayFmt.format(new Date(`${d}T12:00:00Z`)).replace(",", ""));
/** "Sat 26", for a row of days. */
export const dayShort = (d: string) => (d === today() ? "Today" : new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${d}T12:00:00Z`)).replace(",", ""));
export const LEVEL = { good: "Good", ok: "Fair", poor: "Poor" } as const;

/** How the weather looks, as a coloured word and what's against it. */
export function Look({ v }: { v: Verdict }) {
  return (
    <span className={`hl-v w-${v.level}`}>
      <b>{LEVEL[v.level]}</b>
      {v.why.length > 0 && <small> {v.why.join(", ")}</small>}
    </span>
  );
}

/** Finds a summit by name; one that isn't on the list can be added with its height by hand. */
export function PeakSearch({ value, onPick, label = "Summit" }: { value: Pick | null; onPick: (p: Pick | null) => void; label?: string }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Pick[] | null>(null);
  const [ele, setEle] = useState("");
  const asked = useRef("");
  useEffect(() => {
    const t = q.trim();
    asked.current = t;
    if (t.length < 2) return;
    const id = setTimeout(() => {
      send("GET", `/api/hills/search?q=${encodeURIComponent(t)}`)
        .then((j) => asked.current === t && setHits(j.peaks))
        .catch(() => asked.current === t && setHits([]));
    }, 200);
    return () => clearTimeout(id);
  }, [q]);
  if (value)
    return (
      <div className="wide hl-picked">
        <span>
          <b>{value.name}</b> <small className="muted">{value.ele != null ? metres(value.ele) : "height unknown"}</small>
        </span>
        <button type="button" className="chip" onClick={() => onPick(null)}>
          Change
        </button>
      </div>
    );
  const t = q.trim();
  const shown = t.length >= 2 ? hits : null;
  return (
    <div className="wide hl-search">
      <label>
        {label}
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Storžič, Triglav, Stol…" autoComplete="off" enterKeyHint="search" />
      </label>
      {shown && (
        <ul className="hl-hits">
          {shown.map((p) => (
            <li key={`${p.name}${p.lat}`}>
              <button type="button" onClick={() => onPick(p)}>
                <span>
                  <b>{p.name}</b> {p.alt && <small className="muted">{p.alt}</small>}
                </span>
                <small>{p.ele != null ? metres(p.ele) : ""}</small>
              </button>
            </li>
          ))}
          <li className="hl-own">
            <span className="muted small">{shown.length ? "Not here?" : "Not on the list."} Add “{t}” with its height:</span>
            <span className="row-btns">
              <input value={ele} onChange={(e) => setEle(e.target.value.replace(/\D/g, ""))} inputMode="numeric" placeholder="m" aria-label="Height in metres" />
              <button type="button" className="chip" onClick={() => onPick({ name: t, ele: ele ? +ele : null, lat: null, lon: null })}>
                Use
              </button>
            </span>
            <small className="muted">Summits © OpenStreetMap contributors</small>
          </li>
        </ul>
      )}
    </div>
  );
}

type Prec = "day" | "month" | "year";
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** When a climb was: an exact day, or only the month or the year for old ones. Gives text parseWhen understands. */
export function WhenPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const p = parseWhen(value, today());
  const [prec, setPrec] = useState<Prec>(p?.prec ?? "day");
  const [day, setDay] = useState(p?.prec === "day" ? p.day : today());
  const [month, setMonth] = useState(p ? +p.day.slice(5, 7) : +today().slice(5, 7));
  const [year, setYear] = useState(p ? p.day.slice(0, 4) : today().slice(0, 4));
  const tell = (n: { prec?: Prec; day?: string; month?: number; year?: string }) => {
    const x = { prec, day, month, year, ...n };
    onChange(x.prec === "day" ? x.day : x.prec === "month" ? `${x.month}/${x.year}` : x.year);
  };
  return (
    <div className="hl-when">
      <label>
        When
        <select
          value={prec}
          onChange={(e) => {
            setPrec(e.target.value as Prec);
            tell({ prec: e.target.value as Prec });
          }}
        >
          <option value="day">On a day</option>
          <option value="month">I know the month</option>
          <option value="year">I know the year</option>
        </select>
      </label>
      {prec === "day" ? (
        <label>
          Day
          <input
            type="date"
            max={today()}
            value={day}
            onChange={(e) => {
              setDay(e.target.value);
              tell({ day: e.target.value });
            }}
          />
        </label>
      ) : (
        <>
          {prec === "month" && (
            <label>
              Month
              <select
                value={month}
                onChange={(e) => {
                  setMonth(+e.target.value);
                  tell({ month: +e.target.value });
                }}
              >
                {MONTHS.map((m, i) => (
                  <option key={m} value={i + 1}>
                    {m}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Year
            <input
              value={year}
              inputMode="numeric"
              maxLength={4}
              onChange={(e) => {
                setYear(e.target.value.replace(/\D/g, ""));
                tell({ year: e.target.value.replace(/\D/g, "") });
              }}
            />
          </label>
        </>
      )}
    </div>
  );
}

/** One camera: the newest picture, and a slider back over the last three hours. */
export function Cam({ c }: { c: CamView }) {
  const [at, setAt] = useState(c.frames.length - 1);
  const f = c.frames[Math.min(at, c.frames.length - 1)];
  const [broken, setBroken] = useState(false);
  if (!f || broken) return null;
  const time = new Date(f.time).toLocaleTimeString("en-GB", { timeZone: "Europe/Ljubljana", hour: "2-digit", minute: "2-digit" });
  const LOOKS: Record<string, string> = { N: "north", NE: "north-east", E: "east", SE: "south-east", S: "south", SW: "south-west", W: "west", NW: "north-west" };
  return (
    <figure className="hl-cam">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={f.url} alt={`${c.name}, looking ${LOOKS[c.dir]}, at ${time}`} loading="lazy" onError={() => setBroken(true)} />
      <figcaption>
        <span>
          <b>{c.name}</b>{" "}
          <small className="muted">{[c.ele != null ? metres(c.ele) : "", `looking ${LOOKS[c.dir]}`, c.km != null ? `${c.km} km away` : ""].filter(Boolean).join(" · ")}</small>
        </span>
        <b className="hl-time">{time}</b>
      </figcaption>
      {c.frames.length > 1 && (
        <input
          type="range"
          min={0}
          max={c.frames.length - 1}
          value={at}
          onChange={(e) => setAt(+e.target.value)}
          aria-label={`${c.name}: earlier pictures`}
          aria-valuetext={time}
          // The other pictures load once the slider is touched, not with the page.
          onPointerDown={() => c.frames.forEach((x) => (new Image().src = x.url))}
        />
      )}
    </figure>
  );
}

export function SnowList({ list }: { list: Snow[] }) {
  return (
    <ul className="list hl-snow">
      {list.map((s) => (
        <li key={s.name}>
          <span className="st-t">
            <b>{s.name}</b>
            <small className="muted">
              {metres(s.ele)}
              {s.km != null ? ` · ${s.km} km away` : ""}
            </small>
          </span>
          <span className="hl-cm">
            <b>{s.cm ? `${s.cm} cm` : "no snow"}</b>
            {s.fresh ? <small className="muted"> +{s.fresh} new</small> : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** The bulletin itself is on ARSO's page: their data feed for it is years old, so nothing of it is shown here. */
export function Avalanche({ url }: { url: string }) {
  return (
    <p className="small hl-ava">
      Before a winter trip, read ARSO&apos;s{" "}
      <a href={url} target="_blank" rel="noreferrer">
        avalanche bulletin
      </a>
      . This page doesn&apos;t rate avalanche danger or the state of the path.
    </p>
  );
}

export const readFile = (f: File) => f.text();
