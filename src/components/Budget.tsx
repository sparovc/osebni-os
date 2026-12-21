"use client";

import { useCallback, useEffect, useState } from "react";
import type { BudgetView, Spend } from "@/lib/budget";

type View = BudgetView & {
  own: { limit: number | null; limits: Record<string, number> | null };
  limitSheet: string | null;
  planCategories: string[];
  balance: {
    sheet: string;
    start: number | null;
    current: number | null;
    /** current worked out as start + this month's income − spending */
    worked: boolean;
    /** the plan's own forecast for the end of the month */
    forecast: number | null;
    accounts: { name: string; start: number | null; current: number | null }[];
  } | null;
};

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
  if (r.status === 401) location.href = "/login";
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "Something went wrong.");
  return j as T;
}

const eur = (v: number) =>
  `${v.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
const monthName = (m: string) =>
  new Intl.DateTimeFormat("en-GB", { month: "long" }).format(
    new Date(`${m}-15T12:00:00Z`),
  );
const shiftMonth = (m: string, by: number) => {
  const d = new Date(`${m}-15T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + by);
  return d.toISOString().slice(0, 7);
};
const dayFmt = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
});
const COMMON = ["Food", "Transport", "Going out", "Shopping", "Bills", "Study"];

/** Spent vs limit as a bar: plain while there is room, warning colour from 85 %, red over the limit. */
function Meter({
  spent,
  limit,
  small,
}: {
  spent: number;
  limit: number | null;
  small?: boolean;
}) {
  if (!limit) return null;
  const share = Math.min(1, spent / limit);
  const over = spent > limit;
  const near = !over && share >= 0.85;
  return (
    <div
      className={`bd-bar ${small ? "small" : ""} ${over ? "over" : near ? "near" : ""}`}
      role="meter"
      aria-valuemin={0}
      aria-valuemax={limit}
      aria-valuenow={spent}
      aria-label={`Spent ${eur(spent)} of ${eur(limit)}`}
    >
      <i style={{ width: `${share * 100}%` }} />
    </div>
  );
}

function AddExpense({
  cats,
  onDone,
  month,
}: {
  cats: string[];
  onDone: (v: View) => void;
  month: string;
}) {
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState("");
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const today = new Date().toLocaleDateString("en-CA");
  const [day, setDay] = useState(
    today.startsWith(month) ? today : `${month}-01`,
  );
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      onDone(
        await call<View>("/api/budget", "POST", {
          amount,
          category,
          note,
          day,
        }),
      );
      setAmount("");
      setNote("");
      setMsg("Added.");
    } catch (err) {
      setMsg((err as Error).message);
    }
    setBusy(false);
  }
  const options = [...new Set([...cats, ...COMMON])];
  return (
    <form className="bd-add" onSubmit={save}>
      <label>
        Amount, EUR
        <input
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder="e.g. 14.50"
          required
        />
      </label>
      <label>
        Category
        <input
          list="bd-cats"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          placeholder="e.g. Food"
          maxLength={40}
        />
        <datalist id="bd-cats">
          {options.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </label>
      <label>
        What for
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="e.g. Pizza (optional)"
          maxLength={80}
        />
      </label>
      <label>
        Day
        <input
          type="date"
          value={day}
          onChange={(e) => setDay(e.target.value)}
        />
      </label>
      <div className="row-btns">
        <button className="btn" disabled={busy}>
          Add expense
        </button>
        {msg && (
          <span className="small" role="status">
            {msg}
          </span>
        )}
      </div>
    </form>
  );
}

