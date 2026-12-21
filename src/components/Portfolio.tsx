"use client";

import { useEffect, useState } from "react";
import type { Portfolio as P, Position } from "@/lib/portfolio";
import { COMMODITIES, TROY_OUNCE_G, commodity } from "@/lib/commodities";
import Seg from "./Seg";

async function call<T>(
  url: string,
  method = "GET",
  data?: unknown,
): Promise<T> {
  const r = await fetch(url, {
    method,
    headers: data ? { "Content-Type": "application/json" } : undefined,
    body: data ? JSON.stringify(data) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "Something went wrong.");
  return j as T;
}

// Cents everywhere (the user asked for exact values, not rounded euros).
const eur = (v: number, d = 2) =>
  `${v.toLocaleString("en-GB", { minimumFractionDigits: d, maximumFractionDigits: d })} €`;
const signed = (v: number, d = 2) =>
  `${v >= 0 ? "+" : "−"}${eur(Math.abs(v), d)}`;
const pc = (v: number) =>
  `${v >= 0 ? "+" : "−"}${Math.abs(v * 100).toFixed(2)} %`;
const tone = (v: number | null) =>
  v == null || Math.abs(v) < 0.0005 ? "" : v > 0 ? "up" : "down";
/** Bold name of a holding: its ticker, but the name for a commodity ("Gold", not "GC=F"). */
const title = (r: { symbol: string | null; name: string }) =>
  r.symbol && !r.symbol.endsWith("=F") ? r.symbol : r.name.split(" · ")[0];

/** Prices with cents, and 4 decimals below 10 (e.g. a coin or a currency). */
const price = (v: number) => {
  const d = Math.abs(v) < 10 ? 4 : 2;
  return v.toLocaleString("en-GB", {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  });
};
const qty = (v: number) =>
  v.toLocaleString("en-GB", { maximumFractionDigits: 4 });

// Validated categorical palette (fixed order, never cycled); light / dark steps.
const SERIES = [
  ["#257de0", "#338ced"],
  ["#f47230", "#e76624"],
  ["#00b894", "#00a888"],
  ["#f2a600", "#d28e05"],
  ["#5c6bc0", "#7986cb"],
  ["#008a17", "#0aac23"],
  ["#6a4ce2", "#9887ef"],
  ["#ec4647", "#eb6263"],
];
const color = (i: number) =>
  i < SERIES.length
    ? `light-dark(${SERIES[i][0]}, ${SERIES[i][1]})`
    : "light-dark(#b9bdc6, #555a66)";

/** Allocation: one stacked bar, biggest first; past 8 holdings the rest fold into "Other". */
function Allocation({ rows }: { rows: Position[] }) {
  const priced = rows.filter((r) => r.weight > 0);
  const top = priced.slice(0, SERIES.length);
  const rest = priced.slice(SERIES.length);
  const parts = [
    ...top.map((r, i) => ({
      key: r.id,
      label: title(r),
      w: r.weight,
      v: r.valueEur ?? 0,
      c: color(i),
    })),
    ...(rest.length
      ? [
          {
            key: "other",
            label: `Other (${rest.length})`,
            w: rest.reduce((s, r) => s + r.weight, 0),
            v: rest.reduce((s, r) => s + (r.valueEur ?? 0), 0),
            c: color(99),
          },
        ]
      : []),
  ];
  if (!parts.length) return null;
  return (
    <figure className="pf-alloc" aria-label="Allocation">
      <div className="pf-bar">
        {parts.map((p) => (
          <span
            key={p.key}
            style={{ flexGrow: p.w, background: p.c }}
            title={`${p.label}: ${(p.w * 100).toFixed(1)} % · ${eur(p.v)}`}
          />
        ))}
      </div>
      <figcaption className="pf-legend">
        {parts.map((p) => (
          <span key={p.key}>
            <i style={{ background: p.c }} />
            {p.label} <b>{(p.w * 100).toFixed(1)} %</b>
          </span>
        ))}
      </figcaption>
    </figure>
  );
}

type Found = { symbol: string; name: string; exchange: string; type: string };

function AddHolding({ onDone }: { onDone: (p: P) => void }) {
  const [mode, setMode] = useState<"symbol" | "commodity" | "value">("symbol");
  const [com, setCom] = useState("GC=F");
  const [grams, setGrams] = useState(true);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Found[]>([]);
  const [pick, setPick] = useState<Found | null>(null);
  const [quantity, setQuantity] = useState("");
  const [cost, setCost] = useState("");
  const [name, setName] = useState("");
  const [value, setValue] = useState("");
  const [invested, setInvested] = useState("");
  const [msg, setMsg] = useState("");
  const numOf = (s: string) =>
    s.trim() === "" ? undefined : Number(s.replace(",", "."));

  useEffect(() => {
    if (mode !== "symbol" || pick || q.trim().length < 2) return setFound([]);
    const t = setTimeout(() => {
      call<Found[]>(`/api/markets/search?q=${encodeURIComponent(q.trim())}`)
        .then(setFound)
        .catch(() => setFound([]));
    }, 300);
    return () => clearTimeout(t);
  }, [q, mode, pick]);

  const c = commodity(com);
  async function save() {
    try {
      const n = numOf(quantity);
      const inGrams = c?.metal && grams;
      const data =
        mode === "commodity"
          ? {
              symbol: com,
              // Metals are priced per troy ounce; grams are converted, the name keeps what was entered.
              name: inGrams && n ? `${c?.name} · ${n} g` : c?.name,
              quantity: inGrams && n ? n / TROY_OUNCE_G : n,
              invested: numOf(invested),
            }
          : mode === "symbol"
            ? {
                symbol: pick?.symbol ?? q.trim(),
                name: pick?.name,
                quantity: numOf(quantity),
                cost: numOf(cost),
                invested: numOf(invested),
              }
            : { name, value: numOf(value), invested: numOf(invested) };
      onDone(await call<P>("/api/portfolio", "POST", data));
      setQ("");
      setPick(null);
      setQuantity("");
      setCost("");
      setName("");
      setValue("");
      setInvested("");
      setMsg("Added.");
    } catch (e) {
      setMsg((e as Error).message);
    }
  }

  return (
    <div className="tr-set pf-add">
      <Seg value={mode} role="tablist" aria-label="Kind of holding">
        <button
          role="tab"
          aria-selected={mode === "symbol"}
          className={mode === "symbol" ? "on" : ""}
          onClick={() => setMode("symbol")}
        >
          Stock, ETF or coin
        </button>
        <button
          role="tab"
          aria-selected={mode === "commodity"}
          className={mode === "commodity" ? "on" : ""}
          onClick={() => setMode("commodity")}
        >
          Commodity
        </button>
        <button
          role="tab"
          aria-selected={mode === "value"}
          className={mode === "value" ? "on" : ""}
          onClick={() => setMode("value")}
        >
          Other (value only)
        </button>
      </Seg>
      {mode === "symbol" ? (
        <>
          <label>
            Find it
            <input
              value={pick ? `${pick.name} (${pick.symbol})` : q}
              onChange={(e) => {
                setPick(null);
                setQ(e.target.value);
              }}
              placeholder="e.g. VWCE, Apple, Bitcoin"
            />
          </label>
          {found.length > 0 && (
            <ul className="list found">
              {found.map((f) => (
                <li key={f.symbol}>
                  <button className="what as-link" onClick={() => setPick(f)}>
                    {f.name}
                    <small>
                      {" "}
                      {f.symbol} · {f.exchange} · {f.type.toLowerCase()}
                    </small>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="pf-nums">
            <label>
              Units
              <input
                inputMode="decimal"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                placeholder="e.g. 12.5"
              />
            </label>
            <label>
              Avg. buy price{" "}
              <small className="muted">optional, in its currency</small>
              <input
                inputMode="decimal"
                value={cost}
                onChange={(e) => setCost(e.target.value)}
              />
            </label>
          </div>
        </>
      ) : mode === "commodity" ? (
        <>
          <div className="chips" role="group" aria-label="Commodity">
            {COMMODITIES.map((x) => (
              <button
                key={x.symbol}
                className={`chip ${com === x.symbol ? "on" : ""}`}
                aria-pressed={com === x.symbol}
                onClick={() => setCom(x.symbol)}
              >
                {x.name}
              </button>
            ))}
          </div>
          <div className="pf-nums">
            <label>
              Amount{" "}
              <small className="muted">
                {c?.metal
                  ? grams
                    ? "grams"
                    : "troy ounces"
                  : `in ${c?.unit}s`}
              </small>
              <input
                inputMode="decimal"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                placeholder={c?.metal ? (grams ? "e.g. 50" : "e.g. 1.5") : ""}
              />
            </label>
            {c?.metal && (
              <label className="pf-unit">
                <input
                  type="checkbox"
                  checked={grams}
                  onChange={(e) => setGrams(e.target.checked)}
                />{" "}
                Enter in grams
              </label>
            )}
          </div>
          <p className="small muted">
            Valued at the {c?.name.toLowerCase()} futures price per {c?.unit} (
            {com}), converted to EUR. Physical coins and bars sell a little
            above or below it.
          </p>
        </>
      ) : (
        <div className="pf-nums">
          <label>
            Name
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Savings account"
              maxLength={80}
            />
          </label>
          <label>
            Value in EUR
            <input
              inputMode="decimal"
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          </label>
        </div>
      )}
      <label>
        Invested in total, EUR{" "}
        <small className="muted">optional, for gain/loss</small>
        <input
          inputMode="decimal"
          value={invested}
          onChange={(e) => setInvested(e.target.value)}
        />
      </label>
      <div className="row-btns">
        <button className="btn" onClick={save}>
          Add holding
        </button>
        {msg && (
          <span className="small" role="status">
            {msg}
          </span>
        )}
      </div>
    </div>
  );
}

/** Finance tab: the user's portfolio, from the financial plan and/or entered by hand, valued live in EUR. */
export default function Portfolio() {
  const [p, setP] = useState<P | null>(null);
  const [err, setErr] = useState("");
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    call<P>("/api/portfolio")
      .then(setP)
      .catch((e) => setErr((e as Error).message));
  }, []);

  const remove = (id: string) =>
    call<P>(`/api/portfolio?id=${id}`, "DELETE")
      .then(setP)
      .catch((e) => setErr((e as Error).message));

  const empty = p && p.positions.length === 0;
  return (
    <section className="card pf">
      <div className="head">
        <h2>Portfolio</h2>
        <button
          className="btn ghost"
          onClick={() => setAdding((a) => !a)}
          aria-expanded={adding}
        >
          {adding ? "Close" : "+ Holding"}
        </button>
      </div>
      {err && <p className="err small">{err}</p>}
      {!p && !err && <p className="muted">Loading portfolio…</p>}
      {empty && !adding && (
        <p className="muted small">
          Add your holdings here, or put a table with Ticker and Quantity
          columns (or Name and Value) in your financial plan below and it is
          read from there.
        </p>
      )}
      {adding && <AddHolding onDone={setP} />}
      {p && p.positions.length > 0 && (
        <>
          <div className="pf-top">
            <div>
              <small className="muted">Value</small>
              <b className="pf-total">{eur(p.totalEur)}</b>
            </div>
            <div>
              <small className="muted">Today</small>
              <b className={tone(p.dayEur)}>
                {signed(p.dayEur)}
                {p.dayPct != null ? <small> {pc(p.dayPct)}</small> : null}
              </b>
            </div>
            {p.plEur != null && (
              <div>
                <small className="muted">Gain / loss</small>
                <b className={tone(p.plEur)}>
                  {signed(p.plEur)}
                  {p.plPct != null ? <small> {pc(p.plPct)}</small> : null}
                </b>
              </div>
            )}
          </div>
          <Allocation rows={p.positions} />
          <div className="pf-table-wrap">
            <table className="pf-table">
              <thead>
                <tr>
                  <th>Holding</th>
                  <th className="num">Units</th>
                  <th className="num">Price</th>
                  <th className="num">Value</th>
                  <th className="num">Today</th>
                  <th className="num">Gain</th>
                  <th aria-label="Remove" />
                </tr>
              </thead>
              <tbody>
                {p.positions.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <b>{title(r)}</b>
                      <small className="muted">
                        {r.symbol?.endsWith("=F")
                          ? [r.name.split(" · ")[1], `${r.symbol} futures`]
                              .filter(Boolean)
                              .join(" · ")
                          : r.symbol
                            ? r.name
                            : r.source === "plan"
                              ? "value from plan"
                              : "value entered"}
                      </small>
                    </td>
                    <td className="num">
                      {r.quantity != null ? qty(r.quantity) : "–"}
                    </td>
                    <td className="num">
                      {r.price != null
                        ? `${price(r.price)} ${r.currency}`
                        : "–"}
                    </td>
                    <td className="num">
                      <b>{r.valueEur != null ? eur(r.valueEur) : "–"}</b>
                      <small className="muted">
                        {r.weight ? `${(r.weight * 100).toFixed(1)} %` : ""}
                      </small>
                    </td>
                    <td className={`num ${tone(r.dayPct)}`}>
                      {r.dayPct != null ? pc(r.dayPct) : "–"}
                    </td>
                    <td className={`num ${tone(r.plEur)}`}>
                      {r.plEur != null ? signed(r.plEur) : "–"}
                      {r.plPct != null ? <small>{pc(r.plPct)}</small> : null}
                    </td>
                    <td>
                      {r.source === "manual" ? (
                        <button
                          className="x"
                          aria-label={`Remove ${r.name}`}
                          onClick={() => remove(r.id)}
                        >
                          ×
                        </button>
                      ) : (
                        <small
                          className="muted"
                          title={`From your financial plan, sheet "${r.sheet}"`}
                        >
                          plan
                        </small>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="small muted">
            Prices from Yahoo Finance in EUR (other currencies converted at
            today&apos;s rate), may be delayed.
            {p.planSheet
              ? ` Holdings marked "plan" come from the sheet "${p.planSheet}" of your financial plan.`
              : ""}
            {p.missing.length
              ? ` No price right now for ${p.missing.join(", ")}.`
              : ""}{" "}
            Not investment advice.
          </p>
        </>
      )}
    </section>
  );
}
