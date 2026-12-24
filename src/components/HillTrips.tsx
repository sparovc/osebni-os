"use client";

import { useState } from "react";
import { gearKind, PACK_GROUPS, PACK_LABEL, tripMinutes, mins, type Gear, type PackItem, type Peak, type Trip } from "@/lib/hills";
import { ClimbForm } from "./HillForms";
import { routeFacts } from "./HillPeak";
import { dayName, today, type Act, type HillsData } from "./hillsUi";

function Pack({ t, act, ai }: { t: Trip; act: Act; ai: boolean }) {
  const [pack, setPack] = useState(t.pack);
  const [mine, setMine] = useState("");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const save = async (next: PackItem[]) => {
    setPack(next);
    const r = await act("PATCH", { type: "trip", id: t.id, pack: next });
    setErr(r.error);
  };
  const again = async (withAi: boolean) => {
    setBusy(withAi ? "ai" : "rules");
    const r = await act("POST", { type: "pack", id: t.id, ai: withAi });
    setErr(r.error);
    setBusy("");
    const fresh = (r.j.trips as Trip[] | undefined)?.find((x) => x.id === t.id);
    if (fresh) setPack(fresh.pack);
  };
  return (
    <div className="hl-pack">
      <div className="hl-packs">
        {PACK_GROUPS.map((g) => {
          const list = pack.map((i, at) => ({ ...i, at })).filter((i) => i.group === g);
          if (!list.length) return null;
          return (
            <fieldset key={g}>
              <legend>{PACK_LABEL[g]}</legend>
              {list.map((i) => (
                <label key={i.text} className={`hl-item${i.done ? " done" : ""}`}>
                  <input type="checkbox" checked={i.done} onChange={() => save(pack.map((x, n) => (n === i.at ? { ...x, done: !x.done } : x)))} />
                  <span>
                    {i.text}
                    {i.ai && <span className="diy-ai">AI</span>}
                    {i.have === false && <span className="hl-miss">not in your gear</span>}
                    {i.why && <small className="muted">{i.why}</small>}
                  </span>
                </label>
              ))}
            </fieldset>
          );
        })}
      </div>
      {t.tip && (
        <p className="small hl-tip">
          <span className="diy-ai">AI</span> {t.tip}
        </p>
      )}
      <form
        className="diy-add"
        onSubmit={(e) => {
          e.preventDefault();
          const text = mine.trim();
          if (!text) return;
          setMine("");
          save([...pack, { text: text.slice(0, 80), why: "", group: "other", have: null, done: false, ai: false }]);
        }}
      >
        <input value={mine} onChange={(e) => setMine(e.target.value)} placeholder="Add something of your own" aria-label="Add to the packing list" maxLength={80} />
        <button className="btn ghost">Add</button>
      </form>
      {err && <p className="err">{err}</p>}
      <div className="row-btns">
        {ai && (
          <button className="btn ghost" disabled={!!busy} onClick={() => again(true)}>
            {busy === "ai" ? "Thinking…" : "AI ideas for this trip"}
          </button>
        )}
        <button className="btn ghost" disabled={!!busy} onClick={() => again(false)}>
          {busy === "rules" ? "Checking…" : "Update for the latest forecast"}
        </button>
      </div>
    </div>
  );
}

