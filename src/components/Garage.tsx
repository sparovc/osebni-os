"use client";

import { useEffect, useState } from "react";
import {
  FUEL_LABEL,
  FUELS,
  UNIT,
  lastChange,
  modelStats,
  ownershipCost,
  serviceDue,
  typedNumber,
  type AdFields,
  type Fuel,
} from "@/lib/garage";
import type { Ad, Car, CarCosts, GaragePrefs, Service } from "@/lib/garageDb";
import type { FuelView } from "@/lib/fuelDb";

type Data = {
  cars: Car[];
  prefs: GaragePrefs;
  defaults: { fuelPrices: Record<Fuel, number | null>; fuelPricesFrom: string; vignette: number; kmYear: number };
  /** Today's prices at Slovenian stations (goriva.si), when read. */
  fuel: FuelView | null;
  place: string | null;
  ai: boolean;
};

/** "21 Dec 08:15": when the station prices were read. */
const readAt = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Ljubljana", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(
    new Date(iso),
  );

/** Where a default fuel price comes from, for the settings and the cost note. */
function fuelSource(data: Data, f: Fuel) {
  const s = f !== "electric" ? data.fuel?.summary[f] : undefined;
  return s ? `the typical price at ${s.count} stations on goriva.si, ${readAt(data.fuel!.at)}` : `the regulated price of ${data.defaults.fuelPricesFrom}`;
}

const eur = (v: number | null | undefined, digits = 0) =>
  v == null
    ? "–"
    : `${v.toLocaleString("en-GB", { minimumFractionDigits: digits, maximumFractionDigits: digits })} €`;
const int = (v: number | null | undefined) => (v == null ? "–" : v.toLocaleString("en-GB"));
const numText = (v: number | null | undefined) => (v == null ? "" : String(v));
/** Money and km as typed ("8.900", "187 500"); dec() for decimals such as 6,5 l or 1.523 €/l. */
// Sent to the server: a number, null when empty, or the text itself when it isn't a number (the server says what's wrong).
const parse = (t: string) => {
  const v = typedNumber(t);
  return Number.isNaN(v) ? t : v;
};
const dec = (t: string) => {
  const v = typedNumber(t, false);
  return Number.isNaN(v) ? t : v;
};
// For working out costs on the page: anything that isn't a number counts as empty.
const nv = (t: string, thousands = true) => {
  const v = typedNumber(t, thousands);
  return v == null || Number.isNaN(v) ? null : v;
};
const shortDay = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
const fmtDay = (d: string | null) => (d ? shortDay.format(new Date(`${d.slice(0, 10)}T12:00:00`)) : "");
function ago(iso: string, now = Date.now()) {
  const d = Math.floor((now - new Date(iso).getTime()) / 86400e3);
  return d <= 0 ? "today" : d === 1 ? "yesterday" : `${d} days ago`;
}

async function send(method: string, url: string, body?: unknown) {
  const r = await fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "That didn't work. Try again.");
  return j;
}

/**
 * Garage: cars the user is after, each with a target price and the ads they found (with price
 * history), what owning one would cost a year, and a service book once they have bought one.
 */
