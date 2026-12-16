/**
 * Market data from Yahoo Finance's public chart and search endpoints (no key, like the friend's site).
 * Unofficial: responses are cached and every failure is shown as "unavailable", never as an error page.
 */
export const RANGES = { "1d": "5m", "5d": "30m", "1mo": "1d", "1y": "1d" } as const;
export type Range = keyof typeof RANGES;
export const SYMBOL_RE = /^[A-Za-z0-9^.=\-]{1,20}$/;

export const DEFAULT_WATCHLIST: [string, string][] = [
  ["^GSPC", "S&P 500"],
  ["^IXIC", "Nasdaq"],
  ["^STOXX50E", "Euro Stoxx 50"],
  ["^GDAXI", "DAX"],
  ["VWCE.DE", "FTSE All-World ETF"],
  ["EURUSD=X", "EUR/USD"],
  ["GC=F", "Gold"],
  ["BZ=F", "Brent oil"],
  ["BTC-EUR", "Bitcoin"],
  ["ETH-EUR", "Ethereum"],
];

export type Quote = {
  symbol: string;
  name: string;
  currency: string;
  price: number;
  prev: number;
  change: number; // fraction over the range, e.g. 0.012 = +1.2 %
  points: [number, number][]; // [unix ms, close]
  type: string;
  at: number;
};

const UA = "Mozilla/5.0 (compatible; personal-dashboard)";
const cache = new Map<string, { at: number; ttl: number; value: unknown }>();

async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < hit.ttl) return hit.value as T;
  const value = await load();
  cache.set(key, { at: Date.now(), ttl: ttlMs, value });
  if (cache.size > 2000) cache.delete(cache.keys().next().value!);
  return value;
}

async function yahoo(path: string) {
  return yahooJson(path);
}

/** GET a Yahoo Finance JSON path (query1, then query2); null on 404. */
export async function yahooJson(path: string, headers: Record<string, string> = {}) {
  const base = process.env.YAHOO_URL;
  const hosts = base ? [base] : ["https://query1.finance.yahoo.com", "https://query2.finance.yahoo.com"];
  let last: unknown;
  for (const h of hosts) {
    try {
      const r = await fetch(`${h}${path}`, { headers: { "User-Agent": UA, Accept: "application/json", ...headers }, signal: AbortSignal.timeout(8000) });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } catch (e) {
      last = e;
    }
  }
  throw last;
}

/** Keeps at most n points, evenly spaced, always including the last one. */
export function thin<T>(list: T[], n = 120): T[] {
  if (list.length <= n) return list;
  const step = (list.length - 1) / (n - 1);
  return Array.from({ length: n }, (_, i) => list[Math.round(i * step)]);
}

/** Turns one Yahoo chart response into a Quote; null when it has no price. */
export function parseChart(json: unknown, fallbackName = ""): Quote | null {
  const r = (json as { chart?: { result?: unknown[] } })?.chart?.result?.[0] as
    | { meta?: Record<string, unknown>; timestamp?: number[]; indicators?: { quote?: { close?: (number | null)[] }[] } }
    | undefined;
  const m = r?.meta;
  if (!m || typeof m.regularMarketPrice !== "number") return null;
  const ts = r.timestamp ?? [];
  const closes = r.indicators?.quote?.[0]?.close ?? [];
  const points: [number, number][] = [];
  ts.forEach((t, i) => {
    const c = closes[i];
    if (typeof c === "number" && Number.isFinite(c)) points.push([t * 1000, c]);
  });
  const price = m.regularMarketPrice as number;
  const prev = typeof m.chartPreviousClose === "number" ? m.chartPreviousClose : points[0]?.[1] ?? price;
  return {
    symbol: String(m.symbol ?? ""),
    name: String(m.shortName || m.longName || fallbackName || m.symbol || ""),
    currency: String(m.currency ?? ""),
    price,
    prev,
    change: prev ? price / prev - 1 : 0,
    points: thin(points),
    type: String(m.instrumentType ?? ""),
    at: typeof m.regularMarketTime === "number" ? m.regularMarketTime * 1000 : Date.now(),
  };
}

export async function getQuote(symbol: string, range: Range = "1d", name = ""): Promise<Quote | null> {
  return cached(`q:${symbol}:${range}`, range === "1d" ? 120_000 : 600_000, async () => {
    const j = await yahoo(`/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=${RANGES[range]}&includePrePost=false`);
    return j ? parseChart(j, name) : null;
  });
}

export type Found = { symbol: string; name: string; exchange: string; type: string };
export async function searchSymbols(q: string): Promise<Found[]> {
  return cached(`s:${q.toLowerCase()}`, 3600_000, async () => {
    const j = (await yahoo(`/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=8&newsCount=0&listsCount=0`)) as {
      quotes?: { symbol?: string; shortname?: string; longname?: string; exchDisp?: string; quoteType?: string }[];
    } | null;
    return (j?.quotes ?? [])
      .filter((x) => x.symbol && SYMBOL_RE.test(x.symbol))
      .map((x) => ({ symbol: x.symbol!, name: x.shortname || x.longname || x.symbol!, exchange: x.exchDisp ?? "", type: x.quoteType ?? "" }));
  });
}

export type Headline = { title: string; publisher: string; link: string; at: number };
export async function newsFor(q: string): Promise<Headline[]> {
  return cached(`n:${q.toLowerCase()}`, 1800_000, async () => {
    const j = (await yahoo(`/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=0&newsCount=8&listsCount=0`)) as {
      news?: { title?: string; publisher?: string; link?: string; providerPublishTime?: number }[];
    } | null;
    return (j?.news ?? [])
      .filter((n) => n.title && typeof n.link === "string" && n.link.startsWith("https://"))
      .map((n) => ({ title: n.title!, publisher: n.publisher ?? "", link: n.link!, at: (n.providerPublishTime ?? 0) * 1000 }));
  });
}
