"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Heatmap from "./Heatmap";
import { COMMODITIES } from "@/lib/commodities";
import Seg from "./Seg";

type Quote = {
  symbol: string;
  name: string;
  currency: string;
  price: number;
  prev: number;
  change: number;
  points: [number, number][];
  type: string;
  at: number;
};
type Item = { symbol: string; name: string; quote: Quote | null };
type Range = "1d" | "5d" | "1mo" | "1y";
type Found = { symbol: string; name: string; exchange: string; type: string };
type Why = {
  text: string | null;
  ai: boolean;
  headlines: { title: string; publisher: string; link: string; at: number }[];
};

const RANGES: { id: Range; label: string }[] = [
  { id: "1d", label: "1D" },
  { id: "5d", label: "5D" },
  { id: "1mo", label: "1M" },
  { id: "1y", label: "1Y" },
];
const QUICK: [string, string][] = [
  ["BMW.DE", "BMW"],
  ["MBG.DE", "Mercedes-Benz"],
  ["7267.T", "Honda"],
  ["7261.T", "Mazda"],
  ["7203.T", "Toyota"],
  ["AAPL", "Apple"],
  ["NVDA", "Nvidia"],
  ["^N225", "Nikkei 225"],
];

async function api<T>(url: string, method = "GET", data?: unknown): Promise<T> {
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

const decimals = (v: number) =>
  Math.abs(v) < 10 ? 4 : Math.abs(v) < 1000 ? 2 : 0;
const fmt = (v: number) =>
  v.toLocaleString("en-GB", {
    minimumFractionDigits: decimals(v),
    maximumFractionDigits: decimals(v),
  });
const pct = (c: number) =>
  `${c >= 0 ? "▲" : "▼"} ${Math.abs(c * 100).toFixed(2)} %`;
const tone = (c: number) =>
  Math.abs(c) < 0.0005 ? "flat" : c > 0 ? "up" : "down";
const timeFmt = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
});
const dateFmt = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
});
const yearFmt = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

function Spark({ q }: { q: Quote }) {
  const pts = q.points;
  if (pts.length < 2)
    return <svg className="spark" viewBox="0 0 100 32" aria-hidden />;
  const ys = pts.map((p) => p[1]).concat(q.prev);
  const lo = Math.min(...ys),
    hi = Math.max(...ys);
  const x = (i: number) => (i / (pts.length - 1)) * 100;
  const y = (v: number) => 30 - ((v - lo) / (hi - lo || 1)) * 28;
  const d = pts
    .map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p[1]).toFixed(1)}`)
    .join("");
  return (
    <svg
      className={`spark ${tone(q.change)}`}
      viewBox="0 0 100 32"
      preserveAspectRatio="none"
      aria-hidden
    >
      <line x1="0" x2="100" y1={y(q.prev)} y2={y(q.prev)} className="base" />
      <path d={d} />
    </svg>
  );
}

/** Large line chart with a crosshair and tooltip. */
function BigChart({ q, range }: { q: Quote; range: Range }) {
  const [hover, setHover] = useState<number | null>(null);
  const ref = useRef<SVGSVGElement>(null);
  const W = 640,
    H = 220,
    P = { l: 8, r: 56, t: 10, b: 22 };
  const pts = q.points;
  const ys = pts.map((p) => p[1]).concat(q.prev);
  const lo = Math.min(...ys),
    hi = Math.max(...ys);
  const x = (i: number) =>
    P.l + (i / Math.max(1, pts.length - 1)) * (W - P.l - P.r);
  const y = (v: number) =>
    P.t + (1 - (v - lo) / (hi - lo || 1)) * (H - P.t - P.b);
  const d = pts
    .map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p[1]).toFixed(1)}`)
    .join("");
  const area = pts.length
    ? `${d}L${x(pts.length - 1)},${H - P.b}L${x(0)},${H - P.b}Z`
    : "";
  const when = (t: number) =>
    (range === "1d"
      ? timeFmt
      : range === "1y"
        ? yearFmt
        : range === "5d"
          ? new Intl.DateTimeFormat("en-GB", {
              weekday: "short",
              hour: "2-digit",
              minute: "2-digit",
            })
          : dateFmt
    ).format(new Date(t));
  const ticks = [hi, (hi + lo) / 2, lo];
  const h = hover !== null ? pts[hover] : null;

  function move(e: React.PointerEvent<SVGSVGElement>) {
    const box = ref.current!.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * W;
    const i = Math.round(((px - P.l) / (W - P.l - P.r)) * (pts.length - 1));
    setHover(Math.max(0, Math.min(pts.length - 1, i)));
  }
  if (pts.length < 2)
    return <p className="muted">No chart data for this range.</p>;
  return (
    <div className="bigchart">
      <svg
        ref={ref}
        viewBox={`0 0 ${W} ${H}`}
        className={tone(q.change)}
        onPointerMove={move}
        onPointerLeave={() => setHover(null)}
        role="img"
        aria-label={`${q.name} price chart`}
      >
        {ticks.map((t, i) => (
          <g key={i}>
            <line x1={P.l} x2={W - P.r} y1={y(t)} y2={y(t)} className="grid" />
            <text x={W - P.r + 6} y={y(t) + 4} className="axis">
              {fmt(t)}
            </text>
          </g>
        ))}
        <line
          x1={P.l}
          x2={W - P.r}
          y1={y(q.prev)}
          y2={y(q.prev)}
          className="base"
        />
        <path d={area} className="area" />
        <path d={d} className="line" />
        <text x={P.l} y={H - 6} className="axis">
          {when(pts[0][0])}
        </text>
        <text x={W - P.r} y={H - 6} className="axis" textAnchor="end">
          {when(pts[pts.length - 1][0])}
        </text>
        {h && hover !== null && (
          <g>
            <line
              x1={x(hover)}
              x2={x(hover)}
              y1={P.t}
              y2={H - P.b}
              className="cross"
            />
            <circle cx={x(hover)} cy={y(h[1])} r="4.5" className="dot" />
          </g>
        )}
      </svg>
      {h && hover !== null && (
        <div className="tip" style={{ left: `${(x(hover) / W) * 100}%` }}>
          <b>
            {fmt(h[1])} {q.currency}
          </b>
          <span>{when(h[0])}</span>
          <span className={tone(h[1] / q.prev - 1)}>
            {pct(h[1] / q.prev - 1)}
          </span>
        </div>
      )}
    </div>
  );
}

