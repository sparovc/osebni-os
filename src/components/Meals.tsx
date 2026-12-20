"use client";

import { useEffect, useMemo, useState } from "react";
import { avoidedIn } from "@/lib/kitchen";
import { SERVICES, eur, fmtKm, localParts, openState, type Dish, type OpenState } from "@/lib/meals";
import type { MealPrefs, PlaceOut } from "@/lib/mealsDb";
import { useHere } from "@/lib/useHere";

type Month = { key: string; count: number; paid: number; subsidy: number; days: number };
type Today = { placeId: number | null; name: string; supplement: number } | null;
type Data = {
  card: boolean;
  where: { label: string | null; city: string | null; at: [number, number] | null };
  places: PlaceOut[];
  cities: { name: string; count: number }[];
  prefs: MealPrefs;
  avoid: string;
  stale: boolean;
  error?: string;
  month: Month;
  today: Today;
};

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

/** The time now, updated every minute, for "open now". */
function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

function query(here: ReturnType<typeof useHere>, city: string | null, extra = "") {
  const p = new URLSearchParams(extra);
  if (city !== null) p.set("city", city);
  else if (here) {
    p.set("lat", here.at[0].toFixed(4));
    p.set("lon", here.at[1].toFixed(4));
  }
  const s = p.toString();
  return `/api/meals${s ? `?${s}` : ""}`;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const maps = (p: PlaceOut) => `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}`;
const pageUrl = (id: number) => `https://www.studentska-prehrana.si/sl/restaurant/Details/${id}`;

/**
 * Student meals (boni): restaurants that take them near you or in a town, what you pay, whether
 * they are open, today's menu, and the meals you had this month.
 */
export default function Meals() {
  const here = useHere();
  const now = useNow();
  // null = near me (or the last saved position); a name = that town.
  const [city, setCity] = useState<string | null>(null);
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [filters, setFilters] = useState({ open: false, veg: false, cheap: false, favs: false });
  const [openId, setOpenId] = useState<number | null>(null);
  const [msg, setMsg] = useState("");
  const hereKey = here ? `${here.at[0].toFixed(3)},${here.at[1].toFixed(3)}` : "";

  useEffect(() => {
    let live = true;
    // Wait a moment for the device's position, so the list isn't read twice.
    const t = setTimeout(
      () => {
        setBusy(true);
        send("GET", query(here, city))
          .then((j: Data) => live && (setData(j), setErr("")))
          .catch((e) => live && setErr(e.message))
          .finally(() => live && setBusy(false));
      },
      data || hereKey ? 0 : 1200,
    );
    return () => {
      live = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hereKey, city]);

  // Hours (and menus) for the restaurants further down, a few at a time, once the list is shown.
  const missing = data ? data.places.slice(0, 24).filter((p) => !p.details).map((p) => p.id) : [];
  const missingKey = missing.join(",");
  const [filling, setFilling] = useState(false);
  useEffect(() => {
    if (!missing.length) return;
    let live = true;
    (async () => {
      setFilling(true);
      for (let i = 0; i < missing.length && live; i += 6) {
        try {
          const j = await send("GET", `/api/meals?ids=${missing.slice(i, i + 6).join(",")}`);
          if (!live) break;
          const got = j.details as Record<string, PlaceOut["details"]>;
          setData((d) => (d ? { ...d, places: d.places.map((p) => (got[p.id] ? { ...p, details: got[p.id] } : p)) } : d));
        } catch {
          break;
        }
      }
      if (live) setFilling(false);
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missingKey]);

  async function setPrefs(p: Partial<MealPrefs>) {
    if (!data) return;
    setData({ ...data, prefs: { ...data.prefs, ...p } });
    try {
      const j = await send("PUT", "/api/meals", p);
      setData((d) => (d ? { ...d, prefs: j.prefs, card: j.prefs.card } : d));
    } catch (e) {
      setMsg((e as Error).message);
    }
  }
  async function ate(p: PlaceOut | null) {
    try {
      const j = p ? await send("POST", "/api/meals", { placeId: p.id }) : await send("DELETE", "/api/meals");
      setData((d) => (d ? { ...d, month: j.month, today: j.today } : d));
      setMsg(p ? `Noted: today's meal at ${p.name} (${eur(p.supplement)}).` : "Today's meal removed.");
    } catch (e) {
      setMsg((e as Error).message);
    }
  }
  function setDetails(id: number, details: PlaceOut["details"]) {
    setData((d) => (d ? { ...d, places: d.places.map((p) => (p.id === id ? { ...p, details } : p)) } : d));
  }

  const shown = useMemo(() => {
    if (!data) return [];
    return data.places
      .map((p) => ({ p, state: openState(p.details?.hours ?? null, now) }))
      .filter(({ p, state }) => {
        if (filters.favs && !data.prefs.favs.includes(p.id)) return false;
        if (filters.veg && !p.services.includes(1)) return false;
        if (filters.cheap && p.supplement > 2) return false;
        if (filters.open && !state.open) return false;
        return true;
      });
  }, [data, filters, now]);

  if (!data)
    return (
      <div className="single meals">
        <section className="card">
          <h2>Student meals</h2>
          <p className={err ? "err" : "muted"}>{err || "Finding restaurants that take student vouchers…"}</p>
        </section>
      </div>
    );

  const m = data.month;
  // One subsidised meal a day, every day of the month; days gone by don't carry over.
  const left = Math.max(0, m.days - localParts(now).d + 1 - (data.today ? 1 : 0));
  const favs = new Set(data.prefs.favs);
  const filterChips: [keyof typeof filters, string][] = [
    ["open", "Open now"],
    ["veg", "Vegetarian"],
    ["cheap", "Up to 2 €"],
    ["favs", `Favourites · ${data.prefs.favs.length}`],
  ];
  return (
    <div className="single meals">
      <section className="card ml-month">
        <h2>
          {MONTHS[Number(m.key.slice(5)) - 1]} · {m.count} {m.count === 1 ? "meal" : "meals"} on vouchers
        </h2>
        <p className="ml-sums">
          <span>
            <b>{m.paid.toFixed(2)} €</b> <small className="muted">you paid</small>
          </span>
          <span>
            <b>{m.subsidy.toFixed(2)} €</b> <small className="muted">the subsidy paid</small>
          </span>
          <span>
            <b>{left}</b> <small className="muted">more possible this month (one a day)</small>
          </span>
        </p>
        {data.today ? (
          <p className="ml-today">
            Today: <b>{data.today.name}</b> · {eur(data.today.supplement)}{" "}
            <button className="link" onClick={() => ate(null)}>
              Undo
            </button>
          </p>
        ) : (
          <p className="muted small">Tap “I ate here” on a restaurant to count today&apos;s meal.</p>
        )}
      </section>

      <section className="card">
        <div className="ml-head">
          <h2>{data.where.label ? `Restaurants ${data.where.label}` : "Where are you eating?"}</h2>
          <label className="ml-where">
            <select aria-label="Town" value={city ?? ""} onChange={(e) => setCity(e.target.value || null)}>
              <option value="">{here || data.where.at ? "Near me" : "Pick a town…"}</option>
              {data.cities.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name} ({c.count})
                </option>
              ))}
            </select>
          </label>
        </div>
        {!data.where.at && city === null && (
          <p className="muted">Allow location in the browser, or pick a town, to see the restaurants near you.</p>
        )}
        <div className="chips" role="group" aria-label="Filters">
          {filterChips.map(([k, label]) => (
            <button
              key={k}
              className={`chip${filters[k] ? " on" : ""}`}
              aria-pressed={filters[k]}
              onClick={() => setFilters((f) => ({ ...f, [k]: !f[k] }))}
            >
              {label}
            </button>
          ))}
        </div>
        {(data.error || data.stale) && (
          <p className="muted small">{data.error || "studentska-prehrana.si didn't answer, so this is the last list read."}</p>
        )}
        {msg && (
          <p className="ml-msg" role="status">
            {msg}
          </p>
        )}
        {busy && <p className="muted small">Updating…</p>}
        {!busy && filling && <p className="muted small">Reading opening hours and menus…</p>}
        <ul className="list ml-list">
          {shown.map(({ p, state }) => (
            <PlaceRow
              key={p.id}
              p={p}
              state={state}
              fav={favs.has(p.id)}
              open={openId === p.id}
              avoid={data.avoid}
              ateHere={data.today?.placeId === p.id}
              onOpen={() => setOpenId(openId === p.id ? null : p.id)}
              onFav={() => setPrefs({ favs: favs.has(p.id) ? data.prefs.favs.filter((f) => f !== p.id) : [...data.prefs.favs, p.id] })}
              onAte={() => ate(p)}
              onDetails={(d) => setDetails(p.id, d)}
            />
          ))}
        </ul>
        {!shown.length && (data.where.at || city !== null) && (
          <p className="muted">{data.places.length ? "Nothing matches these filters." : "No restaurants with student vouchers within 30 km."}</p>
        )}
        <label className="ml-card-set">
          <input type="checkbox" checked={data.prefs.card} onChange={(e) => setPrefs({ card: e.target.checked })} />
          <span>Show the nearest open ones on Today</span>
        </label>
        <p className="muted small">
          From{" "}
          <a href="https://www.studentska-prehrana.si/sl/restaurant" target="_blank" rel="noopener noreferrer">
            studentska-prehrana.si
          </a>
          . Distances are in a straight line. Menus are what the restaurant entered for today.
        </p>
      </section>
    </div>
  );
}

function PlaceRow(props: {
  p: PlaceOut;
  state: OpenState;
  fav: boolean;
  open: boolean;
  avoid: string;
  ateHere: boolean;
  onOpen: () => void;
  onFav: () => void;
  onAte: () => void;
  onDetails: (d: PlaceOut["details"]) => void;
}) {
  const { p, state, open } = props;
  const [err, setErr] = useState("");
  const d = p.details;
  useEffect(() => {
    if (!open || d) return;
    send("GET", `/api/meals?id=${p.id}`)
      .then((j) => props.onDetails(j.details))
      .catch((e) => setErr(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, d, p.id]);
  const services = p.services.filter((s) => SERVICES[s]).map((s) => SERVICES[s]);
  return (
    <li className={`ml-row${open ? " open" : ""}`}>
      <div className="ml-top">
        <button className="ml-sum as-link" onClick={props.onOpen} aria-expanded={open}>
          <span className={`ml-pay${p.supplement === 0 ? " free" : ""}`}>
            <b>{eur(p.supplement)}</b>
            <small>you pay</small>
          </span>
          <span className="ml-t">
            <b>{p.name}</b>
            <small className="muted">
              {p.km !== null ? `${fmtKm(p.km)} · ` : ""}
              {p.address}
            </small>
            <small className={state.open ? "ml-open" : state.open === false ? "ml-closed" : "muted"}>{state.text}</small>
          </span>
        </button>
        <button className={`ml-fav${props.fav ? " on" : ""}`} aria-pressed={props.fav} aria-label={props.fav ? "Remove from favourites" : "Add to favourites"} onClick={props.onFav}>
          {props.fav ? "★" : "☆"}
        </button>
      </div>
      {open && (
        <div className="ml-body">
          {services.length > 0 && (
            <div className="ml-tags">
              {services.map((s) => (
                <span key={s} className="ml-tag">
                  {s}
                </span>
              ))}
            </div>
          )}
          {!d ? (
            <p className={err ? "err" : "muted"}>{err || "Reading today's menu…"}</p>
          ) : d.menu.length ? (
            <Menu menu={d.menu} avoid={props.avoid} />
          ) : (
            <p className="muted">{d.noMenu ? "This restaurant hasn't entered any menus." : "No menu for today."}</p>
          )}
          <p className="small muted">
            Meal {p.price.toFixed(2)} € · subsidy {Math.max(0, p.price - p.supplement).toFixed(2)} € · you pay {eur(p.supplement)}
          </p>
          <div className="row-btns">
            <button className="btn" onClick={props.onAte} disabled={props.ateHere}>
              {props.ateHere ? "Today's meal ✓" : "I ate here today"}
            </button>
            <a className="btn ghost" href={maps(p)} target="_blank" rel="noopener noreferrer">
              Directions ↗
            </a>
            {d?.phone && (
              <a className="btn ghost" href={`tel:${d.phone.replace(/[^\d+]/g, "")}`}>
                Call
              </a>
            )}
            <a className="btn ghost" href={pageUrl(p.id)} target="_blank" rel="noopener noreferrer">
              Page ↗
            </a>
          </div>
        </div>
      )}
    </li>
  );
}

function Menu({ menu, avoid }: { menu: Dish[]; avoid: string }) {
  return (
    <ol className="ml-menu">
      {menu.map((x, i) => {
        const parts = [
          x.soup && `Soup: ${x.soup}`,
          x.salad && `Salad: ${x.salad}`,
          x.dessert && `Dessert: ${x.dessert}`,
          ...x.extra,
        ].filter((s): s is string => Boolean(s));
        const warn = avoidedIn([x.name, ...parts], avoid);
        return (
          <li key={i}>
            <b>{x.name}</b>
            {x.tags.length > 0 && <span className="ml-dtags">{x.tags.join(" · ")}</span>}
            {parts.length > 0 && <small className="muted">{parts.join(" · ")}</small>}
            {warn.length > 0 && <small className="rc-warn">has {warn.map((w) => w.food).join(", ")}</small>}
          </li>
        );
      })}
    </ol>
  );
}

/** Today: the nearest restaurants open now, when the user turned the card on. */
export function MealsCard({ onMore }: { onMore: () => void }) {
  const here = useHere();
  const now = useNow();
  const [data, setData] = useState<Data | { card: false } | null>(null);
  const hereKey = here ? `${here.at[0].toFixed(2)},${here.at[1].toFixed(2)}` : "";
  useEffect(() => {
    const t = setTimeout(() => {
      send("GET", query(here, null, "card=1"))
        .then(setData)
        .catch(() => setData({ card: false }));
    }, 800);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hereKey]);
  if (!data || !data.card || !("places" in data) || !data.where.at) return null;
  const open = data.places
    .map((p) => ({ p, state: openState(p.details?.hours ?? null, now) }))
    .filter((x) => x.state.open)
    .slice(0, 3);
  return (
    <section className="card ml-cardt">
      <h2>Student meals {data.where.label}</h2>
      {data.today && (
        <p className="small">
          Today: <b>{data.today.name}</b> ✓
        </p>
      )}
      {open.length ? (
        <ul className="list">
          {open.map(({ p, state }) => (
            <li key={p.id} className="ml-mini">
              <span>
                <b>{p.name}</b>
                <small className="muted">
                  {p.km !== null ? `${fmtKm(p.km)} · ` : ""}
                  {state.text}
                </small>
              </span>
              <b className="ml-mini-pay">{eur(p.supplement)}</b>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">Nothing near you is open right now.</p>
      )}
      <button className="link" onClick={onMore}>
        Menus and more →
      </button>
    </section>
  );
}
