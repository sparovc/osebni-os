"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { bestDay, climbCount, climbDate, fold, hillStats, km1, mapsDrive, metres, tripStart, type Peak } from "@/lib/hills";
import { BestDay, routeFacts } from "./HillPeak";
import HillPeak from "./HillPeak";
import HillNow from "./HillNow";
import HillsMap from "./HillsMap";
import HillTrips from "./HillTrips";
import { ClimbForm, RouteForm } from "./HillForms";
import { dayName, PeakSearch, send, today, type Act, type Day, type HillsData, type Pick } from "./hillsUi";

const SORTS = { last: "Latest", high: "Highest", most: "Most climbed", name: "A–Z" } as const;
type Sort = keyof typeof SORTS;

/** One summit in a list; it opens in place. */
function Row({ p, open, onToggle, act, onTrips, days, wish }: { p: Peak; open: boolean; onToggle: () => void; act: Act; onTrips: () => void; days?: Day[]; wish?: boolean }) {
  const n = climbCount(p);
  const r = p.routes[0] ?? null;
  return (
    <li className={`hl-row${open ? " open" : ""}`} id={`hl-${p.id}`}>
      <button className="hl-sum" onClick={onToggle} aria-expanded={open}>
        <span className="hl-ele">{p.ele != null ? p.ele.toLocaleString("en-GB") : "?"}</span>
        <span className="st-t">
          <b>{p.name}</b>
          {wish ? (
            <small className="muted">{r ? routeFacts(r) || r.name : "No route yet"}</small>
          ) : (
            <small className="muted">
              {p.climbs[0] ? `Last ${climbDate(p.climbs[0])}` : "No date"}
              {p.wish ? " · on the wishlist" : ""}
            </small>
          )}
          {days && !open && (
            <>
              <span className="hl-strip" aria-hidden="true">
                {days.map((d) => (
                  <i key={d.date} className={`hl-dot w-${d.v.level}`} title={`${dayName(d.date)}: ${d.v.level}`} />
                ))}
              </span>
              <small>
                <BestDay days={days} route={r} />
              </small>
            </>
          )}
        </span>
        {n > 0 && (
          <span className="hl-n" aria-label={`climbed ${n} times`}>
            {n}×
          </span>
        )}
      </button>
      {open && <HillPeak p={p} act={act} onTrips={onTrips} />}
    </li>
  );
}

function PasteList({ act, onDone }: { act: Act; onDone: (msg: string) => void }) {
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="hl-form hl-read"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const r = await act("POST", { type: "list", text });
        setBusy(false);
        if (r.error) return setErr(r.error);
        const badLines = (r.j.badLines ?? []) as string[], unknown = (r.j.unknown ?? []) as string[];
        onDone(
          [
            `${r.j.added} added.`,
            badLines.length ? `Not understood: ${badLines.join(" / ")}.` : "",
            unknown.length ? `Not on the summit list, add their height: ${unknown.join(", ")}.` : "",
          ]
            .filter(Boolean)
            .join(" "),
        );
      }}
    >
      <label>
        One summit per line, with dates or how often if you know them
        <textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder={"Storžič; 12. 7. 2024, 2022\nKriška gora 5x\nTriglav; 2019"} />
      </label>
      {err && <p className="err">{err}</p>}
      <div className="row-btns">
        <button className="btn" disabled={busy || !text.trim()}>
          {busy ? "Adding…" : "Add them"}
        </button>
      </div>
    </form>
  );
}

