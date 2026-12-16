"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { squarify } from "@/lib/treemap";
import type { Heatmap as HM, Tile } from "@/lib/heatmaps";

type MapInfo = { id: string; kind: "region" | "etf"; label: string; symbol?: string };
type Range = "1d" | "5d" | "1mo" | "1y";
const RANGE_WORD: Record<Range, string> = { "1d": "today", "5d": "5 days", "1mo": "1 month", "1y": "1 year" };

const pctTxt = (c: number | null) => (c == null ? "–" : `${c >= 0 ? "+" : "−"}${Math.abs(c * 100).toFixed(2)}%`);
const tone = (c: number | null) => (c == null || Math.abs(c) < 0.0005 ? "flat" : c > 0 ? "up" : "down");
/** Diverging green/red around a grey middle; full strength at ±3 % (±10 % over a year). */
function heat(c: number | null, range: Range) {
  if (c == null) return "var(--heat-0)";
  const cap = range === "1y" ? 0.3 : range === "1mo" ? 0.1 : 0.03;
  const s = Math.min(1, Math.abs(c) / cap);
  if (s < 0.03) return "var(--heat-0)";
  return `color-mix(in oklab, var(--heat-0), ${c > 0 ? "var(--heat-up)" : "var(--heat-down)"} ${Math.round(20 + s * 80)}%)`;
}
const strong = (c: number | null, range: Range) => c != null && Math.abs(c) / (range === "1y" ? 0.3 : range === "1mo" ? 0.1 : 0.03) > 0.45;

/** Ticker without the exchange suffix; Asian number codes (0700.HK) read better as the company name. */
const label = (t: Tile) => {
  if (t.symbol.endsWith("=F")) return t.name; // futures: "Gold", not "GC=F"
  const base = t.symbol.replace(/\.(HK|SS|SZ|DE|PA|AS|MI|MC|SW|L|BR|CO)$/, "");
  return /^\d/.test(base) ? t.name : base;
};

const HEAD = 18; // sector label strip
const GAP = 2;

