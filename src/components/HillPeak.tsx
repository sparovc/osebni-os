"use client";

import { useEffect, useState } from "react";
import { bestDay, climbCount, climbDate, climbNumbers, DIFF_LABEL, KIND_LABEL, km1, mapsDrive, metres, mins, startBy, tripMinutes, type Climb, type Closure, type Peak, type Route } from "@/lib/hills";
import type { Warning } from "@/lib/arso";
import { WarningList, WxIcon } from "./Outside";
import { ClimbForm, RouteForm } from "./HillForms";
import { WayFields, wayOf } from "./HillStart";
import HribiWeather from "./HribiWeather";
import { nearZvsp, RoadCams, ZvspLink } from "./RoadCams";
import { Avalanche, Cam, dayName, dayShort, Look, send, SnowList, today, type Act, type CamView, type Day, type Snow } from "./hillsUi";

type Wx = { area: string | null; days: Day[]; ask: string | null; snow: Snow[]; warnings: Warning[]; closed: Closure[] | null; cams: CamView[]; avalanche: string };

/** "12.4 km · 1,546 m up · 3 h 50 min to the top". */
export const routeFacts = (r: Route) =>
  [r.km != null ? `${r.km_est ? "≈" : ""}${km1(r.km)}` : "", r.up != null ? `${metres(r.up)} up` : "", r.minutes != null ? `${mins(r.minutes)} to the top` : ""].filter(Boolean).join(" · ");

/** The day to go: the best weather ahead and the latest start that's back before dark. */
export function BestDay({ days, route }: { days: Day[]; route: Route | null }) {
  const b = bestDay(days);
  if (!b) return days.length ? <span className="hl-best muted">No good day in the next {days.length}</span> : null;
  const total = route ? tripMinutes(route) : null;
  const by = startBy(b.sunset, total);
  return (
    <span className="hl-best">
      Best day: <b>{dayName(b.date)}</b>
      {by ? `, start by ${by}` : total && b.sunset ? ", but too long to be back before dark" : ""}
    </span>
  );
}

function WeatherDays({ days }: { days: Day[] }) {
  const best = bestDay(days)?.date;
  return (
    <ul className="hl-days">
      {days.map((d) => (
        <li key={d.date} className={d.date === best ? "best" : ""}>
          <b className="d">{dayShort(d.date)}</b>
          <WxIcon icon={d.icon} text={d.text} size={30} />
          <span className="t">
            <b>
              {d.tMin}° / {d.tMax}°
            </b>
            {!d.v.why.some((x) => x.startsWith("feels")) && <small className="muted">feels {d.feels}°</small>}
          </span>
          <Look v={d.v} />
          <small className="more muted">
            {[
              d.v.why.some((x) => x.startsWith("wind")) ? "" : `wind ${d.wind} km/h`,
              d.rain ? `${d.rain} mm` : "",
              d.snow ? `${d.snow} cm of new snow` : "",
              d.freezing != null ? `0° at ${metres(d.freezing)}` : "",
              d.sunset ? `sunset ${d.sunset}` : "",
              d.src,
            ]
              .filter(Boolean)
              .join(" · ")}
          </small>
        </li>
      ))}
    </ul>
  );
}

function RouteRow({ r, peak, act }: { r: Route; peak: Peak; act: Act }) {
  const [edit, setEdit] = useState(false);
  const total = tripMinutes(r);
  if (edit) return <li className="hl-route"><RouteForm peak={peak} route={r} act={act} onDone={() => setEdit(false)} /></li>;
  const { start } = wayOf(r);
  return (
    <li className="hl-route">
      <span className="st-t">
        <b>{r.name}</b>
        {r.start_name && r.name !== `From ${r.start_name}` && (
          <small className="muted">
            From {r.start_name}
            {r.start_ele != null ? ` (${metres(r.start_ele)})` : ""}
          </small>
        )}
        <small>
          {r.difficulty && <span className={`hl-diff ${r.difficulty}`}>{DIFF_LABEL[r.difficulty]}</span>} {[r.kind ? KIND_LABEL[r.kind] : "", routeFacts(r)].filter(Boolean).join(" · ")}
        </small>
        {total != null && <small className="muted">About {mins(Math.round(total / 15) * 15)} there and back, without breaks</small>}
        {r.gear && <small className="muted">{r.gear}</small>}
        {r.note && <small>{r.note}</small>}
      </span>
      <span className="row-btns hl-acts">
        {r.link && (
          <a className="chip" href={r.link} target="_blank" rel="noreferrer">
            Description ↗
          </a>
        )}
        {start && (
          <a className="chip" href={mapsDrive(start)} target="_blank" rel="noreferrer">
            Drive there ↗
          </a>
        )}
        <button className="chip" onClick={() => setEdit(true)}>
          Edit
        </button>
        <button className="chip" onClick={() => confirm(`Delete the route “${r.name}”?`) && act("DELETE", undefined, `?type=route&id=${r.id}`)} aria-label={`Delete route ${r.name}`}>
          ✕
        </button>
      </span>
    </li>
  );
}