function Climbed({ data, act, open, setOpen, onTrips }: { data: HillsData; act: Act; open: string | null; setOpen: (id: string | null) => void; onTrips: () => void }) {
  const [add, setAdd] = useState<"" | "climb" | "list">("");
  const [msg, setMsg] = useState("");
  const [sort, setSort] = useState<Sort>("last");
  const [q, setQ] = useState("");
  const done = data.peaks.filter((p) => climbCount(p) > 0);
  const st = useMemo(() => hillStats(data.peaks, +today().slice(0, 4)), [data.peaks]);
  const list = done
    .filter((p) => fold(p.name).includes(fold(q)))
    .sort((a, b) =>
      sort === "high" ? (b.ele ?? 0) - (a.ele ?? 0)
      : sort === "most" ? climbCount(b) - climbCount(a) || (b.ele ?? 0) - (a.ele ?? 0)
      : sort === "name" ? a.name.localeCompare(b.name, "sl")
      : (b.climbs[0]?.day ?? "").localeCompare(a.climbs[0]?.day ?? "") || (b.ele ?? 0) - (a.ele ?? 0),
    );
  return (
    <div className="single">
      <section className="card">
        <div className="st-head">
          <h2>Climbed summits</h2>
          <span className="row-btns">
            <button className="btn" onClick={() => setAdd(add === "climb" ? "" : "climb")} aria-expanded={add === "climb"}>
              {add === "climb" ? "Close" : "+ Climb"}
            </button>
            <button className="btn ghost" onClick={() => setAdd(add === "list" ? "" : "list")} aria-expanded={add === "list"}>
              {add === "list" ? "Close" : "Paste a list"}
            </button>
          </span>
        </div>
        {done.length > 0 && (
          <dl className="wr-sums">
            <div>
              <dt>Summits</dt>
              <dd>{st.summits}</dd>
            </div>
            <div>
              <dt>Climbs</dt>
              <dd>
                {st.climbs} {st.thisYear > 0 && <small>{st.thisYear} this year</small>}
              </dd>
            </div>
            {st.highest && (
              <div>
                <dt>Highest</dt>
                <dd>
                  {metres(st.highest.ele)} <small>{st.highest.name}</small>
                </dd>
              </div>
            )}
            {st.most && (
              <div>
                <dt>Most climbed</dt>
                <dd>
                  {st.most.n}× <small>{st.most.name}</small>
                </dd>
              </div>
            )}
            {st.up > 0 && (
              <div>
                <dt>Metres climbed</dt>
                <dd>
                  {metres(st.up)} {st.km > 0 && <small>{km1(st.km)}</small>}
                </dd>
              </div>
            )}
          </dl>
        )}
        {add === "climb" && (
          <ClimbForm
            act={act}
            onDone={(saved) => {
              setAdd("");
              if (saved) setMsg("Climb saved.");
            }}
          />
        )}
        {add === "list" && (
          <PasteList
            act={act}
            onDone={(m) => {
              setAdd("");
              setMsg(m);
            }}
          />
        )}
        {msg && (
          <p className="small" role="status">
            {msg}
          </p>
        )}
        {done.length === 0 && !add && <p className="muted">Log a climb, or paste a list of everything you&apos;ve climbed so far. For old ones the year is enough.</p>}
        {done.length > 3 && (
          <div className="chips">
            {(Object.keys(SORTS) as Sort[]).map((s) => (
              <button key={s} className={`chip${sort === s ? " on" : ""}`} aria-pressed={sort === s} onClick={() => setSort(s)}>
                {SORTS[s]}
              </button>
            ))}
            {done.length > 12 && <input className="rc-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a summit" aria-label="Find a summit" />}
          </div>
        )}
        {list.length > 0 && (
          <ul className="list hl-list">
            {list.map((p) => (
              <Row key={p.id} p={p} open={open === p.id} onToggle={() => setOpen(open === p.id ? null : p.id)} act={act} onTrips={onTrips} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Wishlist({ data, act, open, setOpen, onTrips }: { data: HillsData; act: Act; open: string | null; setOpen: (id: string | null) => void; onTrips: () => void }) {
  const [add, setAdd] = useState<"" | "peak" | "route">("");
  const [err, setErr] = useState("");
  const [wx, setWx] = useState<Record<string, Day[]> | null>(null);
  const wishes = data.peaks.filter((p) => p.wish);
  const ids = wishes.filter((p) => p.lat != null).map((p) => p.id).sort().join();
  useEffect(() => {
    if (!ids) return;
    let dead = false;
    send("GET", "/api/hills/weather?wishes=1")
      .then((j) => !dead && setWx(j.weather))
      .catch(() => {});
    return () => {
      dead = true;
    };
  }, [ids]);
  // The ones with the best weather soonest come first.
  const key = (p: Peak) => {
    const b = wx?.[p.id] ? bestDay(wx[p.id]) : null;
    return b ? (b.v.level === "good" ? "0" : "1") + b.date : "2";
  };
  const list = [...wishes].sort((a, b) => key(a).localeCompare(key(b)) || (b.ele ?? 0) - (a.ele ?? 0));
  return (
    <div className="single">
      <section className="card">
        <div className="st-head">
          <h2>Summits to climb</h2>
          <span className="row-btns">
            <button className="btn" onClick={() => setAdd(add === "peak" ? "" : "peak")} aria-expanded={add === "peak"}>
              {add === "peak" ? "Close" : "+ Summit"}
            </button>
            <button className="btn ghost" onClick={() => setAdd(add === "route" ? "" : "route")} aria-expanded={add === "route"}>
              {add === "route" ? "Close" : "From a link or post"}
            </button>
          </span>
        </div>
        {add === "peak" && (
          <div className="st-form hl-form">
            <PeakSearch
              value={null}
              onPick={async (p: Pick | null) => {
                if (!p) return;
                const r = await act("POST", { type: "peak", ...p, wish: true });
                setErr(r.error);
                if (!r.error) {
                  setAdd("");
                  setOpen(r.j.id as string);
                }
              }}
            />
          </div>
        )}
        {err && <p className="err">{err}</p>}
        {add === "route" && (
          <RouteForm
            newPeak
            act={act}
            onDone={(id) => {
              setAdd("");
              if (id) setOpen(id);
            }}
          />
        )}
        {!wishes.length && !add && <p className="muted">Add a summit you want to climb. You&apos;ll see which day has the best weather at the top and when to start.</p>}
        {list.length > 0 && (
          <>
            <ul className="list hl-list">
              {list.map((p) => (
                <Row key={p.id} p={p} wish days={wx?.[p.id]} open={open === p.id} onToggle={() => setOpen(open === p.id ? null : p.id)} act={act} onTrips={onTrips} />
              ))}
            </ul>
            {wx && (
              <p className="small muted hl-key">
                Dots are the days ahead: <i className="hl-dot w-good" /> good <i className="hl-dot w-ok" /> fair <i className="hl-dot w-poor" /> poor weather at the top. Snow and the path aren&apos;t rated.
              </p>
            )}
          </>
        )}
      </section>
    </div>
  );
}

/** The Hills tab: the log of climbs, the wishlist with the day to go, trips and gear, conditions, and a map. */
export default function Hills({ part, onPart }: { part: string; onPart: (p: string) => void }) {
  const [data, setData] = useState<HillsData | null>(null);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    send("GET", "/api/hills").then(setData).catch((e) => setErr(e.message));
  }, []);
  const act: Act = useCallback(async (method, body, query = "") => {
    try {
      const j = await send(method, `/api/hills${query}`, body);
      setData({ peaks: j.peaks, trips: j.trips, gear: j.gear, ai: j.ai });
      return { error: "", j };
    } catch (e) {
      return { error: (e as Error).message, j: {} };
    }
  }, []);
  if (part === "now") return <HillNow />;
  if (!data)
    return (
      <div className="single">
        <section className="card">
          <h2>Hills</h2>
          <p className={err ? "err" : "muted"}>{err || "Loading…"}</p>
        </section>
      </div>
    );
  const trips = () => onPart("trips");
  if (part === "trips") return <HillTrips data={data} act={act} onWishlist={() => onPart("wishlist")} />;
  if (part === "map")
    return (
      <HillsMap
        peaks={data.peaks}
        onOpen={(p) => {
          setOpen(p.id);
          onPart(climbCount(p) > 0 && !p.wish ? "climbed" : "wishlist");
          setTimeout(() => document.getElementById(`hl-${p.id}`)?.scrollIntoView({ block: "start", behavior: "smooth" }), 80);
        }}
      />
    );
  return part === "wishlist" ? (
    <Wishlist data={data} act={act} open={open} setOpen={setOpen} onTrips={trips} />
  ) : (
    <Climbed data={data} act={act} open={open} setOpen={setOpen} onTrips={trips} />
  );
}

/** On Today: the next planned trip, or a wishlist summit with good weather in the days ahead. Otherwise nothing. */
export function HillsCard({ onMore }: { onMore: (part: string) => void }) {
  const [d, setD] = useState<HillsData | null>(null);
  const [wx, setWx] = useState<Record<string, Day[]>>({});
  useEffect(() => {
    let dead = false;
    send("GET", "/api/hills")
      .then((j: HillsData) => {
        if (dead) return;
        setD(j);
        if (!j.trips.length && j.peaks.some((p) => p.wish && p.lat != null))
          send("GET", "/api/hills/weather?wishes=1&n=5")
            .then((w) => !dead && setWx(w.weather))
            .catch(() => {});
      })
      .catch(() => {});
    return () => {
      dead = true;
    };
  }, []);
  if (!d) return null;
  const trip = d.trips[0];
  const tp = trip && d.peaks.find((p) => p.id === trip.peak_id);
  if (trip && tp) {
    const past = trip.day < today();
    const left = trip.pack.filter((i) => !i.done).length;
    const start = tripStart(trip, tp.routes.find((r) => r.id === trip.route_id) ?? null);
    return (
      <section className="card hl-card">
        <h2>Hills</h2>
        <p>
          <b>{tp.name}</b>, {dayName(trip.day)}
          {trip.start_time ? ` at ${trip.start_time}` : ""}
        </p>
        <p className="small muted">{past ? "How did it go? Log the climb." : left ? `${left} of ${trip.pack.length} things still to pack` : "All packed"}</p>
        <button className="link" onClick={() => onMore("trips")}>
          {past ? "Log it →" : "Packing list →"}
        </button>
        {start && !past && (
          <>
            {" "}
            <a className="hl-drive" href={mapsDrive(start)} target="_blank" rel="noreferrer">
              Drive to the start ↗
            </a>
          </>
        )}
      </section>
    );
  }
  const good = Object.entries(wx)
    .flatMap(([id, days]) => {
      const p = d.peaks.find((x) => x.id === id);
      const b = bestDay(days);
      return p && b?.v.level === "good" ? [{ p, b }] : [];
    })
    .sort((a, b) => a.b.date.localeCompare(b.b.date) || (b.p.ele ?? 0) - (a.p.ele ?? 0));
  if (!good.length) return null;
  return (
    <section className="card hl-card">
      <h2>Good weather up high</h2>
      <ul className="list">
        {good.slice(0, 3).map(({ p, b }) => (
          <li key={p.id}>
            <span className="st-t">
              <b>{p.name}</b>
              <small className="muted">
                {dayName(b.date)}: {b.tMin}° to {b.tMax}° at the top, wind {b.wind} km/h
              </small>
            </span>
          </li>
        ))}
      </ul>
      <p className="small muted">Weather only. Check the snow and the path.</p>
      <button className="link" onClick={() => onMore("wishlist")}>
        Wishlist →
      </button>
    </section>
  );
}
