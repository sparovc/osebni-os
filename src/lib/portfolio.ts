import { headerRow, type Cell, type Sheet } from "./plan";

/**
 * A holding: a priced one has a Yahoo symbol and a quantity; one without a symbol (a savings
 * account, a fund Yahoo doesn't know) carries its value in EUR.
 * cost: average buy price per unit, in the quote's currency. invested: total paid, in EUR.
 */
export type Holding = {
  id: string;
  source: "manual" | "plan";
  symbol: string | null;
  name: string;
  quantity: number | null;
  cost: number | null;
  invested: number | null;
  value: number | null;
  sheet?: string;
};

const norm = (c: Cell) =>
  typeof c === "string"
    ? c.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim()
    : "";

// Column names people use, in English and Slovenian (without accents).
const COLS: Record<
  "symbol" | "name" | "quantity" | "cost" | "invested" | "value",
  RegExp
> = {
  symbol: /^(ticker|symbol|simbol|oznaka|kratica|ticker symbol)$/,
  name: /^(name|naziv|ime|nalozba|nalozbe|sredstvo|asset|holding|instrument|etf|delnica|vrednostni papir|security|fund|sklad)$/,
  quantity:
    /^(quantity|qty|shares|units|kolicina|stevilo( enot| delnic)?|kosi?|enote|st\.? (enot|delnic))$/,
  cost: /^(avg\.? (price|cost)|average (price|cost)|buy price|purchase price|cost per (share|unit)|nakupna cena|povprecna (nakupna )?cena|cena nakupa|nabavna cena)$/,
  invested:
    /^(invested|cost basis|total cost|vlozeno|investirano|vlozek|nabavna vrednost|vlozena sredstva)$/,
  value:
    /^(value|current value|market value|vrednost|trenutna vrednost|trzna vrednost|stanje|znesek)( ?\(?(eur|€)\)?)?$/,
};

const num = (c: Cell): number | null =>
  typeof c === "number" && Number.isFinite(c) ? c : null;
const SYMBOL = /^[A-Za-z0-9^.=\-]{1,20}$/;
const TOTAL = /^(skupaj|total|sum|vsota|sestevek)\b/;

/** Holdings found in a financial-plan workbook: the first table with a symbol + quantity, or a name + value column. */
export function findHoldings(sheets: Sheet[]): Holding[] {
  for (const s of sheets) {
    const h = headerRow(s.rows);
    const header = s.rows[h] ?? [];
    const col: Partial<Record<keyof typeof COLS, number>> = {};
    header.forEach((c, i) => {
      const n = norm(c);
      for (const k of Object.keys(COLS) as (keyof typeof COLS)[])
        if (col[k] === undefined && COLS[k].test(n)) col[k] = i;
    });
    const priced = col.symbol !== undefined && col.quantity !== undefined;
    const valued =
      (col.name !== undefined || col.symbol !== undefined) &&
      col.value !== undefined;
    if (!priced && !valued) continue;
    const out: Holding[] = [];
    for (let r = h + 1; r < s.rows.length && out.length < 60; r++) {
      const row = s.rows[r];
      if (!row || row.every((c) => c === null)) {
        if (out.length) break; // end of the table
        continue;
      }
      const label = String(row[col.name ?? col.symbol ?? 0] ?? "").trim();
      if (TOTAL.test(norm(label))) break;
      const symRaw =
        col.symbol !== undefined ? String(row[col.symbol] ?? "").trim() : "";
      const symbol =
        symRaw && SYMBOL.test(symRaw) ? symRaw.toUpperCase() : null;
      const quantity =
        col.quantity !== undefined ? num(row[col.quantity]) : null;
      const value = col.value !== undefined ? num(row[col.value]) : null;
      const name =
        (col.name !== undefined ? String(row[col.name] ?? "").trim() : "") ||
        symbol ||
        "";
      if (!name) continue;
      if (!(symbol && quantity) && value === null) continue;
      out.push({
        id: `plan:${s.name}:${r}`,
        source: "plan",
        symbol: symbol && quantity ? symbol : null,
        name: name.slice(0, 80),
        quantity: symbol && quantity ? quantity : null,
        cost: col.cost !== undefined ? num(row[col.cost]) : null,
        invested: col.invested !== undefined ? num(row[col.invested]) : null,
        value: symbol && quantity ? null : value,
        sheet: s.name,
      });
    }
    if (out.length) return out;
  }
  return [];
}