function Limits({ v, onDone }: { v: View; onDone: (v: View) => void }) {
  const [limit, setLimit] = useState(v.own.limit?.toString() ?? "");
  const [rows, setRows] = useState<[string, string][]>(
    Object.entries(v.own.limits ?? {}).map(([k, n]) => [k, String(n)]),
  );
  const [msg, setMsg] = useState("");
  async function save() {
    try {
      onDone(
        await call<View>("/api/budget", "PUT", {
          limit: limit.trim() || null,
          limits: Object.fromEntries(
            rows.filter(([k, n]) => k.trim() && n.trim()),
          ),
        }),
      );
      setMsg("Saved.");
    } catch (e) {
      setMsg((e as Error).message);
    }
  }
  return (
    <details className="bd-set">
      <summary>Set the budget</summary>
      <label>
        Monthly budget, EUR{" "}
        <small className="muted">
          {v.limitSheet
            ? `empty = the total of the sheet "${v.limitSheet}"`
            : "empty = the total of the categories below"}
        </small>
        <input
          inputMode="decimal"
          value={limit}
          onChange={(e) => setLimit(e.target.value)}
          placeholder="e.g. 420"
        />
      </label>
      <p className="small muted">
        Limits per category (optional)
        {v.limitSheet && !rows.length
          ? `; now taken from the sheet "${v.limitSheet}" of your plan`
          : ""}
        :
      </p>
      {rows.map(([k, n], i) => (
        <div className="bd-lim" key={i}>
          <input
            value={k}
            onChange={(e) =>
              setRows(
                rows.map((r, j) => (j === i ? [e.target.value, r[1]] : r)),
              )
            }
            placeholder="Category"
            aria-label="Category"
            maxLength={40}
          />
          <input
            inputMode="decimal"
            value={n}
            onChange={(e) =>
              setRows(
                rows.map((r, j) => (j === i ? [r[0], e.target.value] : r)),
              )
            }
            placeholder="EUR"
            aria-label={`Limit for ${k || "category"}`}
          />
          <button
            type="button"
            className="x"
            aria-label={`Remove ${k || "row"}`}
            onClick={() => setRows(rows.filter((_, j) => j !== i))}
          >
            ×
          </button>
        </div>
      ))}
      <div className="row-btns">
        <button
          type="button"
          className="btn ghost"
          onClick={() => setRows([...rows, ["", ""]])}
          disabled={rows.length >= 30}
        >
          + Category
        </button>
        <button type="button" className="btn" onClick={save}>
          Save
        </button>
        {msg && (
          <span className="small" role="status">
            {msg}
          </span>
        )}
      </div>
    </details>
  );
}

/**
 * Monthly budget: what is left of the limit, per day, by category. Spending comes from the financial plan's
 * transactions and from expenses added here. compact: the small card on Today.
 */
