/**
 * Heatmaps: big companies of a region grouped by sector, or what an ETF holds.
 * Prices come from Yahoo Finance. Tile sizes are market caps from Yahoo when it answers, otherwise the rough
 * sizes below (USD bn, late 2025); ETF holdings come from Yahoo's fund data, otherwise the rough weights below.
 */
import { getQuote, yahooJson, type Range } from "./markets";
import { COMMODITIES } from "./commodities";

type Stock = [symbol: string, name: string, capBn: number];
/** equal: every tile the same size (commodities have no market cap). */
type Region = { id: string; kind: "region"; label: string; title: string; about: string; sectors: Record<string, Stock[]>; equal?: boolean };
type Etf = { id: string; kind: "etf"; symbol: string; label: string; title: string; about: string; holdings: [symbol: string, name: string, pct: number][] };
export type MapDef = Region | Etf;

export const MAPS: MapDef[] = [
  {
    id: "us",
    kind: "region",
    label: "US",
    title: "US · S&P 500 leaders",
    about: "About 85 of the largest US companies, grouped by sector",
    sectors: {
      Technology: [["NVDA", "Nvidia", 4500], ["AAPL", "Apple", 4000], ["MSFT", "Microsoft", 3800], ["AVGO", "Broadcom", 1600], ["ORCL", "Oracle", 650], ["PLTR", "Palantir", 420], ["AMD", "AMD", 380], ["CSCO", "Cisco", 280], ["IBM", "IBM", 280], ["MU", "Micron", 250], ["CRM", "Salesforce", 230], ["AMAT", "Applied Materials", 190], ["LRCX", "Lam Research", 180], ["INTU", "Intuit", 180], ["NOW", "ServiceNow", 180], ["QCOM", "Qualcomm", 170], ["INTC", "Intel", 170], ["ACN", "Accenture", 160], ["TXN", "Texas Instruments", 160], ["ADBE", "Adobe", 150]],
      Communication: [["GOOGL", "Alphabet", 3500], ["META", "Meta", 1600], ["NFLX", "Netflix", 450], ["TMUS", "T-Mobile", 240], ["DIS", "Disney", 200], ["T", "AT&T", 180], ["VZ", "Verizon", 170]],
      Consumer: [["AMZN", "Amazon", 2400], ["TSLA", "Tesla", 1400], ["HD", "Home Depot", 360], ["MCD", "McDonald's", 220], ["BKNG", "Booking", 170], ["LOW", "Lowe's", 140], ["NKE", "Nike", 100], ["SBUX", "Starbucks", 100]],
      "Health care": [["LLY", "Eli Lilly", 900], ["JNJ", "Johnson & Johnson", 480], ["ABBV", "AbbVie", 400], ["UNH", "UnitedHealth", 300], ["MRK", "Merck", 230], ["ABT", "Abbott", 220], ["TMO", "Thermo Fisher", 200], ["ISRG", "Intuitive Surgical", 190], ["AMGN", "Amgen", 170], ["PFE", "Pfizer", 140]],
      Financials: [["BRK-B", "Berkshire Hathaway", 1050], ["JPM", "JPMorgan", 850], ["V", "Visa", 650], ["MA", "Mastercard", 520], ["BAC", "Bank of America", 380], ["WFC", "Wells Fargo", 270], ["MS", "Morgan Stanley", 250], ["GS", "Goldman Sachs", 240], ["AXP", "American Express", 240], ["C", "Citigroup", 180], ["BLK", "BlackRock", 170], ["SCHW", "Schwab", 170]],
      Staples: [["WMT", "Walmart", 800], ["COST", "Costco", 400], ["PG", "Procter & Gamble", 350], ["KO", "Coca-Cola", 300], ["PM", "Philip Morris", 250], ["PEP", "PepsiCo", 200]],
      Industrials: [["GE", "GE Aerospace", 300], ["CAT", "Caterpillar", 250], ["RTX", "RTX", 220], ["UBER", "Uber", 190], ["BA", "Boeing", 160], ["UNP", "Union Pacific", 135], ["HON", "Honeywell", 130], ["LMT", "Lockheed Martin", 110]],
      Energy: [["XOM", "Exxon Mobil", 480], ["CVX", "Chevron", 300], ["COP", "ConocoPhillips", 115]],
      "Utilities & real estate": [["NEE", "NextEra", 170], ["PLD", "Prologis", 110], ["AMT", "American Tower", 90]],
    },
  },
  {
    id: "eu",
    kind: "region",
    label: "Europe",
    title: "Europe · Stoxx leaders",
    about: "About 50 of the largest European companies, grouped by sector",
    sectors: {
      Technology: [["ASML.AS", "ASML", 380], ["SAP.DE", "SAP", 300], ["IFX.DE", "Infineon", 55], ["ADYEN.AS", "Adyen", 50]],
      "Health care": [["ROG.SW", "Roche", 250], ["NOVN.SW", "Novartis", 240], ["AZN.L", "AstraZeneca", 230], ["NOVO-B.CO", "Novo Nordisk", 220], ["SAN.PA", "Sanofi", 120]],
      "Consumer & luxury": [["MC.PA", "LVMH", 330], ["NESN.SW", "Nestlé", 250], ["RMS.PA", "Hermès", 250], ["OR.PA", "L'Oréal", 230], ["ITX.MC", "Inditex", 170], ["ULVR.L", "Unilever", 150], ["ABI.BR", "AB InBev", 120], ["CFR.SW", "Richemont", 100]],
      Cars: [["RACE.MI", "Ferrari", 80], ["MBG.DE", "Mercedes-Benz", 60], ["BMW.DE", "BMW", 60], ["VOW3.DE", "Volkswagen", 55], ["P911.DE", "Porsche", 45], ["STLAM.MI", "Stellantis", 35]],
      Financials: [["HSBA.L", "HSBC", 230], ["ALV.DE", "Allianz", 160], ["SAN.MC", "Santander", 140], ["UCG.MI", "UniCredit", 110], ["ISP.MI", "Intesa Sanpaolo", 110], ["UBSG.SW", "UBS", 110], ["BNP.PA", "BNP Paribas", 95], ["CS.PA", "AXA", 90], ["MUV2.DE", "Munich Re", 80]],
      Industrials: [["SIE.DE", "Siemens", 210], ["AIR.PA", "Airbus", 180], ["SU.PA", "Schneider Electric", 150], ["SAF.PA", "Safran", 140], ["ABBN.SW", "ABB", 120], ["RHM.DE", "Rheinmetall", 90], ["DG.PA", "Vinci", 75]],
      "Energy & materials": [["SHEL.L", "Shell", 210], ["TTE.PA", "TotalEnergies", 130], ["AI.PA", "Air Liquide", 110], ["RIO.L", "Rio Tinto", 100], ["BP.L", "BP", 85]],
      "Utilities & telecom": [["DTE.DE", "Deutsche Telekom", 160], ["IBE.MC", "Iberdrola", 120], ["ENEL.MI", "Enel", 90]],
    },
  },
  {
    id: "cn",
    kind: "region",
    label: "China",
    title: "China · Hong Kong, Shanghai and US-listed leaders",
    about: "About 30 of the largest Chinese companies, grouped by sector",
    sectors: {
      Internet: [["0700.HK", "Tencent", 600], ["9988.HK", "Alibaba", 300], ["PDD", "PDD (Temu)", 160], ["3690.HK", "Meituan", 90], ["9999.HK", "NetEase", 60], ["JD", "JD.com", 45], ["TCOM", "Trip.com", 45], ["BIDU", "Baidu", 35]],
      "Hardware & EVs": [["1810.HK", "Xiaomi", 140], ["1211.HK", "BYD", 130], ["300750.SZ", "CATL", 180], ["0981.HK", "SMIC", 60], ["2015.HK", "Li Auto", 25], ["XPEV", "XPeng", 20], ["NIO", "NIO", 12]],
      Financials: [["1398.HK", "ICBC", 300], ["0939.HK", "China Construction Bank", 250], ["3988.HK", "Bank of China", 200], ["2318.HK", "Ping An", 130], ["1299.HK", "AIA", 100], ["0388.HK", "HKEX", 70]],
      "Energy & telecom": [["0941.HK", "China Mobile", 230], ["0857.HK", "PetroChina", 200], ["0883.HK", "CNOOC", 120]],
      Staples: [["600519.SS", "Kweichow Moutai", 250]],
    },
  },
  {
    id: "commodities",
    kind: "region",
    label: "Commodities",
    title: "Commodities · futures",
    about: "Energy, metals and farm goods (front-month futures)",
    equal: true,
    sectors: COMMODITIES.reduce<Record<string, Stock[]>>((acc, c) => {
      (acc[c.group] ??= []).push([c.symbol, c.name, 10]);
      return acc;
    }, {}),
  },
  {
    id: "vwce",
    kind: "etf",
    symbol: "VWCE.DE",
    label: "All-World",
    title: "VWCE · Vanguard FTSE All-World",
    about: "About 3,700 companies worldwide; the biggest holdings and their share of the fund",
    holdings: [["NVDA", "Nvidia", 5.0], ["AAPL", "Apple", 4.3], ["MSFT", "Microsoft", 4.0], ["AMZN", "Amazon", 2.4], ["GOOGL", "Alphabet A", 1.8], ["META", "Meta", 1.6], ["AVGO", "Broadcom", 1.5], ["GOOG", "Alphabet C", 1.5], ["TSLA", "Tesla", 1.2], ["TSM", "TSMC", 1.0]],
  },
  {
    id: "iwda",
    kind: "etf",
    symbol: "IWDA.AS",
    label: "MSCI World",
    title: "IWDA · iShares Core MSCI World",
    about: "About 1,300 large companies in developed markets",
    holdings: [["NVDA", "Nvidia", 5.3], ["AAPL", "Apple", 4.8], ["MSFT", "Microsoft", 4.6], ["AMZN", "Amazon", 2.8], ["META", "Meta", 2.0], ["AVGO", "Broadcom", 1.8], ["GOOGL", "Alphabet A", 1.6], ["TSLA", "Tesla", 1.4], ["GOOG", "Alphabet C", 1.4], ["JPM", "JPMorgan", 1.0]],
  },
  {
    id: "cspx",
    kind: "etf",
    symbol: "CSPX.L",
    label: "S&P 500",
    title: "CSPX · iShares Core S&P 500",
    about: "The 500 largest US companies",
    holdings: [["NVDA", "Nvidia", 7.5], ["MSFT", "Microsoft", 6.7], ["AAPL", "Apple", 6.6], ["AMZN", "Amazon", 3.8], ["META", "Meta", 2.9], ["AVGO", "Broadcom", 2.6], ["GOOGL", "Alphabet A", 2.4], ["GOOG", "Alphabet C", 2.0], ["TSLA", "Tesla", 2.0], ["BRK-B", "Berkshire Hathaway", 1.6]],
  },
  {
    id: "qqq",
    kind: "etf",
    symbol: "QQQ",
    label: "Nasdaq-100",
    title: "QQQ · Invesco Nasdaq-100",
    about: "The 100 largest non-financial companies on Nasdaq",
    holdings: [["NVDA", "Nvidia", 9.5], ["MSFT", "Microsoft", 8.5], ["AAPL", "Apple", 8.2], ["AVGO", "Broadcom", 5.3], ["AMZN", "Amazon", 5.3], ["META", "Meta", 3.6], ["TSLA", "Tesla", 2.8], ["GOOGL", "Alphabet A", 2.8], ["NFLX", "Netflix", 2.7], ["GOOG", "Alphabet C", 2.6]],
  },
  {
    id: "exsa",
    kind: "etf",
    symbol: "EXSA.DE",
    label: "Stoxx 600",
    title: "EXSA · iShares Stoxx Europe 600",
    about: "600 large and mid-size European companies",
    holdings: [["ASML.AS", "ASML", 2.6], ["SAP.DE", "SAP", 2.4], ["NESN.SW", "Nestlé", 2.1], ["NOVN.SW", "Novartis", 2.1], ["ROG.SW", "Roche", 2.1], ["AZN.L", "AstraZeneca", 2.1], ["HSBA.L", "HSBC", 1.9], ["SHEL.L", "Shell", 1.8], ["SIE.DE", "Siemens", 1.6], ["MC.PA", "LVMH", 1.4]],
  },
  {
    id: "smh",
    kind: "etf",
    symbol: "SMH",
    label: "Semiconductors",
    title: "SMH · VanEck Semiconductor",
    about: "About 25 chip makers and chip-equipment companies",
    holdings: [["NVDA", "Nvidia", 20], ["TSM", "TSMC", 10], ["AVGO", "Broadcom", 8], ["AMD", "AMD", 5], ["ASML", "ASML", 5], ["MU", "Micron", 4.5], ["AMAT", "Applied Materials", 4.5], ["LRCX", "Lam Research", 4.5], ["KLAC", "KLA", 4.5], ["QCOM", "Qualcomm", 4]],
  },
  {
    id: "xle",
    kind: "etf",
    symbol: "XLE",
    label: "Energy",
    title: "XLE · Energy Select Sector SPDR",
    about: "US oil, gas and energy companies of the S&P 500",
    holdings: [["XOM", "Exxon Mobil", 23], ["CVX", "Chevron", 17], ["COP", "ConocoPhillips", 7], ["WMB", "Williams", 4.5], ["EOG", "EOG Resources", 4.5], ["SLB", "Schlumberger", 4], ["KMI", "Kinder Morgan", 4], ["PSX", "Phillips 66", 4], ["MPC", "Marathon Petroleum", 3.7], ["OKE", "ONEOK", 3.5]],
  },
  {
    id: "xlf",
    kind: "etf",
    symbol: "XLF",
    label: "Financials",
    title: "XLF · Financial Select Sector SPDR",
    about: "US banks, insurers and payment companies of the S&P 500",
    holdings: [["BRK-B", "Berkshire Hathaway", 12], ["JPM", "JPMorgan", 10], ["V", "Visa", 8], ["MA", "Mastercard", 6.5], ["BAC", "Bank of America", 4.5], ["WFC", "Wells Fargo", 3.8], ["GS", "Goldman Sachs", 3], ["AXP", "American Express", 2.6], ["MS", "Morgan Stanley", 2.5], ["SPGI", "S&P Global", 2.4]],
  },
  {
    id: "mchi",
    kind: "etf",
    symbol: "MCHI",
    label: "China ETF",
    title: "MCHI · iShares MSCI China",
    about: "About 550 Chinese companies listed in Hong Kong, mainland China and the US",
    holdings: [["0700.HK", "Tencent", 17], ["9988.HK", "Alibaba", 10], ["1810.HK", "Xiaomi", 4], ["0939.HK", "China Construction Bank", 3.5], ["PDD", "PDD (Temu)", 3.5], ["3690.HK", "Meituan", 3], ["1211.HK", "BYD", 2.5], ["1398.HK", "ICBC", 2.2], ["9999.HK", "NetEase", 2], ["0941.HK", "China Mobile", 1.8]],
  },
];