export default function Garage({ today }: { today: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [adding, setAdding] = useState(false);
  const [setOpen, setSetOpen] = useState(false);

  useEffect(() => {
    send("GET", "/api/garage")
      .then(setData)
      .catch((e) => setErr(e.message));
  }, []);

  /** Sends a change; the answer is the whole garage. Returns an error message or "". */
  async function act(method: string, body?: unknown, query = "") {
    try {
      setData(await send(method, `/api/garage${query}`, body));
      return "";
    } catch (e) {
      return (e as Error).message;
    }
  }

  if (!data)
    return (
      <section className="card">
        <h2>Garage</h2>
        <p className={err ? "err" : "muted"}>{err || "Loading the garage…"}</p>
      </section>
    );

  const ads = data.cars.flatMap((c) => c.ads.filter((a) => a.status === "active"));
  const under = data.cars.reduce((s, c) => s + modelStats(c.ads, c.target_price).underTarget, 0);
  return (
    <div className="single garage">
      <section className="card gr-top">
        <div className="head">
          <h2>Garage</h2>
          <div className="row-btns">
            <button className="btn ghost" aria-expanded={setOpen} onClick={() => setSetOpen((o) => !o)}>
              Cost settings
            </button>
            <button className="btn" onClick={() => setAdding((a) => !a)} aria-expanded={adding}>
              + Add a car
            </button>
          </div>
        </div>
        <p className="muted small">
          {data.cars.length
            ? `${data.cars.length} ${data.cars.length === 1 ? "car" : "cars"} · ${ads.length} ${ads.length === 1 ? "ad" : "ads"} for sale${under ? ` · ${under} at or under your target` : ""}`
            : "Add the cars you’re after with a target price, then the ads you find. Each ad keeps its price history."}
        </p>
        {setOpen && <CostSettings data={data} act={act} onDone={() => setSetOpen(false)} />}
        {adding && (
          <CarForm
            onCancel={() => setAdding(false)}
            onSave={async (f) => {
              const e = await act("POST", { type: "car", ...f });
              if (!e) setAdding(false);
              return e;
            }}
          />
        )}
      </section>
      {data.cars.map((c) => (
        <CarCard key={c.id} car={c} data={data} act={act} setData={setData} today={today} />
      ))}
    </div>
  );
}

type Act = (method: string, body?: unknown, query?: string) => Promise<string>;

/* ---------- settings: km a year and fuel prices ---------- */

function CostSettings({ data, act, onDone }: { data: Data; act: Act; onDone: () => void }) {
  const [km, setKm] = useState(String(data.prefs.kmYear));
  const [prices, setPrices] = useState<Record<string, string>>(
    Object.fromEntries(FUELS.map((f) => [f, numText(data.prefs.fuelPrices[f])])),
  );
  const [msg, setMsg] = useState("");
  async function save() {
    const e = await act("PUT", {
      kmYear: parse(km),
      fuelPrices: Object.fromEntries(FUELS.map((f) => [f, dec(prices[f])])),
    });
    setMsg(e || "Saved.");
    if (!e) onDone();
  }
  return (
    <div className="tr-set gr-set">
      <label>
        Km you drive a year
        <input inputMode="numeric" value={km} onChange={(e) => setKm(e.target.value)} />
      </label>
      <fieldset>
        <legend>Fuel prices (€ per litre, electricity per kWh)</legend>
        <div className="gr-grid">
          {FUELS.map((f) => (
            <label key={f}>
              {FUEL_LABEL[f]}
              <input
                inputMode="decimal"
                value={prices[f]}
                placeholder={data.defaults.fuelPrices[f] == null ? "your price" : String(data.defaults.fuelPrices[f])}
                onChange={(e) => setPrices((p) => ({ ...p, [f]: e.target.value }))}
              />
            </label>
          ))}
        </div>
        <small className="muted">
          {data.fuel
            ? `Empty = today's typical (median) price at Slovenian stations from goriva.si, the ministry's price portal, read ${readAt(data.fuel.at)}. Stations set their own prices since 16 Dec 2026.`
            : `Empty = the price from ${data.defaults.fuelPricesFrom} (petrol 95 and diesel), until today's station prices from goriva.si are read. Stations set their own prices since 16 Dec 2026.`}
        </small>
      </fieldset>
      <div className="row-btns">
        <button className="btn" onClick={save}>
          Save
        </button>
        {msg && (
          <span className="small muted" role="status">
            {msg}
          </span>
        )}
      </div>
    </div>
  );
}

/* ---------- a car ---------- */

type CarDraft = {
  name: string;
  years: string;
  target_price: string;
  fuel: Fuel;
  consumption: string;
  engine_cc: string;
  km_now: string;
  note: string;
};

function CarForm({
  car,
  onSave,
  onCancel,
  onDelete,
}: {
  car?: Car;
  onSave: (f: Record<string, unknown>) => Promise<string>;
  onCancel: () => void;
  onDelete?: () => void;
}) {
  const [d, setD] = useState<CarDraft>({
    name: car?.name ?? "",
    years: car?.years ?? "",
    target_price: numText(car?.target_price),
    fuel: car?.fuel ?? "petrol",
    consumption: numText(car?.consumption),
    engine_cc: numText(car?.engine_cc),
    km_now: numText(car?.km_now),
    note: car?.note ?? "",
  });
  const [msg, setMsg] = useState("");
  const set = (k: keyof CarDraft) => (e: { target: { value: string } }) => setD((x) => ({ ...x, [k]: e.target.value }));
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const f: Record<string, unknown> = { ...d };
    for (const k of ["target_price", "engine_cc", "km_now"] as const) f[k] = parse(d[k]);
    f.consumption = dec(d.consumption);
    if (!car?.owned) delete f.km_now;
    setMsg(await onSave(f));
  }
  return (
    <form className="tr-set gr-form" onSubmit={save}>
      <label>
        Car
        <input value={d.name} onChange={set("name")} placeholder="e.g. BMW E90 320d, Mazda MX-5 NC" maxLength={80} required />
      </label>
      <div className="gr-grid">
        <label>
          Years
          <input value={d.years} onChange={set("years")} placeholder="2008–2012" maxLength={20} />
        </label>
        <label>
          Target price (€)
          <input inputMode="decimal" value={d.target_price} onChange={set("target_price")} placeholder="8000" />
        </label>
        <label>
          Fuel
          <select value={d.fuel} onChange={set("fuel")}>
            {FUELS.map((f) => (
              <option key={f} value={f}>
                {FUEL_LABEL[f]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Uses ({UNIT[d.fuel]}/100 km)
          <input inputMode="decimal" value={d.consumption} onChange={set("consumption")} placeholder="6.5" />
        </label>
        <label>
          Engine (cm³)
          <input inputMode="numeric" value={d.engine_cc} onChange={set("engine_cc")} placeholder="1995" />
        </label>
        {car?.owned && (
          <label>
            Km now
            <input inputMode="numeric" value={d.km_now} onChange={set("km_now")} />
          </label>
        )}
      </div>
      <label>
        Note
        <input value={d.note} onChange={set("note")} placeholder="what to look out for, e.g. timing chain, rust on sills" maxLength={300} />
      </label>
      <div className="row-btns">
        <button className="btn">{car ? "Save" : "Add car"}</button>
        <button type="button" className="btn ghost" onClick={onCancel}>
          Cancel
        </button>
        {onDelete && (
          <button type="button" className="btn ghost danger gr-del" onClick={onDelete}>
            Delete car
          </button>
        )}
        {msg && (
          <span className="small err" role="alert">
            {msg}
          </span>
        )}
      </div>
    </form>
  );
}

function CarCard({
  car,
  data,
  act,
  setData,
  today,
}: {
  car: Car;
  data: Data;
  act: Act;
  setData: (d: Data) => void;
  today: string;
}) {
  const [editing, setEditing] = useState(false);
  const [addingAd, setAddingAd] = useState(false);
  const [buying, setBuying] = useState(false);
  const [msg, setMsg] = useState("");
  const st = modelStats(car.ads, car.target_price);
  const active = car.ads.filter((a) => a.status === "active");
  const past = car.ads.filter((a) => a.status !== "active");
  const specs = [
    car.years,
    FUEL_LABEL[car.fuel],
    car.engine_cc ? `${int(car.engine_cc)} cm³` : null,
    car.consumption ? `${car.consumption} ${UNIT[car.fuel]}/100 km` : null,
  ].filter(Boolean);

  async function remove() {
    if (!confirm(`Delete ${car.name} with its ${car.ads.length} ads${car.service.length ? " and service book" : ""}?`)) return;
    setMsg(await act("DELETE", undefined, `?type=car&id=${car.id}`));
  }

  return (
    <section className={`card gr-car${car.owned ? " owned" : ""}`} aria-label={car.name}>
      {editing ? (
        <CarForm
          car={car}
          onCancel={() => setEditing(false)}
          onDelete={remove}
          onSave={async (f) => {
            const e = await act("PATCH", { type: "car", id: car.id, ...f });
            if (!e) setEditing(false);
            return e;
          }}
        />
      ) : (
        <header className="gr-car-h">
          <div>
            <h3>
              {car.name} {car.owned && <span className="gr-badge">My car</span>}
            </h3>
            {specs.length > 0 && <small className="muted">{specs.join(" · ")}</small>}
            {car.note && <small className="gr-note">{car.note}</small>}
          </div>
          <div className="gr-target">
            <small className="muted">{car.owned ? "Paid" : "Target"}</small>
            <b>{eur(car.owned ? car.bought_price : car.target_price)}</b>
          </div>
          <button className="btn ghost gr-edit" onClick={() => setEditing(true)}>
            Edit
          </button>
        </header>
      )}

      {!car.owned && (
        <p className="gr-stats small">
          {st.count === 0 ? (
            <span className="muted">No ads yet. Add one with its link or text.</span>
          ) : (
            <>
              <span>
                {st.count} for sale · average <b>{eur(st.avg)}</b>
                {st.vsTarget != null && (
                  <span className={st.vsTarget <= 0 ? "up" : "down"}>
                    {" "}
                    ({st.vsTarget > 0 ? "+" : "−"}
                    {eur(Math.abs(st.vsTarget))} vs target)
                  </span>
                )}
              </span>
              <span>
                cheapest <b>{eur(st.min)}</b>
              </span>
              {st.underTarget > 0 && <span className="gr-hit">{st.underTarget} at or under target</span>}
            </>
          )}
        </p>
      )}

      {active.length > 0 && (
        <ul className="gr-ads">
          {active.map((a) => (
            <AdRow key={a.id} ad={a} car={car} act={act} setData={setData} />
          ))}
        </ul>
      )}
      {past.length > 0 && (
        <details className="gr-past">
          <summary>Sold or gone ({past.length})</summary>
          <ul className="gr-ads">
            {past.map((a) => (
              <AdRow key={a.id} ad={a} car={car} act={act} setData={setData} />
            ))}
          </ul>
        </details>
      )}

      {!car.owned &&
        (addingAd ? (
          <AdForm car={car} ai={data.ai} act={act} onDone={() => setAddingAd(false)} />
        ) : (
          <div className="row-btns">
            <button className="btn add" onClick={() => setAddingAd(true)}>
              + Add an ad
            </button>
            {!buying && (
              <button className="btn ghost gr-buy" onClick={() => setBuying(true)}>
                I bought one
              </button>
            )}
          </div>
        ))}
      {buying && <BuyForm car={car} today={today} act={act} onDone={() => setBuying(false)} />}

      <details className="gr-cost">
        <summary>Cost of owning one</summary>
        <CostPanel car={car} data={data} act={act} />
      </details>

      {car.owned && <ServiceBook car={car} today={today} act={act} />}
      {msg && (
        <p className="err small" role="alert">
          {msg}
        </p>
      )}
    </section>
  );
}

/* ---------- ads ---------- */

function AdRow({ ad, car, act, setData }: { ad: Ad; car: Car; act: Act; setData: (d: Data) => void }) {
  const [pricing, setPricing] = useState(false);
  const [price, setPrice] = useState(numText(ad.price));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const ch = lastChange(ad.history);
  const hit = ad.status === "active" && ad.price != null && car.target_price != null && ad.price <= car.target_price;
  const facts = [
    ad.year,
    ad.km != null ? `${int(ad.km)} km` : null,
    ad.power_kw ? `${ad.power_kw} kW` : null,
    ad.fuel ? FUEL_LABEL[ad.fuel] : null,
    ad.location,
  ].filter(Boolean);

  async function recheck() {
    setBusy(true);
    setMsg("");
    try {
      const r = await send("POST", "/api/garage/read", { adId: ad.id });
      setData(r.garage);
      setMsg(
        r.ok
          ? r.old != null && r.price !== r.old
            ? `New price: ${eur(r.price)} (was ${eur(r.old)}).`
            : "Same price as before."
          : `The site didn’t let the server read the ad${r.error ? ` (${r.error})` : ""}. Change the price by hand.`,
      );
    } catch (e) {
      setMsg((e as Error).message);
    }
    setBusy(false);
  }
  async function savePrice(e: React.FormEvent) {
    e.preventDefault();
    const err = await act("PATCH", { type: "ad", id: ad.id, price: parse(price) });
    if (err) setMsg(err);
    else setPricing(false);
  }
  async function status(s: Ad["status"]) {
    setMsg(await act("PATCH", { type: "ad", id: ad.id, status: s }));
  }
  async function remove() {
    if (!confirm(`Delete the ad “${ad.title}”?`)) return;
    setMsg(await act("DELETE", undefined, `?type=ad&id=${ad.id}`));
  }

  return (
    <li className={`gr-ad${hit ? " hit" : ""}${ad.status !== "active" ? " off" : ""}`}>
      {ad.image ? (
        // Ad photos come from the ad sites themselves.
        // eslint-disable-next-line @next/next/no-img-element
        <img className="gr-img" src={ad.image} alt="" loading="lazy" referrerPolicy="no-referrer" />
      ) : (
        <span className="gr-img gr-img-none" aria-hidden="true">
          🚗
        </span>
      )}
      <div className="gr-ad-main">
        {ad.url ? (
          <a href={ad.url} target="_blank" rel="noopener noreferrer" className="gr-ad-t">
            {ad.title} <span aria-hidden="true">↗</span>
          </a>
        ) : (
          <span className="gr-ad-t">{ad.title}</span>
        )}
        {facts.length > 0 && <small>{facts.join(" · ")}</small>}
        <small className="muted">
          {ad.status === "sold" ? "Sold · " : ad.status === "gone" ? "Gone · " : ""}
          added {ago(ad.created_at)}
          {ad.checked_at && ` · checked ${ago(ad.checked_at)}`}
          {ad.auto_ok && ad.status === "active" && " · price checked daily"}
        </small>
      </div>
      <div className="gr-ad-price">
        <b>{eur(ad.price)}</b>
        {ch && (
          <small className={ch.diff < 0 ? "gr-chg dn" : "gr-chg upc"} title={`${eur(ch.from)} → ${eur(ch.to)}, ${fmtDay(ch.at)}`}>
            {ch.diff < 0 ? "↓" : "↑"} {eur(Math.abs(ch.diff))}
          </small>
        )}
        {hit && <small className="gr-hit">under target</small>}
      </div>
      <div className="gr-ad-btns">
        {pricing ? (
          <form className="gr-price" onSubmit={savePrice}>
            <input
              inputMode="decimal"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              aria-label="New price in euros"
              autoFocus
            />
            <button className="btn">Save</button>
            <button type="button" className="btn ghost" onClick={() => setPricing(false)}>
              Cancel
            </button>
          </form>
        ) : (
          <>
            {ad.url && ad.status === "active" && (
              <button className="chip" onClick={recheck} disabled={busy}>
                {busy ? "Checking…" : "Check again"}
              </button>
            )}
            {ad.status === "active" && (
              <button className="chip" onClick={() => setPricing(true)}>
                New price
              </button>
            )}
            {ad.status === "active" ? (
              <>
                <button className="chip" onClick={() => status("sold")}>
                  Sold
                </button>
                <button className="chip" onClick={() => status("gone")}>
                  Gone
                </button>
              </>
            ) : (
              <button className="chip" onClick={() => status("active")}>
                Back on sale
              </button>
            )}
            <button className="chip" onClick={remove} aria-label={`Delete ${ad.title}`}>
              Delete
            </button>
          </>
        )}
      </div>
      {msg && (
        <p className="small muted gr-ad-msg" role="status">
          {msg}
        </p>
      )}
    </li>
  );
}

type AdDraft = {
  url: string;
  title: string;
  price: string;
  year: string;
  km: string;
  fuel: Fuel | "";
  power_kw: string;
  location: string;
  image: string;
};

function AdForm({ car, ai, act, onDone }: { car: Car; ai: boolean; act: Act; onDone: () => void }) {
  const [url, setUrl] = useState("");
  const [text, setText] = useState("");
  const [step, setStep] = useState<"read" | "check">("read");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [pageOk, setPageOk] = useState(false);
  const [d, setD] = useState<AdDraft>({
    url: "",
    title: "",
    price: "",
    year: "",
    km: "",
    fuel: car.fuel,
    power_kw: "",
    location: "",
    image: "",
  });
  const set = (k: keyof AdDraft) => (e: { target: { value: string } }) => setD((x) => ({ ...x, [k]: e.target.value }));

  async function read(e: React.FormEvent) {
    e.preventDefault();
    if (!url.trim() && !text.trim()) {
      setNote("Paste the ad’s link or its text, or fill it in by hand.");
      return;
    }
    setBusy(true);
    setNote("");
    try {
      const r: { fields: AdFields; page: "ok" | "failed" | "none"; pageError: string | null } = await send(
        "POST",
        "/api/garage/read",
        { url: url.trim(), text },
      );
      const f = r.fields;
      setD({
        url: url.trim(),
        title: f.title ?? car.name,
        price: numText(f.price),
        year: numText(f.year),
        km: numText(f.km),
        fuel: f.fuel ?? car.fuel,
        power_kw: numText(f.powerKw),
        location: f.location ?? "",
        image: f.image ?? "",
      });
      setPageOk(r.page === "ok");
      const got = [f.price != null && "price", f.year != null && "year", f.km != null && "km"].filter(Boolean);
      setNote(
        r.page === "failed" && !text.trim()
          ? `The site didn’t let the server read the ad${r.pageError ? ` (${r.pageError})` : ""}. On the ad, select all, copy and paste the text below; or fill in the rest by hand.`
          : got.length
            ? `Found ${got.join(", ")}${r.page === "ok" ? " on the page" : " in the text"}. Check it and save.`
            : "Nothing could be read. Fill it in by hand.",
      );
      setStep("check");
    } catch (err) {
      setNote((err as Error).message);
    }
    setBusy(false);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const err = await act("POST", {
      type: "ad",
      car_id: car.id,
      url: d.url || null,
      title: d.title || car.name,
      price: parse(d.price),
      year: parse(d.year),
      km: parse(d.km),
      fuel: d.fuel || null,
      power_kw: parse(d.power_kw),
      location: d.location,
      image: d.image || null,
      page_ok: pageOk,
    });
    if (err) setNote(err);
    else onDone();
  }

  return (
    <div className="tr-set gr-adform">
      <form onSubmit={read} className="gr-read">
        <label>
          Link to the ad
          <input
            type="url"
            inputMode="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://www.avto.net/… or mobile.de"
          />
        </label>
        <label>
          Or the ad’s text <small className="muted">(on the ad: select all, copy, paste here)</small>
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={step === "read" ? 4 : 2} maxLength={20000} />
        </label>
        <div className="row-btns">
          <button className="btn" disabled={busy}>
            {busy ? "Reading…" : step === "read" ? "Read the ad" : "Read again"}
          </button>
          {step === "read" && (
            <button
              type="button"
              className="btn ghost"
              onClick={() => {
                setD((x) => ({ ...x, url: url.trim(), title: x.title || car.name }));
                setStep("check");
              }}
            >
              Fill in by hand
            </button>
          )}
          <button type="button" className="btn ghost" onClick={onDone}>
            Cancel
          </button>
        </div>
        {ai && step === "read" && (
          <small className="muted">Text is read by the built-in AI too; every number is checked against your text.</small>
        )}
      </form>
      {note && (
        <p className="small" role="status">
          {note}
        </p>
      )}
      {step === "check" && (
        <form onSubmit={save} className="gr-check">
          <label>
            Title
            <input value={d.title} onChange={set("title")} maxLength={140} required />
          </label>
          <div className="gr-grid">
            <label>
              Price (€)
              <input inputMode="decimal" value={d.price} onChange={set("price")} />
            </label>
            <label>
              Year
              <input inputMode="numeric" value={d.year} onChange={set("year")} />
            </label>
            <label>
              Km
              <input inputMode="numeric" value={d.km} onChange={set("km")} />
            </label>
            <label>
              Power (kW)
              <input inputMode="numeric" value={d.power_kw} onChange={set("power_kw")} />
            </label>
            <label>
              Fuel
              <select value={d.fuel} onChange={set("fuel")}>
                {FUELS.map((f) => (
                  <option key={f} value={f}>
                    {FUEL_LABEL[f]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Place
              <input value={d.location} onChange={set("location")} maxLength={80} />
            </label>
          </div>
          {!d.url && (
            <label>
              Link (optional)
              <input type="url" inputMode="url" value={d.url} onChange={set("url")} />
            </label>
          )}
          <div className="row-btns">
            <button className="btn">Save ad</button>
          </div>
        </form>
      )}
    </div>
  );
}

/* ---------- buying, cost and service ---------- */

function BuyForm({ car, today, act, onDone }: { car: Car; today: string; act: Act; onDone: () => void }) {
  const cheapest = modelStats(car.ads, null).min;
  const [price, setPrice] = useState(numText(cheapest ?? car.target_price));
  const [day, setDay] = useState(today);
  const [km, setKm] = useState("");
  const [msg, setMsg] = useState("");
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const err = await act("PATCH", {
      type: "car",
      id: car.id,
      owned: true,
      bought_price: parse(price),
      bought_on: day,
      bought_km: parse(km),
      km_now: parse(km),
    });
    if (err) setMsg(err);
    else onDone();
  }
  return (
    <form className="tr-set gr-form" onSubmit={save}>
      <strong>Congrats! It becomes “My car” with a service book.</strong>
      <div className="gr-grid">
        <label>
          Paid (€)
          <input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
        </label>
        <label>
          On
          <input type="date" value={day} onChange={(e) => setDay(e.target.value)} />
        </label>
        <label>
          Km then
          <input inputMode="numeric" value={km} onChange={(e) => setKm(e.target.value)} />
        </label>
      </div>
      <div className="row-btns">
        <button className="btn">Save</button>
        <button type="button" className="btn ghost" onClick={onDone}>
          Cancel
        </button>
        {msg && (
          <span className="small err" role="alert">
            {msg}
          </span>
        )}
      </div>
    </form>
  );
}

const BASIS: { id: NonNullable<CarCosts["basis"]>; label: string }[] = [
  { id: "target", label: "Target price" },
  { id: "cheapest", label: "Cheapest ad" },
  { id: "average", label: "Average ad" },
  { id: "paid", label: "What I paid" },
];

function CostPanel({ car, data, act }: { car: Car; data: Data; act: Act }) {
  const c = car.costs ?? {};
  const [basis, setBasis] = useState<NonNullable<CarCosts["basis"]>>(c.basis ?? (car.owned ? "paid" : "target"));
  const [f, setF] = useState({
    insurance: numText(c.insurance),
    maintenance: numText(c.maintenance),
    fees: numText(c.fees),
    depreciation: numText(c.depreciation),
  });
  const [msg, setMsg] = useState("");
  const st = modelStats(car.ads, null);
  const price =
    basis === "cheapest" ? st.min : basis === "average" ? st.avg : basis === "paid" ? car.bought_price : car.target_price;
  const fuelPrice = data.prefs.fuelPrices[car.fuel] ?? data.defaults.fuelPrices[car.fuel];
  const cost = ownershipCost({
    price,
    kmYear: data.prefs.kmYear,
    consumption: car.consumption,
    fuel: car.fuel,
    fuelPrice,
    cc: car.engine_cc,
    insurance: nv(f.insurance),
    maintenance: nv(f.maintenance),
    fees: nv(f.fees),
    depreciation: nv(f.depreciation, false),
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  async function save() {
    const err = await act("PATCH", {
      type: "car",
      id: car.id,
      costs: {
        basis,
        insurance: parse(f.insurance),
        maintenance: parse(f.maintenance),
        fees: parse(f.fees),
        depreciation: dec(f.depreciation),
      },
    });
    setMsg(err || "Saved.");
  }
  return (
    <div className="gr-costs">
      <div className="chips" role="radiogroup" aria-label="Price to count from">
        {BASIS.filter((b) => b.id !== "paid" || car.owned).map((b) => (
          <button
            key={b.id}
            role="radio"
            aria-checked={basis === b.id}
            className={`chip${basis === b.id ? " on" : ""}`}
            onClick={() => setBasis(b.id)}
          >
            {b.label}
          </button>
        ))}
      </div>
      <div className="gr-grid gr-costin">
        <label>
          Insurance (€ / year)
          <input inputMode="decimal" value={f.insurance} onChange={set("insurance")} placeholder="your quote" />
        </label>
        <label>
          Service, tyres, repairs (€ / year)
          <input inputMode="decimal" value={f.maintenance} onChange={set("maintenance")} placeholder="estimate" />
        </label>
        <label>
          Inspection, registration (€ / year)
          <input inputMode="decimal" value={f.fees} onChange={set("fees")} placeholder="fees" />
        </label>
        <label>
          Loss of value (% / year)
          <input inputMode="decimal" value={f.depreciation} onChange={set("depreciation")} placeholder="e.g. 8" />
        </label>
      </div>
      <table className="gr-table">
        <tbody>
          {cost.lines.map((l) => (
            <tr key={l.key} className={l.year == null ? "missing" : ""}>
              <th scope="row">
                {l.label}
                {l.note && <small>{l.note}</small>}
              </th>
              <td className="num">{l.year == null ? "–" : eur(l.year)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">A year</th>
            <td className="num">
              <b>{eur(cost.year)}</b>
            </td>
          </tr>
          <tr>
            <th scope="row">A month</th>
            <td className="num">{eur(cost.month)}</td>
          </tr>
          {cost.perKm != null && (
            <tr>
              <th scope="row">Per km</th>
              <td className="num">{eur(cost.perKm, 2)}</td>
            </tr>
          )}
        </tfoot>
      </table>
      <p className="small muted">
        For {int(data.prefs.kmYear)} km a year{price != null ? ` and a price of ${eur(price)}` : ""}.{" "}
        {fuelPrice != null &&
          car.fuel !== "electric" &&
          `${FUEL_LABEL[car.fuel]} ${fuelPrice.toFixed(3)} € / l (${data.prefs.fuelPrices[car.fuel] != null ? "your price" : fuelSource(data, car.fuel)}). `}
        Road-use charge by engine size (decree, 2025 rates); vignette {eur(data.defaults.vignette, 2)} (2026).
        {cost.missing.length > 0 && ` Not counted yet: ${cost.missing.join(", ").toLowerCase()}.`}
      </p>
      {car.fuel !== "electric" && data.fuel?.near?.[car.fuel] && (
        <div className="gr-near small">
          <b>Cheapest {FUEL_LABEL[car.fuel].toLowerCase()} near {data.place || "home"}</b>
          <ul>
            {data.fuel.near[car.fuel]!.map((s) => (
              <li key={`${s.name}-${s.address}`}>
                <span>
                  {s.name}
                  <small className="muted"> · {s.address} · {s.km.toLocaleString("en-GB")} km</small>
                </span>
                <b>{s.price.toFixed(3)} €</b>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="row-btns">
        <button className="btn ghost" onClick={save}>
          Save these numbers
        </button>
        {msg && (
          <span className="small muted" role="status">
            {msg}
          </span>
        )}
      </div>
    </div>
  );
}

function ServiceBook({ car, today, act }: { car: Car; today: string; act: Act }) {
  const [open, setOpen] = useState(false);
  const [d, setD] = useState({ day: today, km: "", what: "", cost: "", next_day: "", next_km: "" });
  const [msg, setMsg] = useState("");
  const kmNow = car.km_now ?? car.service.find((s) => s.km != null)?.km ?? car.bought_km;
  const spent = car.service.reduce((s, x) => s + (x.cost ?? 0), 0);
  const set = (k: keyof typeof d) => (e: { target: { value: string } }) => setD((x) => ({ ...x, [k]: e.target.value }));
  async function add(e: React.FormEvent) {
    e.preventDefault();
    const err = await act("POST", {
      type: "service",
      car_id: car.id,
      day: d.day,
      km: parse(d.km),
      what: d.what,
      cost: parse(d.cost),
      next_day: d.next_day || null,
      next_km: parse(d.next_km),
    });
    if (err) setMsg(err);
    else {
      setMsg("");
      setOpen(false);
      setD({ day: today, km: "", what: "", cost: "", next_day: "", next_km: "" });
    }
  }
  async function remove(s: Service) {
    if (!confirm(`Delete “${s.what}” from ${fmtDay(s.day)}?`)) return;
    setMsg(await act("DELETE", undefined, `?type=service&id=${s.id}`));
  }
  // The latest entry for each kind of job tells when it is due next.
  const due = car.service.filter(
    (s, i) => (s.next_day || s.next_km) && car.service.findIndex((x) => x.what.toLowerCase() === s.what.toLowerCase()) === i && serviceDue(s, today, kmNow ?? null),
  );
  return (
    <div className="gr-service">
      <div className="head">
        <h3>Service book</h3>
        <small className="muted">
          {kmNow != null && `${int(kmNow)} km · `}
          {car.bought_on && `since ${fmtDay(car.bought_on)} · `}
          {eur(spent)} spent
        </small>
      </div>
      {due.length > 0 && (
        <p className="gr-due small" role="status">
          Due soon: {due.map((s) => `${s.what}${s.next_day ? ` by ${fmtDay(s.next_day)}` : ""}${s.next_km ? ` at ${int(s.next_km)} km` : ""}`).join("; ")}
        </p>
      )}
      {car.service.length === 0 && <p className="muted small">Nothing yet. Add services, repairs and parts as you go.</p>}
      {car.service.length > 0 && (
        <ul className="list gr-slist">
          {car.service.map((s) => (
            <li key={s.id}>
              <div className="gr-s-main">
                <b>{s.what}</b>
                <small className="muted">
                  {fmtDay(s.day)}
                  {s.km != null && ` · ${int(s.km)} km`}
                  {(s.next_day || s.next_km) &&
                    ` · next ${[s.next_day && fmtDay(s.next_day), s.next_km && `${int(s.next_km)} km`].filter(Boolean).join(" or ")}`}
                </small>
              </div>
              <span className="num">{s.cost != null ? eur(s.cost, 2) : ""}</span>
              <button className="x" aria-label={`Delete ${s.what}`} onClick={() => remove(s)}>
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      {open ? (
        <form className="tr-set gr-form" onSubmit={add}>
          <label>
            What was done
            <input value={d.what} onChange={set("what")} placeholder="Oil and filters" maxLength={140} required />
          </label>
          <div className="gr-grid">
            <label>
              Date
              <input type="date" value={d.day} onChange={set("day")} required />
            </label>
            <label>
              Km
              <input inputMode="numeric" value={d.km} onChange={set("km")} />
            </label>
            <label>
              Cost (€)
              <input inputMode="decimal" value={d.cost} onChange={set("cost")} />
            </label>
            <label>
              Next by date
              <input type="date" value={d.next_day} onChange={set("next_day")} />
            </label>
            <label>
              Next at km
              <input inputMode="numeric" value={d.next_km} onChange={set("next_km")} />
            </label>
          </div>
          <div className="row-btns">
            <button className="btn">Add</button>
            <button type="button" className="btn ghost" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <button className="btn add" onClick={() => setOpen(true)}>
          + Add to service book
        </button>
      )}
      {msg && (
        <p className="err small" role="alert">
          {msg}
        </p>
      )}
    </div>
  );
}
