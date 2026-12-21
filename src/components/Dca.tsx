"use client";

import { useEffect, useState } from "react";
import type { DcaView } from "@/lib/dcaDb";
import { daysUntil, shortDate } from "@/lib/study";

type Found = { symbol: string; name: string; exchange: string; type: string };
type Data = { plans: DcaView[] };

async function call<T>(url: string, method = "GET", data?: unknown): Promise<T> {
  const r = await fetch(url, {
    method,
    headers: data ? { "Content-Type": "application/json" } : undefined,
    body: data ? JSON.stringify(data) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "Something went wrong.");
  return j as T;
}

const eur = (v: number, d = 2) => `${v.toLocaleString("en-GB", { minimumFractionDigits: d, maximumFractionDigits: d })} €`;
const units = (v: number) => v.toLocaleString("en-GB", { maximumFractionDigits: 4 });
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthName = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]}${m.slice(0, 4) === String(new Date().getFullYear()) ? "" : ` ${m.slice(0, 4)}`}`;
const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;
const todayHere = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Ljubljana" }).format(new Date());

/** Monthly ETF buys (cost averaging): a reminder on the day with today's price, and a log of what was bought. */
export default function Dca() {
  const [plans, setPlans] = useState<DcaView[] | null>(null);
  const [err, setErr] = useState("");
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    call<Data>("/api/dca")
      .then((d) => setPlans(d.plans))
      .catch((e) => setErr((e as Error).message));
  }, []);

  /** Runs a change; the error text, or "" when it worked. */
  const run = async (url: string, method: string, data?: unknown) => {
    try {
      setPlans((await call<Data>(url, method, data)).plans);
      setErr("");
      return "";
    } catch (e) {
      return (e as Error).message;
    }
  };

  return (
    <section className="card dca">
      <div className="head">
        <h2>Monthly buys</h2>
        <button className="btn ghost" onClick={() => setAdding((a) => !a)} aria-expanded={adding}>
          {adding ? "Close" : "+ Plan"}
        </button>
      </div>
      {err && <p className="err small">{err}</p>}
      {!plans && !err && <p className="muted">Loading…</p>}
      {plans?.length === 0 && !adding && (
        <p className="muted small">
          Put the same amount into an ETF every month? Add it here with the day you buy. That day your phone gets a reminder with today&apos;s
          price and how many units the amount buys, and here you tick the month off.
        </p>
      )}
      {adding && (
        <AddPlan
          onSave={async (d) => {
            const e = await run("/api/dca", "POST", d);
            if (!e) setAdding(false);
            return e;
          }}
        />
      )}
      {plans && plans.length > 0 && (
        <ul className="dca-list">
          {plans.map((p) => (
            <Plan key={p.id} p={p} run={run} />
          ))}
        </ul>
      )}
    </section>
  );
}

function AddPlan({ onSave }: { onSave: (d: Record<string, unknown>) => Promise<string> }) {
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Found[]>([]);
  const [pick, setPick] = useState<Found | null>(null);
  const [amount, setAmount] = useState("100");
  const [day, setDay] = useState("1");
  const [msg, setMsg] = useState("");

  useEffect(() => {
    if (pick || q.trim().length < 2) return setFound([]);
    const t = setTimeout(() => {
      call<Found[]>(`/api/markets/search?q=${encodeURIComponent(q.trim())}`)
        .then(setFound)
        .catch(() => setFound([]));
    }, 300);
    return () => clearTimeout(t);
  }, [q, pick]);

  return (
    <form
      className="tr-set dca-add"
      onSubmit={async (e) => {
        e.preventDefault();
        setMsg(await onSave({ symbol: pick?.symbol ?? q.trim(), name: pick?.name ?? "", amount, day }));
      }}
    >
      <label>
        ETF or fund
        <input
          value={pick ? `${pick.name} (${pick.symbol})` : q}
          onChange={(e) => {
            setPick(null);
            setQ(e.target.value);
          }}
          placeholder="e.g. VWCE, S&P 500, MSCI World"
        />
      </label>
      {found.length > 0 && (
        <ul className="list found">
          {found.map((f) => (
            <li key={f.symbol}>
              <button type="button" className="what as-link" onClick={() => setPick(f)}>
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
          Every month (€)
          <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <label>
          On day
          <select value={day} onChange={(e) => setDay(e.target.value)}>
            {Array.from({ length: 28 }, (_, i) => (
              <option key={i + 1} value={i + 1}>
                {ordinal(i + 1)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="row-btns">
        <button className="btn" disabled={!pick && q.trim().length < 2}>
          Add plan
        </button>
      </div>
      {msg && <p className="err small">{msg}</p>}
    </form>
  );
}

function Plan({ p, run }: { p: DcaView; run: (url: string, method: string, data?: unknown) => Promise<string> }) {
  const [buying, setBuying] = useState(false);
  const [editing, setEditing] = useState(false);
  const [msg, setMsg] = useState("");
  const today = todayHere();
  const month = today.slice(0, 7);
  const n = daysUntil(p.next, today);
  const status = !p.active
    ? { cls: "", text: "Paused" }
    : p.doneNow
      ? { cls: "ok", text: `✓ ${monthName(month)} bought · next ${shortDate(p.next)}` }
      : p.due
        ? { cls: "due", text: p.late === 0 ? "Buy today" : `${p.late} day${p.late > 1 ? "s" : ""} late` }
        : { cls: "", text: `Next ${shortDate(p.next)} (${n === 1 ? "tomorrow" : `in ${n} days`})` };
  const gain = p.value != null && p.summary.invested > 0 ? p.value - p.summary.invested : null;
  const act = async (data: Record<string, unknown>) => setMsg(await run("/api/dca", "PATCH", { id: p.id, ...data }));

  return (
    <li className={`dca-plan${p.active ? "" : " off"}`}>
      <div className="dca-top">
        <div>
          <b>{p.name}</b>
          <small className="muted">
            {" "}
            {p.symbol} · {eur(p.amount)} on the {ordinal(p.day)}
          </small>
        </div>
        <span className={`dca-st ${status.cls}`}>{status.text}</span>
      </div>
      {p.price != null && (
        <p className="small">
          {eur(p.price)} a unit today
          {p.change != null && (
            <span className={p.change >= 0 ? "up" : "down"}>
              {" "}
              ({p.change >= 0 ? "+" : "−"}
              {Math.abs(p.change * 100).toFixed(2)} %)
            </span>
          )}
          {p.estShares != null && ` · ${eur(p.amount)} buys ≈${units(p.estShares)} units`}
        </p>
      )}
      {p.summary.months > 0 && (
        <p className="small muted">
          {p.summary.months} month{p.summary.months > 1 ? "s" : ""} · {eur(p.summary.invested)} put in
          {p.summary.shares > 0 && ` · ${units(p.summary.shares)} units`}
          {p.summary.avgPrice != null && ` · avg ${eur(p.summary.avgPrice)}`}
          {p.value != null && (
            <>
              {" "}
              · worth <b className={gain != null && gain < 0 ? "down" : "up"}>{eur(p.value)}</b>
            </>
          )}
        </p>
      )}
      {buying && (
        <BuyForm
          p={p}
          month={month}
          onSave={async (d) => {
            const e = await run("/api/dca", "PATCH", { id: p.id, done: true, month, ...d });
            if (!e) setBuying(false);
            return e;
          }}
          onClose={() => setBuying(false)}
        />
      )}
      {editing && (
        <EditPlan
          p={p}
          onSave={async (d) => {
            const e = await run("/api/dca", "PATCH", { id: p.id, ...d });
            if (!e) setEditing(false);
            return e;
          }}
        />
      )}
      <div className="row-btns">
        {p.doneNow ? (
          <button className="btn ghost" onClick={() => act({ done: false, month })}>
            Undo {monthName(month)}
          </button>
        ) : (
          !buying && (
            <button className={p.due ? "btn" : "btn ghost"} onClick={() => setBuying(true)}>
              Bought for {monthName(month)}
            </button>
          )
        )}
        <button className="btn ghost" onClick={() => setEditing((x) => !x)} aria-expanded={editing}>
          {editing ? "Close" : "Edit"}
        </button>
        <button className="btn ghost" onClick={() => act({ active: !p.active })}>
          {p.active ? "Pause" : "Resume"}
        </button>
        <button
          className="btn ghost"
          onClick={async () => {
            if (p.log.length && !window.confirm(`Delete the plan and its ${p.log.length} logged months?`)) return;
            setMsg(await run(`/api/dca?id=${p.id}`, "DELETE"));
          }}
        >
          Delete
        </button>
      </div>
      {msg && <p className="err small">{msg}</p>}
      {p.log.length > 0 && (
        <details className="dca-log">
          <summary className="small">Months bought</summary>
          <table className="pf-table">
            <thead>
              <tr>
                <th>Month</th>
                <th className="num">Put in</th>
                <th className="num">Price</th>
                <th className="num">Units</th>
                <th aria-label="Remove" />
              </tr>
            </thead>
            <tbody>
              {p.log.map((l) => (
                <tr key={l.month}>
                  <td>{monthName(l.month)}</td>
                  <td className="num">{eur(l.amount)}</td>
                  <td className="num">{l.price != null ? eur(l.price) : "—"}</td>
                  <td className="num">{l.shares != null ? units(l.shares) : "—"}</td>
                  <td className="num">
                    <button className="x" aria-label={`Remove ${monthName(l.month)}`} onClick={() => act({ done: false, month: l.month })}>
                      ×
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </li>
  );
}

function BuyForm({ p, month, onSave, onClose }: { p: DcaView; month: string; onSave: (d: Record<string, unknown>) => Promise<string>; onClose: () => void }) {
  const [amount, setAmount] = useState(String(p.amount));
  const [price, setPrice] = useState(p.price != null ? String(p.price) : "");
  const [msg, setMsg] = useState("");
  return (
    <form
      className="tr-set dca-buy"
      onSubmit={async (e) => {
        e.preventDefault();
        setMsg(await onSave({ amount, price }));
      }}
    >
      <div className="pf-nums">
        <label>
          Put in (€)
          <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <label>
          Price a unit (€) <small className="muted">what you paid</small>
          <input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="today's price" />
        </label>
      </div>
      <div className="row-btns">
        <button className="btn">Save {monthName(month)}</button>
        <button type="button" className="btn ghost" onClick={onClose}>
          Cancel
        </button>
      </div>
      {msg && <p className="err small">{msg}</p>}
    </form>
  );
}

function EditPlan({ p, onSave }: { p: DcaView; onSave: (d: Record<string, unknown>) => Promise<string> }) {
  const [amount, setAmount] = useState(String(p.amount));
  const [day, setDay] = useState(String(p.day));
  const [msg, setMsg] = useState("");
  return (
    <form
      className="tr-set dca-buy"
      onSubmit={async (e) => {
        e.preventDefault();
        setMsg(await onSave({ amount, day }));
      }}
    >
      <div className="pf-nums">
        <label>
          Every month (€)
          <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <label>
          On day
          <select value={day} onChange={(e) => setDay(e.target.value)}>
            {Array.from({ length: 28 }, (_, i) => (
              <option key={i + 1} value={i + 1}>
                {ordinal(i + 1)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="row-btns">
        <button className="btn">Save</button>
      </div>
      {msg && <p className="err small">{msg}</p>}
    </form>
  );
}