function ClimbRow({ c, p, act }: { c: Climb; p: Peak; act: Act }) {
  const [edit, setEdit] = useState(false);
  const n = climbNumbers(c, p.routes);
  const r = p.routes.find((x) => x.id === c.route_id);
  if (edit)
    return (
      <li className="hl-route">
        <ClimbForm peak={p} climb={c} act={act} onDone={() => setEdit(false)} />
      </li>
    );
  return (
    <li>
      <span className="st-t">
        <b>{climbDate(c)}</b>
        <small className="muted">
          {[r?.name, c.with_who ? `with ${c.with_who}` : "", n.km != null ? km1(n.km) : "", n.up != null ? `${metres(n.up)} up` : "", n.minutes != null ? mins(n.minutes) : ""].filter(Boolean).join(" · ")}
        </small>
        {c.note && <small>{c.note}</small>}
      </span>
      <span className="row-btns hl-acts end">
        <button className="chip" onClick={() => setEdit(true)}>
          Edit
        </button>
        <button className="chip" onClick={() => confirm(`Delete the climb of ${climbDate(c)}?`) && act("DELETE", undefined, `?type=climb&id=${c.id}`)} aria-label={`Delete the climb of ${climbDate(c)}`}>
          ✕
        </button>
      </span>
    </li>
  );
}

