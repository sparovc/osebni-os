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

/**
 * The watchlist as a tape under the header that keeps moving from right to left, like a stock exchange
 * board. It stops while hovered or focused, and stands still (scrollable) for people who turn off motion.
 */
export default function TickerTape({ onOpen }: { onOpen: () => void }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [news, setNews] = useState<
    { id: string; title: string; level: number }[]
  >([]);
  const row = useRef<HTMLDivElement>(null);
  const [dur, setDur] = useState(60);

  useEffect(() => {
    let off = false;
    const load = () =>
      fetch("/api/markets?range=1d")
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => !off && j?.items && setItems(j.items))
        .catch(() => {});
    // Major news (level 4+) of the last 12 hours rides along.
    const loadNews = () =>
      fetch("/api/news?top=1")
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => !off && Array.isArray(j?.top) && setNews(j.top))
        .catch(() => {});
    load();
    loadNews();
    const t = setInterval(
      () => document.visibilityState === "visible" && load(),
      120_000,
    );
    const tn = setInterval(
      () => document.visibilityState === "visible" && loadNews(),
      300_000,
    );
    return () => {
      off = true;
      clearInterval(t);
      clearInterval(tn);
    };
  }, []);

  const live = (items ?? []).filter(
    (i): i is Item & { quote: NonNullable<Item["quote"]> } => !!i.quote,
  );

  // The same speed whatever the length: one full loop takes width / SPEED seconds.
  useLayoutEffect(() => {
    const w = row.current?.scrollWidth ?? 0;
    if (w) setDur(Math.max(20, Math.round(w / SPEED)));
  }, [live.length, news.length]);

  if (!live.length) return null;
  const list = (hidden: boolean) => (
    <div
      className="tape-row"
      ref={hidden ? undefined : row}
      aria-hidden={hidden || undefined}
    >
      {news.map((n) => (
        <span key={n.id} className="tape-i tape-n">
          <b>L{n.level}</b>{" "}
          {n.title.length > 90 ? `${n.title.slice(0, 88)}…` : n.title}
        </span>
      ))}
      {live.map((i) => (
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
      className="tape"
      onClick={onOpen}
      aria-label={`Watchlist prices today${news.length ? " and major news" : ""}. Open Finance`}
      title="Open Finance"
    >
      <div className="tape-track" style={{ animationDuration: `${dur}s` }}>
        {list(false)}
        {list(true)}
      </div>
    </button>
  );
}