export type Tile = { symbol: string; name: string; weight: number; change: number | null; price: number | null; currency: string };
export type Group = { name: string; weight: number; change: number | null; tiles: Tile[] };
export type Heatmap = {
  id: string;
  kind: "region" | "etf";
  title: string;
  about: string;
  groups: Group[];
  best: Tile[];
  worst: Tile[];
  /** ETFs: share of the fund the shown holdings make up, and the fund's own move. */
  shown?: number;
  fund?: { symbol: string; change: number | null; price: number | null; currency: string };
  sectors?: { name: string; pct: number }[];
  liveSizes: boolean;
  liveHoldings?: boolean;
  equal?: boolean;
  at: number;
};

type Live = { change: number | null; price: number | null; currency: string; cap: number | null; name?: string };

// Yahoo's batch quote and fund data need a session cookie and a "crumb"; keep one for an hour.
let session: { at: number; cookie: string; crumb: string } | null = null;
async function crumb() {
  if (session && Date.now() - session.at < 3600_000) return session;
  const base = process.env.YAHOO_URL;
  let cookie = "";
  if (!base) {
    const r = await fetch("https://fc.yahoo.com/", { redirect: "manual", headers: { "User-Agent": UA }, signal: AbortSignal.timeout(6000) });
    cookie = (r.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
  }
  const r = await fetch(`${base ?? "https://query2.finance.yahoo.com"}/v1/test/getcrumb`, {
    headers: { "User-Agent": UA, Cookie: cookie },
    signal: AbortSignal.timeout(6000),
  });
  const text = (await r.text()).trim();
  if (!r.ok || !text || text.length > 40 || /\s|</.test(text)) throw new Error("no crumb");
  session = { at: Date.now(), cookie, crumb: text };
  return session;
}
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

async function withCrumb(path: string) {
  const s = await crumb();
  const sep = path.includes("?") ? "&" : "?";
  return yahooJson(`${path}${sep}crumb=${encodeURIComponent(s.crumb)}`, { Cookie: s.cookie, "User-Agent": UA });
}

/** Today's move and market cap for many symbols in a few calls; empty when Yahoo refuses. */
async function batchQuotes(symbols: string[]): Promise<Map<string, Live>> {
  const out = new Map<string, Live>();
  try {
    for (let i = 0; i < symbols.length; i += 50) {
      const part = symbols.slice(i, i + 50);
      const j = (await withCrumb(`/v7/finance/quote?symbols=${part.map(encodeURIComponent).join(",")}&fields=regularMarketPrice,regularMarketChangePercent,marketCap,currency,shortName`)) as {
        quoteResponse?: { result?: { symbol: string; regularMarketPrice?: number; regularMarketChangePercent?: number; marketCap?: number; currency?: string; shortName?: string }[] };
      } | null;
      for (const q of j?.quoteResponse?.result ?? []) {
        out.set(q.symbol, {
          change: typeof q.regularMarketChangePercent === "number" ? q.regularMarketChangePercent / 100 : null,
          price: q.regularMarketPrice ?? null,
          currency: q.currency ?? "",
          cap: typeof q.marketCap === "number" && q.marketCap > 0 ? q.marketCap : null,
          name: q.shortName,
        });
      }
    }
  } catch {
    session = null;
  }
  return out;
}

/** Runs fn over items, at most n at a time. */
async function pool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

/** Moves over the range for each symbol: the batch quote for today, one chart per symbol otherwise (or as fallback). */
async function moves(symbols: string[], range: Range): Promise<{ live: Map<string, Live>; caps: boolean }> {
  const live = range === "1d" ? await batchQuotes(symbols) : new Map<string, Live>();
  const caps = symbols.some((s) => live.get(s)?.cap);
  const missing = symbols.filter((s) => live.get(s)?.change == null);
  await pool(missing, 8, async (s) => {
    const q = await getQuote(s, range).catch(() => null);
    const prev = live.get(s);
    live.set(s, { change: q?.change ?? null, price: q?.price ?? prev?.price ?? null, currency: q?.currency ?? prev?.currency ?? "", cap: prev?.cap ?? null });
  });
  return { live, caps };
}

type FundData = { holdings: [string, string, number][]; sectors: { name: string; pct: number }[] };
async function fundData(symbol: string): Promise<FundData | null> {
  try {
    const j = (await withCrumb(`/v10/finance/quoteSummary/${encodeURIComponent(symbol)}?modules=topHoldings`)) as {
      quoteSummary?: { result?: { topHoldings?: { holdings?: { symbol?: string; holdingName?: string; holdingPercent?: { raw?: number } }[]; sectorWeightings?: Record<string, { raw?: number }>[] } }[] };
    } | null;
    const th = j?.quoteSummary?.result?.[0]?.topHoldings;
    const holdings = (th?.holdings ?? [])
      .filter((h) => h.symbol && typeof h.holdingPercent?.raw === "number" && h.holdingPercent.raw > 0)
      .map((h) => [h.symbol!, h.holdingName ?? h.symbol!, h.holdingPercent!.raw! * 100] as [string, string, number]);
    if (!holdings.length) return null;
    const sectors = (th?.sectorWeightings ?? [])
      .flatMap((o) => Object.entries(o))
      .filter(([, v]) => typeof v?.raw === "number" && v.raw! > 0.001)
      .map(([k, v]) => ({ name: SECTOR_NAMES[k] ?? k, pct: v.raw! * 100 }))
      .sort((a, b) => b.pct - a.pct);
    return { holdings, sectors };
  } catch {
    session = null;
    return null;
  }
}
const SECTOR_NAMES: Record<string, string> = {
  realestate: "Real estate",
  consumer_cyclical: "Consumer cyclical",
  basic_materials: "Materials",
  consumer_defensive: "Consumer staples",
  technology: "Technology",
  communication_services: "Communication",
  financial_services: "Financials",
  utilities: "Utilities",
  industrials: "Industrials",
  energy: "Energy",
  healthcare: "Health care",
};

/** Change of a group, weighted by tile size. */
export function weightedChange(tiles: { weight: number; change: number | null }[]) {
  const known = tiles.filter((t) => t.change != null);
  const w = known.reduce((a, t) => a + t.weight, 0);
  return w ? known.reduce((a, t) => a + t.weight * t.change!, 0) / w : null;
}

export function bestWorst(tiles: Tile[], n = 3) {
  const known = tiles.filter((t) => t.change != null).sort((a, b) => b.change! - a.change!);
  return { best: known.slice(0, n).filter((t) => t.change! > 0), worst: known.slice(-n).reverse().filter((t) => t.change! < 0) };
}

const memo = new Map<string, { at: number; value: Heatmap }>();

export async function buildHeatmap(id: string, range: Range): Promise<Heatmap | null> {
  const def = MAPS.find((m) => m.id === id);
  if (!def) return null;
  const key = `${id}:${range}`;
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < (range === "1d" ? 120_000 : 600_000)) return hit.value;

  let value: Heatmap;
  if (def.kind === "region") {
    const all = Object.values(def.sectors).flat();
    const { live, caps } = await moves(all.map((s) => s[0]), range);
    const groups: Group[] = Object.entries(def.sectors).map(([name, stocks]) => {
      const tiles = stocks
        .map(([symbol, nm, capBn]) => {
          const l = live.get(symbol);
          return { symbol, name: nm, weight: !def.equal && caps && l?.cap ? l.cap / 1e9 : capBn, change: l?.change ?? null, price: l?.price ?? null, currency: l?.currency ?? "" };
        })
        .sort((a, b) => b.weight - a.weight);
      return { name, weight: tiles.reduce((a, t) => a + t.weight, 0), change: weightedChange(tiles), tiles };
    });
    groups.sort((a, b) => b.weight - a.weight);
    value = { id, kind: "region", title: def.title, about: def.about, groups, ...bestWorst(groups.flatMap((g) => g.tiles)), liveSizes: caps && !def.equal, equal: def.equal, at: Date.now() };
  } else {
    const fd = await fundData(def.symbol);
    const holdings = fd?.holdings ?? def.holdings;
    const { live } = await moves([def.symbol, ...holdings.map((h) => h[0])], range);
    const tiles: Tile[] = holdings
      .map(([symbol, nm, pct]) => {
        const l = live.get(symbol);
        return { symbol, name: def.holdings.find((h) => h[0] === symbol)?.[1] ?? nm, weight: pct, change: l?.change ?? null, price: l?.price ?? null, currency: l?.currency ?? "" };
      })
      .sort((a, b) => b.weight - a.weight);
    const shown = tiles.reduce((a, t) => a + t.weight, 0);
    const f = live.get(def.symbol);
    value = {
      id,
      kind: "etf",
      title: def.title,
      about: def.about,
      groups: [{ name: `Top ${tiles.length} holdings · ${shown.toFixed(1)} % of the fund`, weight: shown, change: weightedChange(tiles), tiles }],
      ...bestWorst(tiles),
      shown,
      fund: { symbol: def.symbol, change: f?.change ?? null, price: f?.price ?? null, currency: f?.currency ?? "" },
      sectors: fd?.sectors.length ? fd.sectors : undefined,
      liveSizes: Boolean(fd),
      liveHoldings: Boolean(fd),
      at: Date.now(),
    };
  }
  memo.set(key, { at: Date.now(), value });
  return value;
}

export { squarify } from "./treemap";
