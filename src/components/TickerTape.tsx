"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

type Item = {
  symbol: string;
  name: string;
  quote: { price: number; change: number; currency: string } | null;
};

const SPEED = 45; // px per second

const decimals = (v: number) =>
  Math.abs(v) < 10 ? 4 : Math.abs(v) < 1000 ? 2 : 0;
const fmt = (v: number) =>
  v.toLocaleString("en-GB", {
    minimumFractionDigits: decimals(v),
    maximumFractionDigits: decimals(v),
  });
const tone = (c: number) =>
  Math.abs(c) < 0.0005 ? "flat" : c > 0 ? "up" : "down";

/** Short label: "S&P 500", "Gold", "Natural gas"; long names fall back to the ticker ("VWCE"). */
const label = (i: Item) => {
  const n = i.name.length <= 16 ? i.name : i.name.replace(/\s*\(.*\)$/, "");
  return n.length <= 16
    ? n
    : i.symbol.replace(/^\^|\.[A-Z]+$|-EUR$|=X$|=F$/g, "");
};

type News = { id: string; title: string; level: number; source?: string };

/**
 * A tape under the header that keeps moving from right to left, like a stock exchange board: the
 * watchlist ("markets") or the major news of the last 12 hours ("news"). It stops while hovered or
 * focused, and stands still (scrollable) for people who turn off motion.
 */
export default function TickerTape({
  kind,
  onOpen,
}: {
  kind: "markets" | "news";
  onOpen: () => void;
}) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [news, setNews] = useState<News[]>([]);
  const row = useRef<HTMLDivElement>(null);
  const [dur, setDur] = useState(60);

  useEffect(() => {
    let off = false;
    const load =
      kind === "markets"
        ? () =>
            fetch("/api/markets?range=1d")
              .then((r) => (r.ok ? r.json() : null))
              .then((j) => !off && j?.items && setItems(j.items))
              .catch(() => {})
        : () =>
            fetch("/api/news?top=1&min=3")
              .then((r) => (r.ok ? r.json() : null))
              .then((j) => !off && Array.isArray(j?.top) && setNews(j.top))
              .catch(() => {});
    load();
    const t = setInterval(
      () => document.visibilityState === "visible" && load(),
      kind === "markets" ? 120_000 : 300_000,
    );
    return () => {
      off = true;
      clearInterval(t);
    };
  }, [kind]);

  const live = (items ?? []).filter(
    (i): i is Item & { quote: NonNullable<Item["quote"]> } => !!i.quote,
  );
  const count = kind === "markets" ? live.length : news.length;

  // The same speed whatever the length: one full loop takes width / SPEED seconds.
  useLayoutEffect(() => {
    const w = row.current?.scrollWidth ?? 0;
    if (w) setDur(Math.max(20, Math.round(w / SPEED)));
  }, [count]);

  if (!count) return null;
  const list = (hidden: boolean) => (
    <div
      className="tape-row"
      ref={hidden ? undefined : row}
      aria-hidden={hidden || undefined}
    >
      {kind === "news"
        ? news.map((n) => (
            <span key={n.id} className={`tape-i tape-n lv${n.level}`}>
              <b>L{n.level}</b>
              {n.source && <span className="tape-src"> {n.source}</span>}{" "}
              {n.title.length > 110 ? `${n.title.slice(0, 108)}…` : n.title}
            </span>
          ))
        : live.map((i) => (
            <span key={i.symbol} className="tape-i">
              <b>{label(i)}</b> {fmt(i.quote.price)}{" "}
              <span className={tone(i.quote.change)}>
                {i.quote.change >= 0 ? "▲" : "▼"}{" "}
                {Math.abs(i.quote.change * 100).toFixed(2)}%
              </span>
            </span>
          ))}
    </div>
  );
  return (
    <button
      className={`tape tape-${kind}`}
      onClick={onOpen}
      aria-label={
        kind === "news"
          ? "Major news of the last 12 hours. Open News"
          : "Watchlist prices today. Open Finance"
      }
      title={kind === "news" ? "Open News" : "Open Finance"}
    >
      <div className="tape-track" style={{ animationDuration: `${dur}s` }}>
        {list(false)}
        {list(true)}
      </div>
    </button>
  );
}