export default function Markets() {
  const [range, setRange] = useState<Range>("1d");
  const [items, setItems] = useState<Item[] | null>(null);
  const [err, setErr] = useState("");
  const [sel, setSel] = useState<string>("");
  const [why, setWhy] = useState<Record<string, Why | "loading" | string>>({});
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Found[]>([]);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    try {
      const r = await api<{ items: Item[] }>(`/api/markets?range=${range}`);
      setItems(r.items);
      setErr("");
      setSel((s) => s || r.items.find((i) => i.quote)?.symbol || "");
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [range]);

  useEffect(() => {
    load();
    const t = setInterval(
      () => document.visibilityState === "visible" && load(),
      120_000,
    );
    return () => clearInterval(t);
  }, [load]);

  useEffect(() => {
    if (q.trim().length < 2) return setFound([]);
    const t = setTimeout(
      () =>
        api<Found[]>(`/api/markets/search?q=${encodeURIComponent(q.trim())}`)
          .then(setFound)
          .catch(() => setFound([])),
      300,
    );
    return () => clearTimeout(t);
  }, [q]);

  const live = useMemo(
    () => (items ?? []).filter((i) => i.quote) as (Item & { quote: Quote })[],
    [items],
  );
  const selected = live.find((i) => i.symbol === sel) ?? live[0];

  async function add(symbol: string, name?: string) {
    setBusy(symbol);
    setMsg("");
    try {
      const r = await api<Item>("/api/markets", "POST", { symbol, name });
      setQ("");
      setFound([]);
      setMsg(`Added ${r.name}.`);
      await load();
      setSel(r.symbol);
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy("");
    }
  }
  async function remove(symbol: string) {
    setItems((l) => (l ? l.filter((i) => i.symbol !== symbol) : l));
    await api(
      `/api/markets?symbol=${encodeURIComponent(symbol)}`,
      "DELETE",
    ).catch(() => load());
  }
  async function explain(symbol: string) {
    setWhy((w) => ({ ...w, [symbol]: "loading" }));
    try {
      const r = await api<Why>(
        `/api/markets/why?symbol=${encodeURIComponent(symbol)}`,
      );
      setWhy((w) => ({ ...w, [symbol]: r }));
    } catch (e) {
      setWhy((w) => ({ ...w, [symbol]: (e as Error).message }));
    }
  }

  const have = new Set((items ?? []).map((i) => i.symbol));
  const w = selected ? why[selected.symbol] : undefined;

  return (
    <div className="single markets">
      {live.length > 0 && (
        <div className="ticker" aria-label="Prices">
          {live.map((i) => (
            <button
              key={i.symbol}
              onClick={() => setSel(i.symbol)}
              className={i.symbol === selected?.symbol ? "on" : ""}
            >
              <b>{i.name}</b> {fmt(i.quote.price)}{" "}
              <span className={tone(i.quote.change)}>
                {pct(i.quote.change)}
              </span>
            </button>
          ))}
        </div>
      )}

      <div className="mk-top">
        <Seg value={range} role="tablist" aria-label="Period">
          {RANGES.map((r) => (
            <button
              key={r.id}
              role="tab"
              aria-selected={range === r.id}
              className={range === r.id ? "on" : ""}
              onClick={() => setRange(r.id)}
            >
              {r.label}
            </button>
          ))}
        </Seg>
        <p className="small muted">
          Change over the period. Prices from Yahoo Finance, may be delayed. Not
          investment advice.
        </p>
      </div>

      {err && (
        <p className="err">
          {err}{" "}
          <button className="link" onClick={load}>
            Try again
          </button>
        </p>
      )}
      {!items && !err && <p className="muted">Loading prices…</p>}
      {items && live.length === 0 && !err && (
        <p className="muted">
          Prices aren&apos;t available right now. The data source may be busy;
          try again in a minute.
        </p>
      )}

      {selected && (
        <section className="card mk-main">
          <div className="head">
            <div>
              <h2>
                {selected.name} · {selected.symbol}
              </h2>
              <div className="mk-price">
                {fmt(selected.quote.price)}{" "}
                <small>{selected.quote.currency}</small>
                <span className={`chg ${tone(selected.quote.change)}`}>
                  {pct(selected.quote.change)}
                </span>
              </div>
            </div>
            <button
              className="btn ghost"
              onClick={() => explain(selected.symbol)}
              disabled={w === "loading"}
            >
              {w === "loading" ? "Thinking…" : "Why did it move?"}
            </button>
          </div>
          <BigChart q={selected.quote} range={range} />
          {w && w !== "loading" && (
            <div className="why">
              {typeof w === "string" ? (
                <p className="err small">{w}</p>
              ) : (
                <>
                  <p>
                    {w.ai && <span className="ai">AI</span>}{" "}
                    {w.text ?? "No AI explanation right now. Recent headlines:"}
                  </p>
                  {w.headlines.length > 0 && (
                    <ul className="news">
                      {w.headlines.map((h) => (
                        <li key={h.link}>
                          <a
                            href={h.link}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            {h.title}
                          </a>{" "}
                          <small className="muted">{h.publisher}</small>
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="small muted">
                    Today&apos;s move, explained from recent headlines. Not
                    investment advice.
                  </p>
                </>
              )}
            </div>
          )}
        </section>
      )}

      <Heatmap range={range} onAdd={add} have={have} />

      <div className="mk-pair">
        {items && items.length > 0 && (
          <section className="card">
            <h2>Watchlist</h2>
            <ul className="list mk-list">
              {items.map((i) => (
                <li
                  key={i.symbol}
                  className={i.symbol === selected?.symbol ? "on" : ""}
                >
                  <button
                    className="what as-link"
                    onClick={() => i.quote && setSel(i.symbol)}
                  >
                    {i.name}
                    <small>{i.symbol}</small>
                  </button>
                  {i.quote ? (
                    <>
                      <Spark q={i.quote} />
                      <span className="mk-num">
                        {fmt(i.quote.price)}
                        <small className={tone(i.quote.change)}>
                          {pct(i.quote.change)}
                        </small>
                      </span>
                    </>
                  ) : (
                    <span className="muted small">unavailable</span>
                  )}
                  <button
                    className="x"
                    aria-label={`Remove ${i.name}`}
                    onClick={() => remove(i.symbol)}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="card">
          <h2>Add to watchlist</h2>
          <input
            className="mk-search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search a company, ETF, index, coin or commodity (e.g. Porsche, VWCE, Solana, gold)"
            aria-label="Search symbols"
          />
          {found.length > 0 && (
            <ul className="list found">
              {found.map((f) => (
                <li key={f.symbol}>
                  <span className="what">
                    {f.name}
                    <small>
                      {f.symbol} · {f.exchange} · {f.type.toLowerCase()}
                    </small>
                  </span>
                  <button
                    className="btn"
                    disabled={have.has(f.symbol) || busy === f.symbol}
                    onClick={() => add(f.symbol, f.name)}
                  >
                    {have.has(f.symbol)
                      ? "Added"
                      : busy === f.symbol
                        ? "…"
                        : "Add"}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="chips">
            {QUICK.filter(([s]) => !have.has(s)).map(([s, n]) => (
              <button
                key={s}
                className="chip"
                disabled={busy === s}
                onClick={() => add(s, n)}
              >
                + {n}
              </button>
            ))}
          </div>
          <p className="small muted mk-sub">Commodities</p>
          <div className="chips">
            {COMMODITIES.filter((c) => !have.has(c.symbol)).map((c) => (
              <button
                key={c.symbol}
                className="chip"
                disabled={busy === c.symbol}
                onClick={() => add(c.symbol, c.name)}
                title={`${c.symbol} · price per ${c.unit}`}
              >
                + {c.name}
              </button>
            ))}
          </div>
          {msg && (
            <p className="small" role="status">
              {msg}
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