export type PricedQuote = {
  price: number;
  currency: string;
  change: number;
  name: string;
} | null;

export type Position = Holding & {
  price: number | null;
  currency: string;
  valueEur: number | null;
  dayEur: number | null;
  dayPct: number | null;
  plEur: number | null;
  plPct: number | null;
  weight: number;
};

/** Yahoo quotes some London prices in pence ("GBp"). */
/** Pence and US cents (Yahoo's GBp/GBX and USX, e.g. grains and coffee futures) to whole units. */
export function normalizeCurrency(price: number, currency: string) {
  return currency === "GBp" || currency === "GBX"
    ? { price: price / 100, currency: "GBP" }
    : currency === "USX" || currency === "USc"
      ? { price: price / 100, currency: "USD" }
      : { price, currency: currency || "EUR" };
}

/**
 * Values holdings in EUR. quotes: by symbol; fx: units of a currency per 1 EUR (e.g. USD 1.08).
 * A holding whose price or exchange rate is missing keeps a null value and is left out of the total.
 */
export function valuate(
  holdings: Holding[],
  quotes: Record<string, PricedQuote>,
  fx: Record<string, number>,
) {
  const rate = (cur: string) => (cur === "EUR" ? 1 : (fx[cur] ?? null));
  const rows: Position[] = holdings.map((h) => {
    if (!h.symbol) {
      const v = h.value;
      const pl = v != null && h.invested ? v - h.invested : null;
      return {
        ...h,
        price: null,
        currency: "EUR",
        valueEur: v,
        dayEur: null,
        dayPct: null,
        plEur: pl,
        plPct: pl != null && h.invested ? pl / h.invested : null,
        weight: 0,
      };
    }
    const q = quotes[h.symbol];
    if (!q || h.quantity == null)
      return {
        ...h,
        price: null,
        currency: "",
        valueEur: null,
        dayEur: null,
        dayPct: null,
        plEur: null,
        plPct: null,
        weight: 0,
      };
    const { price, currency } = normalizeCurrency(q.price, q.currency);
    const r = rate(currency);
    const native = price * h.quantity;
    const valueEur = r ? native / r : null;
    const dayPct = q.change;
    const dayEur = valueEur != null ? valueEur - valueEur / (1 + dayPct) : null;
    const investedEur =
      h.invested ?? (h.cost != null && r ? (h.cost * h.quantity) / r : null);
    const plEur =
      valueEur != null && investedEur ? valueEur - investedEur : null;
    return {
      ...h,
      name: h.name || q.name,
      price,
      currency,
      valueEur,
      dayEur,
      dayPct,
      plEur,
      plPct: plEur != null && investedEur ? plEur / investedEur : null,
      weight: 0,
    };
  });
  const total = rows.reduce((s, r) => s + (r.valueEur ?? 0), 0);
  for (const r of rows)
    r.weight = total > 0 && r.valueEur ? r.valueEur / total : 0;
  rows.sort((a, b) => (b.valueEur ?? -1) - (a.valueEur ?? -1));
  const day = rows.reduce((s, r) => s + (r.dayEur ?? 0), 0);
  const invested = rows.reduce(
    (s, r) =>
      s + (r.plEur != null && r.valueEur != null ? r.valueEur - r.plEur : 0),
    0,
  );
  const pl = rows.reduce((s, r) => s + (r.plEur ?? 0), 0);
  return {
    positions: rows,
    totalEur: total,
    dayEur: day,
    dayPct: total - day > 0 ? day / (total - day) : null,
    plEur: invested ? pl : null,
    plPct: invested ? pl / invested : null,
  };
}

export type Portfolio = ReturnType<typeof valuate> & {
  planSheet: string | null;
  missing: string[];
};