function TripCard({ t, peak, act, ai }: { t: Trip; peak: Peak; act: Act; ai: boolean }) {
  const past = t.day < today();
  const [logging, setLogging] = useState(false);
  const [moving, setMoving] = useState(false);
  const [when, setWhen] = useState({ day: t.day, start: t.start_time ?? "" });
  const [err, setErr] = useState("");
  const r = peak.routes.find((x) => x.id === t.route_id) ?? null;
  const total = r ? tripMinutes(r) : null;
  const done = t.pack.filter((i) => i.done).length;
  return (
    <section className="card hl-trip">
      <div className="st-head">
        <h2>
          {peak.name} <small className="muted">{dayName(t.day)}{t.start_time ? `, ${t.start_time}` : ""}</small>
        </h2>
        <span className="hl-count">
          {done}/{t.pack.length} packed
        </span>
      </div>
      <p className="small muted">
        {r ? [r.name, routeFacts(r), total ? `about ${mins(Math.round(total / 15) * 15)} in all` : ""].filter(Boolean).join(" · ") : "No route picked"}
      </p>
      <div className="row-btns">
        <button className={past || t.day === today() ? "btn" : "btn ghost"} onClick={() => setLogging(!logging)} aria-expanded={logging}>
          {past ? "How did it go?" : "Climbed it"}
        </button>
        <button className="btn ghost" onClick={() => setMoving(!moving)} aria-expanded={moving}>
          Another day
        </button>
        <button className="btn ghost" onClick={() => confirm(`Delete the trip to ${peak.name}?${t.event_id && !past ? " Its calendar event goes too." : ""}`) && act("DELETE", undefined, `?type=trip&id=${t.id}`)}>
          Delete
        </button>
      </div>
      {moving && (
        <form
          className="st-form hl-form"
          onSubmit={async (e) => {
            e.preventDefault();
            const x = await act("PATCH", { type: "trip", id: t.id, day: when.day, start_time: when.start });
            setErr(x.error);
            if (!x.error) setMoving(false);
          }}
        >
          <label>
            Day
            <input type="date" min={today()} value={when.day} onChange={(e) => setWhen({ ...when, day: e.target.value })} required />
          </label>
          <label>
            Start
            <input type="time" value={when.start} onChange={(e) => setWhen({ ...when, start: e.target.value })} />
          </label>
          {err && <p className="err wide">{err}</p>}
          <div className="row-btns wide">
            <button className="btn">Move it</button>
          </div>
        </form>
      )}
      {logging ? <ClimbForm peak={peak} tripId={t.id} routeId={t.route_id} day={past ? t.day : today()} act={act} onDone={() => setLogging(false)} /> : <Pack t={t} act={act} ai={ai} />}
    </section>
  );
}

function GearCard({ gear, act }: { gear: Gear[]; act: Act }) {
  const [name, setName] = useState("");
  const [err, setErr] = useState("");
  const missing = gear.filter((g) => !g.own).length;
  return (
    <section className="card">
      <div className="st-head">
        <h2>Gear</h2>
        {gear.length > 0 && (
          <span className="hl-count">
            {gear.length - missing} owned{missing ? ` · ${missing} missing` : ""}
          </span>
        )}
      </div>
      <p className="small muted">Tick what you own. Packing lists then mark what&apos;s missing, so you can borrow it in time.</p>
      <ul className="hl-gear">
        {gear.map((g) => (
          <li key={g.id}>
            <label className="st-check">
              <input type="checkbox" checked={g.own} onChange={() => act("PATCH", { type: "gear", id: g.id, own: !g.own })} />
              <span>
                {g.name}
                {g.own && !gearKind(g.name) && <small className="muted"> not matched to packing lists</small>}
              </span>
            </label>
            <button className="chip" onClick={() => act("DELETE", undefined, `?type=gear&id=${g.id}`)} aria-label={`Remove ${g.name}`}>
              ✕
            </button>
          </li>
        ))}
      </ul>
      <form
        className="diy-add"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim()) return;
          const r = await act("POST", { type: "gear", name });
          setErr(r.error);
          if (!r.error) setName("");
        }}
      >
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Add gear, several with commas" aria-label="Add gear" />
        <button className="btn ghost">Add</button>
      </form>
      {err && <p className="err">{err}</p>}
      {gear.length < 8 && (
        <button className="btn ghost" onClick={() => act("POST", { type: "gearStarter" })}>
          Start from a common list
        </button>
      )}
    </section>
  );
}

/** Planned trips with their packing lists, and the gear those lists are checked against. */
export default function HillTrips({ data, act, onWishlist }: { data: HillsData; act: Act; onWishlist: () => void }) {
  const trips = data.trips.flatMap((t) => {
    const peak = data.peaks.find((p) => p.id === t.peak_id);
    return peak ? [{ t, peak }] : [];
  });
  return (
    <div className="hl-two">
      <div className="hl-col">
        {trips.map(({ t, peak }) => (
          <TripCard key={t.id} t={t} peak={peak} act={act} ai={data.ai} />
        ))}
        {!trips.length && (
          <section className="card">
            <h2>No trip planned</h2>
            <p>Open a summit on the wishlist and press “Plan a day”. You get a packing list for that route and forecast.</p>
            <button className="btn" onClick={onWishlist}>
              Open the wishlist
            </button>
          </section>
        )}
      </div>
      <GearCard gear={data.gear} act={act} />
    </div>
  );
}
