"use client";

import { useState } from "react";
import { DIFF_LABEL, DIFFS, metres, mins, parseGpx, parseMinutes, type Climb, type Kind, type Peak, type Route, type RouteRead, type StartAt, type Track } from "@/lib/hills";
import { KindPick, StartPick, wayOf } from "./HillStart";
import { PeakSearch, readFile, send, today, WhenPicker, type Act, type Pick } from "./hillsUi";

type R = { name: string; start_ele: string; km: string; up: string; time: string; difficulty: string; gear: string; link: string; note: string };
const EMPTY: R = { name: "", start_ele: "", km: "", up: "", time: "", difficulty: "", gear: "", link: "", note: "" };
const s = (n: number | null | undefined) => (n == null ? "" : String(n));

/**
 * A route up a summit. A link (hribi.net and its sister sites) or a pasted post fills the fields in; the user
 * checks them before saving. With `newPeak` the summit is read too, and lands on the wishlist.
 */
export function RouteForm({ peak, route, act, onDone, newPeak }: { peak?: Peak; route?: Route; act: Act; onDone: (peakId?: string) => void; newPeak?: boolean }) {
  const [f, setF] = useState<R>(
    route
      ? { name: route.name, start_ele: s(route.start_ele), km: s(route.km), up: s(route.up), time: mins(route.minutes), difficulty: route.difficulty ?? "", gear: route.gear ?? "", link: route.link ?? "", note: route.note ?? "" }
      : EMPTY,
  );
  const [start, setStart] = useState<StartAt | null>(wayOf(route).start);
  const [kind, setKind] = useState<Kind | null>(route?.kind ?? null);
  const [track, setTrack] = useState<Track | null | undefined>(undefined);
  const [pick, setPick] = useState<Pick | null>(null);
  const [src, setSrc] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");
  const set = (k: keyof R) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));

  async function read() {
    const t = src.trim();
    if (!t) return;
    setBusy("read");
    setErr("");
    setMsg("");
    try {
      const url = t.match(/^https?:\/\/\S+$/i)?.[0];
      const j = (await send("POST", "/api/hills/read", url ? { url } : { text: t })) as { read: RouteRead; error: string | null; peak: Pick | null };
      if (url) setF((x) => ({ ...x, link: url }));
      // Even when the page can't be read, its address may name the summit and the start.
      if (j.error) setErr(j.error);
      if (j.error && url) setSrc("");
      if (!j.error || j.read.start_name || j.read.peak) {
        const r = j.read;
        setF((x) => ({
          ...x,
          name: r.name ?? x.name,
          start_ele: s(r.start_ele) || x.start_ele,
          km: s(r.km) || x.km,
          up: s(r.up) || x.up,
          time: mins(r.minutes) || x.time,
          difficulty: r.difficulty ?? x.difficulty,
          gear: r.gear ?? x.gear,
        }));
        if (r.start_name || r.start_lat != null) setStart({ name: r.start_name ?? "", lat: r.start_lat, lon: r.start_lon });
        if (r.kind) setKind(r.kind);
        if (newPeak && r.peak) setPick(j.peak ?? { name: r.peak, ele: r.peak_ele, lat: null, lon: null });
        if (!j.error) {
          setSrc("");
          setMsg("Read. Check the fields, then save.");
        }
      }
    } catch (e) {
      setErr((e as Error).message);
    }
    setBusy("");
  }
  async function gpx(file: File | undefined) {
    if (!file) return;
    setErr("");
    const g = parseGpx(await readFile(file).catch(() => ""));
    if (!g) return setErr("That file has no track in it.");
    setTrack(g.track);
    setStart((x) => ({ name: x?.name ?? "", lat: g.start[0], lon: g.start[1] }));
    setF((x) => ({ ...x, km: String(g.km), up: s(g.up) || x.up, name: x.name || file.name.replace(/\.gpx$/i, "").slice(0, 120) }));
    setMsg(`Track read: ${g.km} km${g.up ? `, ${metres(g.up)} up` : ""}.`);
    if (newPeak && !pick && g.top) {
      const j = await send("GET", `/api/hills/search?at=${g.top.lat},${g.top.lon}`).catch(() => null);
      if (j?.peak) setPick(j.peak);
    }
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const minutes = f.time.trim() ? parseMinutes(f.time) : null;
    if (f.time.trim() && !minutes) return setErr("Time to the top: write it like 3 h 30 min.");
    if (newPeak && !pick) return setErr("Pick the summit first.");
    setBusy("save");
    let peakId = peak?.id;
    if (newPeak) {
      const r = await act("POST", { type: "peak", ...pick, wish: true });
      if (r.error) {
        setBusy("");
        return setErr(r.error);
      }
      peakId = r.j.id as string;
    }
    const { time: _t, ...rest } = f;
    void _t;
    const b = {
      ...rest,
      minutes,
      start_name: start?.name ?? "",
      start_lat: start?.lat ?? null,
      start_lon: start?.lon ?? null,
      kind,
      ...(track !== undefined ? { track } : {}),
      // A length typed over an estimate is the user's own.
      ...(route && f.km === s(route.km) ? {} : { km_est: false }),
    };
    const any = f.name || start?.name || f.km || f.up || f.time || f.link;
    const r = !any && newPeak ? { error: "" } : route ? await act("PATCH", { type: "route", id: route.id, ...b }) : await act("POST", { type: "route", peak_id: peakId, ...b });
    setBusy("");
    if (r.error) setErr(r.error);
    else onDone(peakId);
  }
  return (
    <form className="st-form hl-form" onSubmit={save}>
      {!route && (
        <div className="wide hl-read">
          <label>
            Link to the route, or its text copied from hribi.net or a post
            <textarea rows={3} value={src} onChange={(e) => setSrc(e.target.value)} placeholder="https://www.hribi.net/izlet/… or Izhodišče: Mače (586 m) …" />
          </label>
          <div className="row-btns">
            <button type="button" className="btn ghost" onClick={read} disabled={!!busy || !src.trim()}>
              {busy === "read" ? "Reading…" : "Read it"}
            </button>
            <label className="btn ghost hl-file">
              GPX file
              <input type="file" accept=".gpx,application/gpx+xml,application/xml,text/xml" onChange={(e) => gpx(e.target.files?.[0])} />
            </label>
          </div>
        </div>
      )}
      {msg && <p className="wide small" role="status">{msg}</p>}
      {err && f.link && !f.time && (
        <p className="err wide">
          {err}{" "}
          <a href={f.link} target="_blank" rel="noreferrer">
            Open the page ↗
          </a>
        </p>
      )}
      {newPeak && <PeakSearch value={pick} onPick={setPick} />}
      <label className="hl-span">
        Route name
        <input value={f.name} onChange={set("name")} maxLength={120} placeholder="Over Škarjev rob" />
      </label>
      <StartPick top={peak ?? pick} value={start} onChange={setStart} />
      <label>
        Start height (m)
        <input value={f.start_ele} onChange={set("start_ele")} inputMode="numeric" />
      </label>
      <label>
        Length there and back (km)
        <input value={f.km} onChange={set("km")} inputMode="decimal" />
      </label>
      <label>
        Climb (m)
        <input value={f.up} onChange={set("up")} inputMode="numeric" />
      </label>
      <label>
        Time to the top
        <input value={f.time} onChange={set("time")} placeholder="3 h 30 min" />
      </label>
      <label>
        Difficulty
        <select value={f.difficulty} onChange={set("difficulty")}>
          <option value="">Not set</option>
          {DIFFS.map((d) => (
            <option key={d} value={d}>
              {DIFF_LABEL[d]}
            </option>
          ))}
        </select>
      </label>
      <KindPick value={kind} onChange={setKind} />
      <label className="wide">
        Gear the source names
        <input value={f.gear} onChange={set("gear")} maxLength={300} />
      </label>
      <label className="wide">
        Link
        <input value={f.link} onChange={set("link")} inputMode="url" placeholder="https://" />
      </label>
      <label className="wide">
        Note
        <input value={f.note} onChange={set("note")} maxLength={1000} />
      </label>
      {err && !(f.link && !f.time) && <p className="err wide">{err}</p>}
      <div className="row-btns wide">
        <button className="btn" disabled={!!busy}>
          {busy === "save" ? "Saving…" : newPeak ? "Add to wishlist" : "Save route"}
        </button>
        <button type="button" className="btn ghost" onClick={() => onDone()}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** A climb: when, by which route, with whom. Without a `peak` it asks for one (or finds it from a GPX file). */
export function ClimbForm({ peak, climb, tripId, routeId, day, act, onDone }: {
  peak?: Peak;
  climb?: Climb;
  tripId?: string;
  routeId?: string | null;
  day?: string;
  act: Act;
  onDone: (saved: boolean) => void;
}) {
  const [pick, setPick] = useState<Pick | null>(null);
  const [when, setWhen] = useState(climb ? (climb.prec === "day" ? climb.day : climb.prec === "month" ? `${+climb.day.slice(5, 7)}/${climb.day.slice(0, 4)}` : climb.day.slice(0, 4)) : (day ?? today()));
  const [whenKey, setWhenKey] = useState(0);
  const [route, setRoute] = useState(climb?.route_id ?? routeId ?? (peak?.routes.length === 1 && !climb ? peak.routes[0].id : ""));
  const [more, setMore] = useState(!!climb && (climb.km != null || climb.up != null || climb.minutes != null));
  const [f, setF] = useState({ km: s(climb?.km), up: s(climb?.up), time: mins(climb?.minutes), with_who: climb?.with_who ?? "", note: climb?.note ?? "" });
  const [track, setTrack] = useState<{ track: Track; start: [number, number]; name: string } | null>(null);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));

  async function gpx(file: File | undefined) {
    if (!file) return;
    setErr("");
    const g = parseGpx(await readFile(file).catch(() => ""));
    if (!g) return setErr("That file has no track in it.");
    setF((x) => ({ ...x, km: String(g.km), up: s(g.up), time: mins(g.minutes) }));
    setMore(true);
    if (g.day) {
      setWhen(g.day);
      setWhenKey((k) => k + 1);
    }
    setTrack({ track: g.track, start: g.start, name: file.name.replace(/\.gpx$/i, "").slice(0, 100) || "Recorded track" });
    let found = "";
    if (!peak && g.top) {
      const j = await send("GET", `/api/hills/search?at=${g.top.lat},${g.top.lon}`).catch(() => null);
      if (j?.peak) {
        setPick(j.peak);
        found = `${j.peak.name}, `;
      }
    }
    setMsg(`Track read: ${found}${g.km} km${g.up ? `, ${metres(g.up)} up` : ""}. The line is saved as a route.`);
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const minutes = f.time.trim() ? parseMinutes(f.time) : null;
    if (f.time.trim() && !minutes) return setErr("Time: write it like 5 h 30 min.");
    if (!peak && !pick) return setErr("Pick the summit first.");
    setBusy(true);
    setErr("");
    const fail = (m: string) => {
      setBusy(false);
      setErr(m);
    };
    let id = peak?.id;
    if (!id) {
      const r = await act("POST", { type: "peak", ...pick });
      if (r.error) return fail(r.error);
      id = r.j.id as string;
    }
    let route_id: string | null = route || null;
    if (track && !climb) {
      const r = await act("POST", { type: "route", peak_id: id, name: track.name, km: f.km, up: f.up, start_lat: track.start[0], start_lon: track.start[1], track: track.track });
      if (r.error) return fail(r.error);
      route_id = r.j.id as string;
    }
    const b = { when, route_id, km: f.km, up: f.up, minutes, with_who: f.with_who, note: f.note };
    const r = climb ? await act("PATCH", { type: "climb", id: climb.id, ...b }) : await act("POST", { type: "climb", peak_id: id, trip_id: tripId, ...b });
    if (r.error) return fail(r.error);
    onDone(true);
  }
  return (
    <form className="st-form hl-form" onSubmit={save}>
      {!peak && <PeakSearch value={pick} onPick={setPick} />}
      <WhenPicker key={whenKey} value={when} onChange={setWhen} />
      {peak && peak.routes.length > 0 && !track && (
        <label>
          Route
          <select value={route} onChange={(e) => setRoute(e.target.value)}>
            <option value="">Not set</option>
            {peak.routes.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        With
        <input value={f.with_who} onChange={set("with_who")} maxLength={120} />
      </label>
      <label className="wide">
        Note
        <input value={f.note} onChange={set("note")} maxLength={1000} placeholder="How it was" />
      </label>
      {more && (
        <>
          <label>
            Length (km)
            <input value={f.km} onChange={set("km")} inputMode="decimal" />
          </label>
          <label>
            Climb (m)
            <input value={f.up} onChange={set("up")} inputMode="numeric" />
          </label>
          <label>
            Time for the whole trip
            <input value={f.time} onChange={set("time")} placeholder="5 h 30 min" />
          </label>
        </>
      )}
      {msg && <p className="wide small" role="status">{msg}</p>}
      {err && <p className="err wide">{err}</p>}
      <div className="row-btns wide">
        <button className="btn" disabled={busy}>
          {busy ? "Saving…" : climb ? "Save" : "Save climb"}
        </button>
        {!climb && (
          <label className="btn ghost hl-file">
            From a GPX file
            <input type="file" accept=".gpx,application/gpx+xml,application/xml,text/xml" onChange={(e) => gpx(e.target.files?.[0])} />
          </label>
        )}
        {!more && (
          <button type="button" className="btn ghost" onClick={() => setMore(true)}>
            Length and time
          </button>
        )}
        <button type="button" className="btn ghost" onClick={() => onDone(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}