export default function Heatmap({ range, onAdd, have }: { range: Range; onAdd: (symbol: string, name: string) => void; have: Set<string> }) {
  const [maps, setMaps] = useState<MapInfo[]>([]);
  const [id, setId] = useState("us");
  const [data, setData] = useState<HM | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState<Tile | null>(null);
  const [w, setW] = useState(0);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch("/api/markets/heatmap").then((r) => r.json()).then((l) => Array.isArray(l) && setMaps(l)).catch(() => {});
    const saved = localStorage.getItem("oos.heatmap");
    if (saved) setId(saved);
  }, []);

  useEffect(() => {
    let off = false;
    setBusy(true);
    setPick(null);
    const load = () =>
      fetch(`/api/markets/heatmap?map=${id}&range=${range}`)
        .then(async (r) => {
          const j = await r.json();
          if (!r.ok) throw new Error(j.error || "Market data is unavailable right now.");
          if (!off) {
            setData(j);
            setErr("");
          }
        })
        .catch((e) => !off && setErr(e.message))
        .finally(() => !off && setBusy(false));
    load();
    const t = setInterval(() => document.visibilityState === "visible" && load(), 120_000);
    return () => {
      off = true;
      clearInterval(t);
    };
  }, [id, range]);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const h = w < 560 ? Math.round(w * 1.25) : Math.min(680, Math.round(w * 0.55));
  const layout = useMemo(() => {
    if (!data || !w) return [];
    const groups = data.groups.filter((g) => g.weight > 0);
    const rects = squarify(groups.map((g) => g.weight), w, h);
    return groups.map((g, gi) => {
      const r = rects[gi];
      const showHead = groups.length > 1 || data.kind === "etf";
      const inner = { x: r.x + GAP, y: r.y + (showHead ? HEAD : GAP), w: Math.max(0, r.w - GAP * 2), h: Math.max(0, r.h - (showHead ? HEAD : GAP) - GAP) };
      const tr = squarify(g.tiles.map((t) => t.weight), inner.w, inner.h);
      return { g, r, showHead, tiles: g.tiles.map((t, i) => ({ t, x: inner.x + tr[i].x, y: inner.y + tr[i].y, w: tr[i].w, h: tr[i].h })) };
    });
  }, [data, w, h]);

  function choose(next: string) {
    setId(next);
    localStorage.setItem("oos.heatmap", next);
  }

  const regions = maps.filter((m) => m.kind === "region");
  const etfs = maps.filter((m) => m.kind === "etf");
  const all = data?.groups.flatMap((g) => g.tiles) ?? [];

  return (
    <section className="card hm">
      <p className="hm-kicker">Market heatmap · {RANGE_WORD[range]}</p>
      <div className="hm-pick" role="group" aria-label="Choose a heatmap">
        <span className="hm-lbl">Regions</span>
        {regions.map((m) => (
          <button key={m.id} className={`chip ${id === m.id ? "on" : ""}`} aria-pressed={id === m.id} onClick={() => choose(m.id)}>{m.label}</button>
        ))}
        <span className="hm-lbl">ETFs</span>
        {etfs.map((m) => (
          <button key={m.id} className={`chip ${id === m.id ? "on" : ""}`} aria-pressed={id === m.id} onClick={() => choose(m.id)} title={m.symbol}>{m.label}</button>
        ))}
      </div>
      {data && (
        <>
          <h2 className="hm-title">{data.title}</h2>
          <p className="small muted">
            {data.about} · tile size = {data.kind === "etf" ? "share of the fund" : data.equal ? "the same for all" : "company size"}, colour = move over {RANGE_WORD[range]}
            {data.fund && data.fund.change != null && (
              <>
                {" "}· fund itself <b className={tone(data.fund.change)}>{pctTxt(data.fund.change)}</b>
              </>
            )}
          </p>
        </>
      )}
      {err && <p className="err small">{err}</p>}
      <div ref={box} className={`hm-box ${busy ? "busy" : ""}`} style={{ height: data ? h : 240 }}>
        {!data && !err && <p className="muted small hm-wait">Loading prices…</p>}
        {layout.map(({ g, r, showHead, tiles }) => (
          <div key={g.name} className="hm-group" style={{ left: r.x, top: r.y, width: r.w, height: r.h }}>
            {showHead && r.h > HEAD + 4 && (
              <div className="hm-head">
                <span>{g.name}</span>
                <span className={tone(g.change)}>{pctTxt(g.change)}</span>
              </div>
            )}
            {tiles.map(({ t, x, y, w: tw, h: th }) => {
              const size = Math.min(tw, th);
              const big = Math.max(9, Math.min(34, size / 3.2));
              // Long names ("US natural gas") shrink to fit the tile's width.
              const name = label(t);
              const fit = Math.max(9, Math.min(big, (tw - 12) / (name.length * 0.56)));
              return (
                <button
                  key={t.symbol}
                  className={`hm-tile ${strong(t.change, range) ? "strong" : ""} ${pick?.symbol === t.symbol ? "on" : ""}`}
                  style={{ left: x - r.x, top: y - r.y, width: Math.max(0, tw - GAP), height: Math.max(0, th - GAP), background: heat(t.change, range) }}
                  title={`${t.name} (${t.symbol}) · ${pctTxt(t.change)}${data?.kind === "etf" ? ` · ${t.weight.toFixed(1)} % of the fund` : ""}`}
                  onClick={() => setPick(t)}
                >
                  {size > 22 && (
                    <>
                      <b style={{ fontSize: fit }}>{name}</b>
                      {size > 34 && <span style={{ fontSize: Math.max(9, big * 0.55) }}>{pctTxt(t.change)}</span>}
                      {size > 70 && <small style={{ fontSize: Math.max(9, big * 0.36) }}>{data?.kind === "etf" ? `${t.name} · ${t.weight.toFixed(1)}%` : t.name}</small>}
                    </>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </div>

      {pick && (
        <div className="hm-pickbar" role="status">
          <b>{pick.name}</b> <span className="muted">{pick.symbol}</span>
          {pick.price != null && <span>{pick.price.toLocaleString("en-GB", { maximumFractionDigits: 2 })} {pick.currency}</span>}
          <span className={tone(pick.change)}>{pctTxt(pick.change)}</span>
          {data?.kind === "etf" && <span>{pick.weight.toFixed(2)} % of the fund</span>}
          <button className="btn ghost" disabled={have.has(pick.symbol)} onClick={() => onAdd(pick.symbol, pick.name)}>
            {have.has(pick.symbol) ? "In watchlist" : "+ Watchlist"}
          </button>
        </div>
      )}

      {data && (
        <div className="hm-bw">
          <span className="hm-lbl">Best</span>
          {data.best.length ? data.best.map((t) => <button key={t.symbol} className="hm-bwchip up" onClick={() => setPick(t)}>{label(t)} {pctTxt(t.change)}</button>) : <span className="muted small">–</span>}
          <span className="hm-lbl">Worst</span>
          {data.worst.length ? data.worst.map((t) => <button key={t.symbol} className="hm-bwchip down" onClick={() => setPick(t)}>{label(t)} {pctTxt(t.change)}</button>) : <span className="muted small">–</span>}
        </div>
      )}

      {data?.kind === "etf" && (
        <div className="hm-etf">
          <div>
            <h3>Holdings</h3>
            <table className="hm-table">
              <thead>
                <tr><th>Company</th><th>Share</th><th>Move</th></tr>
              </thead>
              <tbody>
                {all.map((t) => (
                  <tr key={t.symbol} onClick={() => setPick(t)}>
                    <td>{t.name} <small className="muted">{t.symbol}</small></td>
                    <td className="hm-share"><i style={{ width: `${Math.min(100, (t.weight / (all[0]?.weight || 1)) * 100)}%` }} />{t.weight.toFixed(2)} %</td>
                    <td className={tone(t.change)}>{pctTxt(t.change)}</td>
                  </tr>
                ))}
                <tr className="muted">
                  <td>All other holdings</td>
                  <td>{Math.max(0, 100 - (data.shown ?? 0)).toFixed(1)} %</td>
                  <td />
                </tr>
              </tbody>
            </table>
          </div>
          {data.sectors && (
            <div>
              <h3>Sectors</h3>
              <ul className="hm-sectors">
                {data.sectors.map((s) => (
                  <li key={s.name}>
                    <span>{s.name}</span>
                    <i style={{ width: `${Math.min(100, s.pct * 2)}%` }} />
                    <b>{s.pct.toFixed(1)} %</b>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      <p className="hm-foot">
        Prices from Yahoo Finance · may be delayed ·{" "}
        {data?.kind === "etf"
          ? data.liveHoldings
            ? "holdings from Yahoo fund data"
            : "holdings and shares are approximate (late 2025), Yahoo fund data unavailable"
          : data?.equal
            ? "front-month futures, in their own units"
            : data?.liveSizes
              ? "sizes are market caps from Yahoo"
              : "tile sizes are approximate"}{" "}
        · not investment advice
      </p>
    </section>
  );
}