/** Picks a day for the trip: the forecast days with their weather, or any later date. */
function PlanForm({ peak, days, act, onDone }: { peak: Peak; days: Day[]; act: Act; onDone: (saved: boolean) => void }) {
  const [way, setWay] = useState(() => wayOf(peak.routes[0]));
  // The forecast may come after the form is open: until a day is picked, it's the best one known.
  const [picked, setDay] = useState<string | null>(null);
  const day = picked ?? bestDay(days)?.date ?? today();
  const r = peak.routes.find((x) => x.id === way.route) ?? null;
  const d = days.find((x) => x.date === day);
  const by = startBy(d?.sunset ?? null, r ? tripMinutes(r) : null);
  // Eight o'clock is a fair start for most trips; longer ones leave as early as they must.
  const usual = by && by < "08:00" ? by : "08:00";
  const [start, setStart] = useState<string | null>(null);
  const [cal, setCal] = useState(true);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="st-form hl-form"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const x = await act("POST", { type: "trip", peak_id: peak.id, route_id: way.route || null, start_name: way.start?.name ?? "", start_lat: way.start?.lat, start_lon: way.start?.lon, kind: way.kind, day, start_time: start ?? usual, calendar: cal });
        setBusy(false);
        if (x.error) setErr(x.error);
        else onDone(true);
      }}
    >
      {days.length > 0 && (
        <div className="wide hl-pickday" role="group" aria-label="Day">
          {days.map((x) => (
            <button type="button" key={x.date} className={`chip${x.date === day ? " on" : ""}`} aria-pressed={x.date === day} onClick={() => setDay(x.date)}>
              <i className={`hl-dot w-${x.v.level}`} aria-hidden="true" /> {dayShort(x.date)}
            </button>
          ))}
        </div>
      )}
      <label>
        Day
        <input type="date" min={today()} value={day} onChange={(e) => setDay(e.target.value)} required />
      </label>
      <label>
        Start at
        <input type="time" value={start ?? usual} onChange={(e) => setStart(e.target.value)} />
      </label>
      <WayFields peak={peak} value={way} onChange={setWay} />
      {d && (
        <p className="wide small">
          <Look v={d.v} /> {by && <>Start by {by} to be back an hour before sunset ({d.sunset}).</>}
        </p>
      )}
      <label className="wide st-check">
        <input type="checkbox" checked={cal} onChange={(e) => setCal(e.target.checked)} /> Put it in the calendar
      </label>
      {err && <p className="err wide">{err}</p>}
      <div className="row-btns wide">
        <button className="btn" disabled={busy}>
          {busy ? "Making the list…" : "Plan it"}
        </button>
        <button type="button" className="btn ghost" onClick={() => onDone(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function PeakEdit({ p, act, onDone }: { p: Peak; act: Act; onDone: () => void }) {
  const [f, setF] = useState({ name: p.name, ele: p.ele == null ? "" : String(p.ele), at: p.lat != null ? `${p.lat}, ${p.lon}` : "", before: String(p.before), hribi: p.hribi ? String(p.hribi) : "", note: p.note ?? "" });
  const [err, setErr] = useState("");
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <form
      className="st-form hl-form"
      onSubmit={async (e) => {
        e.preventDefault();
        const at = f.at.trim() ? f.at.split(/[\s,;]+/).map(Number) : [null, null];
        if (at.length !== 2 || at.some((x) => x != null && !Number.isFinite(x))) return setErr("Position: two numbers, like 46.350, 14.405.");
        const r = await act("PATCH", { type: "peak", id: p.id, name: f.name, ele: f.ele, lat: at[0], lon: at[1], before: f.before || 0, note: f.note, ...(f.hribi !== (p.hribi ? String(p.hribi) : "") ? { hribi: f.hribi } : {}) });
        if (r.error) setErr(r.error);
        else onDone();
      }}
    >
      <label>
        Name
        <input value={f.name} onChange={set("name")} maxLength={80} required />
      </label>
      <label>
        Height (m)
        <input value={f.ele} onChange={set("ele")} inputMode="numeric" />
      </label>
      <label>
        Position
        <input value={f.at} onChange={set("at")} placeholder="46.350, 14.405" />
      </label>
      <label>
        Climbs without a date
        <input value={f.before} onChange={set("before")} inputMode="numeric" />
      </label>
      <label className="wide">
        hribi.net: the link to this summit&apos;s page, or its number
        <input value={f.hribi} onChange={set("hribi")} maxLength={1000} placeholder="https://www.hribi.net/gora/stol/11/53" />
      </label>
      <label className="wide">
        Note
        <input value={f.note} onChange={set("note")} maxLength={1000} />
      </label>
      {err && <p className="err wide">{err}</p>}
      <div className="row-btns wide">
        <button className="btn">Save</button>
        <button type="button" className="btn ghost" onClick={onDone}>
          Cancel
        </button>
        <button type="button" className="btn ghost danger" onClick={() => confirm(`Delete ${p.name} with its routes and climbs?`) && act("DELETE", undefined, `?type=peak&id=${p.id}`)}>
          Delete summit
        </button>
      </div>
    </form>
  );
}

/** One summit opened: the week at the top, cameras, snow, routes, the log, and planning a day. */
export default function HillPeak({ p, act, onTrips }: { p: Peak; act: Act; onTrips: () => void }) {
  const [wx, setWx] = useState<Wx | null>(null);
  const [wxErr, setWxErr] = useState("");
  const [form, setForm] = useState<"" | "climb" | "route" | "plan" | "edit">("");
  useEffect(() => {
    if (p.lat == null) return;
    let dead = false;
    send("GET", `/api/hills/weather?id=${p.id}`)
      .then(async (j: Wx) => {
        if (dead) return;
        setWx(j);
        if (!j.ask) return;
        // Open-Meteo counts requests per address and the server shares its own with others; this device has its own.
        const om = await fetch(j.ask).then((r) => (r.ok ? r.json() : null)).catch(() => null);
        const more = om && (await send("POST", "/api/hills/weather", { id: p.id, om }).catch(() => null));
        if (more && !dead) setWx({ ...j, ...more });
      })
      .catch((e) => !dead && setWxErr(e.message));
    return () => {
      dead = true;
    };
  }, [p.id, p.lat]);
  const done = (saved?: boolean) => {
    if (form === "plan" && saved) onTrips();
    setForm("");
  };
  return (
    <div className="hl-body">
      <div className="row-btns">
        <button className="btn" onClick={() => setForm(form === "plan" ? "" : "plan")} aria-expanded={form === "plan"}>
          Plan a day
        </button>
        <button className="btn ghost" onClick={() => setForm(form === "climb" ? "" : "climb")} aria-expanded={form === "climb"}>
          + Climb
        </button>
        <button className="btn ghost" onClick={() => setForm(form === "route" ? "" : "route")} aria-expanded={form === "route"}>
          + Route
        </button>
        {climbCount(p) > 0 && (
          <button className="btn ghost" aria-pressed={p.wish} onClick={() => act("PATCH", { type: "peak", id: p.id, wish: !p.wish })}>
            {p.wish ? "Off the wishlist" : "Climb it again"}
          </button>
        )}
        <button className="btn ghost" onClick={() => setForm(form === "edit" ? "" : "edit")} aria-expanded={form === "edit"}>
          Edit
        </button>
      </div>
      {form === "plan" && <PlanForm peak={p} days={wx?.days ?? []} act={act} onDone={done} />}
      {form === "climb" && <ClimbForm peak={p} act={act} onDone={done} />}
      {form === "route" && <RouteForm peak={p} act={act} onDone={() => done()} />}
      {form === "edit" && <PeakEdit p={p} act={act} onDone={() => done()} />}
      {p.note && <p className="hl-note">{p.note}</p>}

      <div className="hl-cols">
        <div>
          {p.lat == null ? (
            <p className="muted small">No position yet, so no weather, snow or cameras. Edit the summit and add it.</p>
          ) : (
            <>
              <h3>Weather at the top</h3>
              {wxErr && <p className="err">{wxErr}</p>}
              {!wx && !wxErr && <p className="muted">Loading…</p>}
              {wx && (
                <>
                  <WarningList warnings={wx.warnings.slice(0, 3)} />
                  {wx.days.length ? (
                    <>
                      <p className="hl-bestline">
                        <BestDay days={wx.days} route={p.routes[0] ?? null} />
                      </p>
                      <WeatherDays days={wx.days} />
                    </>
                  ) : (
                    <p className="muted">The mountain forecast isn&apos;t available right now.</p>
                  )}
                  <p className="small muted">
                    For {p.ele != null ? metres(p.ele) : "about 1,000 m"}, between 7:00 and 17:00. {wx.area
                      ? `Vir: ARSO (${wx.area})${wx.days.some((d) => d.src !== "ARSO") ? ", later days Open-Meteo" : ""}.`
                      : "Source: Open-Meteo."} Good, fair and poor are about
                    the weather only, not snow or the path.
                  </p>
                </>
              )}
            </>
          )}
          {p.hribi ? (
            <>
              <h3>From hribi.net</h3>
              <HribiWeather id={p.hribi} name={p.name} />
            </>
          ) : (
            <p className="small muted">
              hribi.net has its own forecast for most summits.{" "}
              <button className="link" onClick={() => setForm("edit")}>
                Add this summit&apos;s link to show it →
              </button>
            </p>
          )}
          {wx?.closed && wx.closed.length > 0 && (
            <>
              <h3>Closed paths</h3>
              <ClosedList list={wx.closed} />
            </>
          )}
          {wx && wx.snow.length > 0 && (
            <>
              <h3>Snow nearby</h3>
              <SnowList list={wx.snow} />
            </>
          )}
          {wx && (wx.snow.some((s) => s.cm > 0) || [11, 12, 1, 2, 3, 4].includes(+today().slice(5, 7))) && <Avalanche url={wx.avalanche} />}
        </div>
        <div>
          {p.routes.length > 0 && (
            <>
              <h3>Routes</h3>
              <ul className="list">
                {p.routes.map((r) => (
                  <RouteRow key={r.id} r={r} peak={p} act={act} />
                ))}
              </ul>
            </>
          )}
          {climbCount(p) > 0 && (
            <>
              <h3>Climbed {climbCount(p)}×</h3>
              <ul className="list">
                {p.climbs.map((c) => (
                  <ClimbRow key={c.id} c={c} p={p} act={act} />
                ))}
                {p.before > 0 && (
                  <li>
                    <span className="muted">
                      {p.before}× {p.climbs.length ? "more, " : ""}without a date
                    </span>
                  </li>
                )}
              </ul>
            </>
          )}
          {wx && wx.cams.length > 0 && (
            <>
              <h3>Cameras towards {p.name}</h3>
              <div className="hl-cams">
                {wx.cams.map((c) => (
                  <Cam key={c.id + c.dir} c={c} />
                ))}
              </div>
            </>
          )}
          {p.lat != null && p.lon != null && (
            <RoadCams title="On the roads nearby" at={[p.lat, p.lon]} n={4} within={20}>
              {nearZvsp([p.lat, p.lon]) && <ZvspLink />}
            </RoadCams>
          )}
        </div>
      </div>
    </div>
  );
}

export function ClosedList({ list }: { list: Closure[] }) {
  return (
    <ul className="list hl-closed">
      {list.map((c, i) => (
        <li key={i}>
          <span className="st-t">
            {c.url ? (
              <a href={c.url} target="_blank" rel="noreferrer">
                {c.name}
              </a>
            ) : (
              <span>{c.name}</span>
            )}
            {c.region && <small className="muted">{c.region}</small>}
          </span>
        </li>
      ))}
    </ul>
  );
}