export default function Budget({
  compact = false,
  onMore,
}: {
  compact?: boolean;
  onMore?: () => void;
}) {
  const [v, setV] = useState<View | null>(null);
  const [err, setErr] = useState("");
  const [month, setMonth] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const load = useCallback(
    (m?: string | null) =>
      call<View>(`/api/budget${m ? `?month=${m}` : ""}`)
        .then((x) => {
          setV(x);
          setErr("");
        })
        .catch((e) => setErr((e as Error).message)),
    [],
  );
  useEffect(() => {
    load(month);
  }, [load, month]);

  const remove = (s: Spend) =>
    call<View>(`/api/budget?id=${s.id}`, "DELETE")
      .then(setV)
      .catch((e) => setErr((e as Error).message));

  if (!v)
    return (
      <section className={`card bd ${compact ? "compact" : ""}`}>
        <h2>Budget</h2>
        <p className="muted small">{err || "Loading…"}</p>
      </section>
    );

  const over = v.left !== null && v.left < 0;
  const head = (
    <div className="head">
      <h2>Budget · {monthName(v.month)}</h2>
      {!compact && (
        <div className="bd-nav">
          <button
            className="chip"
            onClick={() => setMonth(shiftMonth(v.month, -1))}
            aria-label="Previous month"
          >
            ‹
          </button>
          <button
            className="chip"
            onClick={() => setMonth(shiftMonth(v.month, 1))}
            aria-label="Next month"
          >
            ›
          </button>
        </div>
      )}
    </div>
  );
  const figure =
    v.limit !== null ? (
      <div className="bd-fig">
        <b className={over ? "down" : ""}>{eur(over ? -v.left! : v.left!)}</b>
        <span className="muted">
          {over ? (
            <>
              <span aria-hidden>⚠ </span>over the budget of {eur(v.limit)}
            </>
          ) : v.limitSource === "income" ? (
            `left of ${eur(v.limit)} (income − savings)`
          ) : (
            `left of ${eur(v.limit)}`
          )}
        </span>
      </div>
    ) : (
      <div className="bd-fig">
        <b>{eur(v.spent)}</b>
        <span className="muted">spent this month</span>
      </div>
    );
  const perDay =
    v.perDay !== null && v.daysLeft > 0 && !over ? (
      <p className="small muted">
        About {eur(v.perDay)} a day for the{" "}
        {v.daysLeft === 1 ? "last day" : `next ${v.daysLeft} days`} · spent{" "}
        {eur(v.spent)}
      </p>
    ) : v.limit !== null ? (
      <p className="small muted">Spent {eur(v.spent)}</p>
    ) : null;
  // The account at the start of the month and now, as the plan states it.
  const bal = v.balance;
  const balance =
    bal && (bal.start !== null || bal.current !== null) ? (
      <dl className="bd-bal" aria-label="Balance">
        {bal.start !== null && (
          <div>
            <dt>Start of month</dt>
            <dd>{eur(bal.start)}</dd>
          </div>
        )}
        {bal.current !== null && (
          <div>
            <dt>Now{bal.worked ? " (worked out)" : ""}</dt>
            <dd>
              {eur(bal.current)}
              {bal.start !== null && (
                <small
                  className={
                    bal.current - bal.start < 0
                      ? "down"
                      : bal.current - bal.start > 0
                        ? "up"
                        : ""
                  }
                >
                  {" "}
                  {bal.current - bal.start >= 0 ? "+" : "−"}
                  {eur(Math.abs(bal.current - bal.start))}
                </small>
              )}
            </dd>
          </div>
        )}
        {bal.forecast != null && (
          <div>
            <dt>End of month (plan)</dt>
            <dd>{eur(bal.forecast)}</dd>
          </div>
        )}
      </dl>
    ) : null;
  // Each account, as the plan's "Stanje po računih" table states it.
  const accounts =
    bal && bal.accounts?.length ? (
      <table className="bd-acc" aria-label="Accounts">
        <thead>
          <tr>
            <th>Account</th>
            <th>Start</th>
            <th>Now</th>
          </tr>
        </thead>
        <tbody>
          {bal.accounts.map((a) => (
            <tr key={a.name}>
              <td>{a.name}</td>
              <td>{a.start !== null ? eur(a.start) : "–"}</td>
              <td>
                {a.current !== null ? eur(a.current) : "–"}
                {a.start !== null && a.current !== null && a.current !== a.start && (
                  <small className={a.current < a.start ? "down" : "up"}>
                    {" "}
                    {a.current > a.start ? "+" : "−"}
                    {eur(Math.abs(a.current - a.start))}
                  </small>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    ) : null;

  // Money in, money out and money moved to savings are three different things.
  const flow =
    v.income > 0 || v.transfers > 0 ? (
      <dl className="bd-flow" aria-label="This month">
        <div>
          <dt>Income</dt>
          <dd className="up">+{eur(v.income)}</dd>
        </div>
        <div>
          <dt>Spent</dt>
          <dd>−{eur(v.spent)}</dd>
        </div>
        <div>
          <dt>Net</dt>
          <dd className={v.income - v.spent < 0 ? "down" : "up"}>
            {v.income - v.spent >= 0 ? "+" : "−"}
            {eur(Math.abs(v.income - v.spent))}
            {v.income > 0 && v.income - v.spent > 0 && (
              <small>{Math.round(((v.income - v.spent) / v.income) * 1000) / 10}% of income kept</small>
            )}
          </dd>
        </div>
        {v.transfers > 0 && (
          <div>
            <dt>Moved to savings</dt>
            <dd>{eur(v.transfers)}</dd>
          </div>
        )}
      </dl>
    ) : null;

  if (compact)
    return (
      <section className="card bd compact">
        {head}
        {figure}
        <Meter spent={v.spent} limit={v.limit} />
        {perDay}
        {v.limit === null && (
          <p className="small muted">
            Set a monthly budget on the Finance tab.
          </p>
        )}
        {adding && (
          <AddExpense
            cats={v.planCategories}
            month={v.month}
            onDone={(x) => {
              setV(x);
              setAdding(false);
            }}
          />
        )}
        <div className="row-btns">
          <button className="btn ghost" onClick={() => setAdding(!adding)}>
            {adding ? "Close" : "+ Expense"}
          </button>
          {onMore && (
            <button className="link" onClick={onMore}>
              Details →
            </button>
          )}
        </div>
      </section>
    );

  return (
    <section className="card bd">
      {head}
      {err && <p className="err small">{err}</p>}
      <div className="bd-top">
        <div>
          {figure}
          <Meter spent={v.spent} limit={v.limit} />
          {perDay}
        </div>
      </div>
      {balance}
      {accounts}
      {flow}
      {v.categories.length > 0 && (
        <ul className="bd-cats" aria-label="By category">
          {v.categories.map((c) => (
            <li key={c.name}>
              <span className="bd-cat">{c.name}</span>
              <span className="bd-amt">
                {eur(c.spent)}
                {c.limit !== null && (
                  <small className="muted"> / {eur(c.limit)}</small>
                )}
              </span>
              {c.limit !== null && (
                <Meter spent={c.spent} limit={c.limit} small />
              )}
            </li>
          ))}
        </ul>
      )}
      <AddExpense cats={v.planCategories} month={v.month} onDone={setV} />
      {v.recent.length > 0 && (
        <>
          <h3 className="bd-h3">
            This month <small className="muted">· {v.recent.length}</small>
          </h3>
          <ul className="list bd-recent">
            {v.recent.map((s) => (
              <li key={s.id} className={s.kind ? `k-${s.kind}` : undefined}>
                <span className="muted small bd-day">
                  {dayFmt.format(new Date(`${s.day}T12:00:00Z`))}
                </span>
                <span className="what">
                  {s.category || s.note || "Expense"}
                  {s.note && s.category && <small>{s.note}</small>}
                </span>
                <b className={`bd-amt ${s.kind === "income" ? "up" : ""}`}>
                  {s.kind === "income" ? "+" : s.kind === "transfer" ? "" : "−"}
                  {eur(s.amount)}
                </b>
                {s.source === "manual" ? (
                  <button
                    className="x"
                    aria-label={`Delete ${s.category || s.note || "expense"}`}
                    onClick={() => remove(s)}
                  >
                    ×
                  </button>
                ) : (
                  <span className="muted small bd-tag">
                    {s.kind === "transfer" ? "saved" : "plan"}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      <Limits v={v} onDone={setV} />
      <p className="small muted">
        {v.planSheet
          ? `Income, spending and transfers from the sheet "${v.planSheet}" of your financial plan (rows marked "plan", sorted by their category) and expenses added here. Transfers between accounts and savings (Prenos, Varčevanje, Vlaganje, ETF …) are not spending and leave the total as it is.${v.balance ? ` Start and current balance from the sheet "${v.balance.sheet}".` : ""}${v.limitSheet ? ` Budget per category from the sheet "${v.limitSheet}".` : ""}`
          : "Expenses added here. A financial plan with a sheet of dated amounts (Datum, Znesek, Kategorija) is counted too."}
      </p>
    </section>
  );
}
