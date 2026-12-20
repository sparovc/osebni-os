import { headerRow, type Cell, type Sheet } from "./plan";

/**
 * Monthly budget: spending comes from a transactions table in the financial plan (date + amount) and from
 * expenses entered on the site; the limit is set on the site or read from a budget table in the plan
 * (category + planned amount).
 */
export type Spend = {
  id: string;
  source: "manual" | "plan";
  day: string; // YYYY-MM-DD
  amount: number; // always positive
  category: string;
  note: string;
  /** expense (default), income, or a transfer (to savings, investments, another account): not spending. */
  kind?: "expense" | "income" | "transfer";
};

const norm = (c: Cell) =>
  typeof c === "string"
    ? c.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim()
    : "";

// Column names in English and Slovenian (without accents).
const DATE = /^(date|datum|dan|day|datum transakcije|transaction date)$/;
const AMOUNT = /^(amount|znesek|vrednost|cena|value|sum|vsota|eur|€|znesek \(?(eur|€)\)?)$/;
const EXPENSE = /^(expense|expenses|spent|odhodek|odhodki|strosek|stroski|izdatek|izdatki|poraba|odliv)( \(?(eur|€)\)?)?$/;
const INCOME_COL = /^(income|prihodek|prihodki|priliv|dohodek)( \(?(eur|€)\)?)?$/;
const CATEGORY = /^(category|kategorija|skupina|namen)$/;
// "Vrsta" is the kind of row (Prihodek / Odhodek / Prenos) when its values say so, else a category.
const VRSTA = /^(vrsta|kind)$/;
const TYPE_VALUE = /^(prihodek|prihodki|odhodek|odhodki|prenos|prenosi|income|expense|expenses|transfer|in|out|priliv|odliv)$/;
const SUB = /^(podkategorija|subcategory|sub-category|sub category)$/;
const ACCOUNT = /^(racun|account|z racuna|from account)$/;
const TO_ACCOUNT = /^(na racun|to account)\b/;
const NOTE = /^(description|opis|note|opomba|komentar|naziv|kaj|trgovina|merchant|payee)$/;
const TYPE = /^(type|tip|vrsta transakcije|prihodek\/odhodek|in\/out)$/;
const PLANNED = /^(budget|proracun|limit|plan|planned|nacrtovano|predvideno|mesecni proracun|mesecno|monthly)( \(?(eur|€)\)?)?$/;

const INCOME_WORD = /prihod|placa|stipendij|income|salary|dohod|priliv|honorar|nakazilo prejeto|refund|vracilo/;
const EXPENSE_WORD = /odhod|strosek|izdat|expense|odliv|poraba|out\b|nakup/;
const TRANSFER_WORD = /prenos|transfer|varcev|saving|nalozb|invest|vlaganj|med racun|depozit|etf|delnic/;
// Sheets that hold transactions, and ones that never do (a savings or income plan, holdings, a budget).
const SPEND_SHEET = /transakc|transaction|odhod|strosk|expens|poraba|izpisek|promet/;
const OTHER_SHEET = /prihod|income|varcev|saving|nalozb|invest|portfel|portfolio|proracun|budget|plan/;
const TOTAL = /^(skupaj|total|sum|vsota|sestevek)\b/;

const num = (c: Cell): number | null => (typeof c === "number" && Number.isFinite(c) ? c : null);

/** "2026-12-03", "3.12.2026" or "3. 12. 2026" → "2026-12-03"; null otherwise. */
export function dayOf(c: Cell): string | null {
  if (typeof c !== "string") return null;
  const s = c.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = s.match(/^(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})$/);
  return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : null;
}

type Cols = Partial<Record<"date" | "amount" | "expense" | "income" | "category" | "note" | "type" | "planned" | "vrsta" | "sub" | "account" | "toAccount", number>>;
function columns(header: Cell[]): Cols {
  const col: Cols = {};
  header.forEach((c, i) => {
    const n = norm(c);
    const set = (k: keyof Cols) => col[k] === undefined && (col[k] = i);
    if (DATE.test(n)) set("date");
    else if (EXPENSE.test(n)) set("expense");
    else if (INCOME_COL.test(n)) set("income");
    else if (AMOUNT.test(n)) set("amount");
    else if (CATEGORY.test(n)) set("category");
    else if (VRSTA.test(n)) set("vrsta");
    else if (SUB.test(n)) set("sub");
    else if (TO_ACCOUNT.test(n)) set("toAccount");
    else if (ACCOUNT.test(n)) set("account");
    else if (TYPE.test(n)) set("type");
    else if (PLANNED.test(n)) set("planned");
    else if (NOTE.test(n)) set("note");
  });
  return col;
}

type Kind = NonNullable<Spend["kind"]>;

/** What a row is: the type column decides ("Odhodek", "Prihodek", "Prenos"), else the sign, else words. */
function rowKind(type: string, label: string, a: number, signed: boolean): Kind | null {
  let k: Kind | null;
  if (type)
    k = TRANSFER_WORD.test(type)
      ? "transfer"
      : EXPENSE_WORD.test(type)
        ? "expense"
        : INCOME_WORD.test(type)
          ? "income"
          : a < 0
            ? "expense"
            : null;
  else if (signed) k = a < 0 ? "expense" : "income";
  else k = INCOME_WORD.test(label) ? "income" : "expense";
  // Money put into savings or investments is moved, not spent.
  if (k === "expense" && TRANSFER_WORD.test(label)) k = "transfer";
  return k;
}

/**
 * Transactions in the plan: the sheet with a date column and an amount (or expense) column, preferring one
 * called like "Transakcije" and never a savings, income or budget sheet. Each row is an expense, income or
 * transfer: a type column decides; else the sign when amounts are signed; else words like "plača" or
 * "varčevanje" in the category (in the description only when a row has no category).
 */
export function findSpending(sheets: Sheet[]): { sheet: string; items: Spend[] } | null {
  const ranked = sheets
    .map((s, i) => {
      const n = norm(s.name);
      return { s, i, score: SPEND_SHEET.test(n) ? 2 : OTHER_SHEET.test(n) ? -1 : 0 };
    })
    .filter((x) => x.score >= 0)
    .sort((a, b) => b.score - a.score || a.i - b.i);
  for (const { s } of ranked) {
    const h = headerRow(s.rows);
    const col = columns(s.rows[h] ?? []);
    if (col.date === undefined || (col.amount === undefined && col.expense === undefined)) continue;
    const body = s.rows.slice(h + 1);
    if (col.vrsta !== undefined) {
      const vals = body.map((r) => norm(r[col.vrsta!])).filter(Boolean);
      if (col.type === undefined && vals.length && vals.filter((v) => TYPE_VALUE.test(v)).length / vals.length >= 0.6) col.type = col.vrsta;
      else if (col.category === undefined) col.category = col.vrsta;
    }
    const text = (row: Cell[], k: keyof Cols) => (col[k] !== undefined ? String(row[col[k]!] ?? "").trim() : "");
    const signed = col.amount !== undefined && body.some((r) => (num(r[col.amount!]) ?? 0) < 0);
    const items: Spend[] = [];
    body.forEach((row, i) => {
      if (items.length >= 5000) return;
      const day = dayOf(row[col.date!]);
      if (!day) return;
      const category = text(row, "category");
      const desc = text(row, "note");
      if (TOTAL.test(norm(desc || category))) return;
      // The category says what a row is ("Plača", "Hrana", "Varčevanje"); the description only without one.
      const label = norm(category) || norm(desc);
      let amount: number | null = null;
      let kind: Kind | null = null;
      if (col.expense !== undefined) {
        const e = num(row[col.expense]);
        const inc = col.income !== undefined ? num(row[col.income]) : null;
        if (e) {
          amount = Math.abs(e);
          kind = TRANSFER_WORD.test(label) ? "transfer" : "expense";
        } else if (inc) {
          amount = Math.abs(inc);
          kind = "income";
        }
      } else {
        const a = num(row[col.amount!]);
        if (a === null || a === 0) return;
        amount = Math.abs(a);
        kind = rowKind(col.type !== undefined ? norm(row[col.type]) : "", label, a, signed);
      }
      if (!amount || !kind) return;
      // Shown under the category: the description and sub-category, and for a transfer where it went.
      const from = text(row, "account");
      const to = text(row, "toAccount");
      const note = [desc, text(row, "sub"), kind === "transfer" && to ? `${from ? `${from} ` : ""}→ ${to}` : ""].filter(Boolean).join(" · ");
      items.push({ id: `plan:${s.name}:${h + 1 + i}`, source: "plan", day, amount: Math.round(amount * 100) / 100, category: category.slice(0, 40), note: note.slice(0, 80), kind });
    });
    if (items.length) return { sheet: s.name, items };
  }
  return null;
}

/** Monthly limits per category from a budget table in the plan (category + planned amount, no dates). */
export function findLimits(sheets: Sheet[]): { sheet: string; limits: Record<string, number> } | null {
  for (const s of sheets) {
    const h = headerRow(s.rows);
    const col = columns(s.rows[h] ?? []);
    if (col.category === undefined && col.note === undefined) continue;
    const amount = col.planned;
    if (amount === undefined || col.date !== undefined) continue;
    const limits: Record<string, number> = {};
    for (const row of s.rows.slice(h + 1)) {
      const name = String(row[col.category ?? col.note!] ?? "").trim();
      const v = num(row[amount]);
      if (!name || v === null || v <= 0 || TOTAL.test(norm(name)) || INCOME_WORD.test(norm(name))) continue;
      limits[name.slice(0, 40)] = (limits[name.slice(0, 40)] ?? 0) + v;
    }
    if (Object.keys(limits).length) return { sheet: s.name, limits };
  }
  return null;
}

const PLAN_COL = /^(nacrt|plan|planned|budget|proracun|limit|nacrtovano|predvideno)( \(?(eur|€)\)?)?$/;
const SPENT_COL = /^(porabljeno|poraba|spent|dejansko|actual)\b/;
const CAT_COL = /^(kategorija|category)$/;

/** Whether a cell names a month other than "YYYY-MM": a date, or "november 2026". */
function otherMonth(c: Cell, month: string): boolean {
  if (typeof c !== "string" || isMonthCell(c, month)) return false;
  if (dayOf(c)) return true;
  const m = norm(c).match(/^([a-z]+)\.?\s+(\d{4})$/);
  return !!m && MONTHS.some(([sl, en]) => m[1].startsWith(sl) || m[1].startsWith(en));
}

/**
 * This month's plan per category from a table like the "Ta mesec" one on an overview sheet: a header with
 * Kategorija, Načrt and Porabljeno. A month named just above it ("december 2026") must be this month.
 */
export function findMonthLimits(sheets: Sheet[], month: string): { sheet: string; limits: Record<string, number> } | null {
  const ranked = [...sheets].sort((a, b) => Number(OVERVIEW_SHEET.test(norm(b.name))) - Number(OVERVIEW_SHEET.test(norm(a.name))));
  for (const s of ranked) {
    const rows = s.rows;
    for (let r = 0; r < Math.min(rows.length, 400); r++) {
      const head = rows[r].map(norm);
      const kc = head.findIndex((x) => CAT_COL.test(x));
      const pc = head.findIndex((x) => PLAN_COL.test(x));
      const sc = head.findIndex((x) => SPENT_COL.test(x));
      if (kc < 0 || pc < 0 || sc < 0) continue;
      // Only the table's own columns: charts and other tables may sit beside it.
      const lo = Math.min(kc, pc, sc);
      const hi = Math.max(kc, pc, sc) + 3;
      const near = rows.slice(Math.max(0, r - 3), r).flatMap((x) => x.slice(lo, hi + 1));
      if (near.some((c) => otherMonth(c, month)) && !near.some((c) => isMonthCell(c, month))) continue;
      const limits: Record<string, number> = {};
      for (const row of rows.slice(r + 1, r + 80)) {
        const name = typeof row[kc] === "string" ? String(row[kc]).trim() : "";
        if (TOTAL.test(norm(name))) break;
        const v = num(row[pc]);
        if (!name || v === null || v <= 0 || INCOME_WORD.test(norm(name)) || TRANSFER_WORD.test(norm(name))) continue;
        limits[name.slice(0, 40)] = (limits[name.slice(0, 40)] ?? 0) + v;
      }
      if (Object.keys(limits).length) return { sheet: s.name, limits };
    }
  }
  return null;
}

export type BudgetView = {
  month: string; // YYYY-MM
  limit: number | null;
  limitSource: "manual" | "plan" | "income" | null;
  spent: number;
  left: number | null;
  daysLeft: number; // including today
  perDay: number | null; // what is left per remaining day
  categories: { name: string; spent: number; limit: number | null }[];
  recent: Spend[];
  planSheet: string | null;
  income: number;
  transfers: number;
};

const round = (v: number) => Math.round(v * 100) / 100;

/** The month's figures from all spending, the limits and today's date (YYYY-MM-DD, local). */
export function summarize(
  items: Spend[],
  today: string,
  opts: { month?: string; limit?: number | null; limits?: Record<string, number>; limitSource?: "manual" | "plan" | null; planSheet?: string | null } = {},
): BudgetView {
  const month = opts.month ?? today.slice(0, 7);
  const all = items.filter((s) => s.day.startsWith(month));
  const inMonth = all.filter((s) => (s.kind ?? "expense") === "expense");
  const sum = (k: Spend["kind"]) => round(all.filter((s) => s.kind === k).reduce((a, s) => a + s.amount, 0));
  const income = sum("income");
  const transfers = sum("transfer");
  const spent = round(inMonth.reduce((a, s) => a + s.amount, 0));
  const limits = opts.limits ?? {};
  const set = opts.limit ?? (Object.keys(limits).length ? round(Object.values(limits).reduce((a, b) => a + b, 0)) : null);
  // Without a budget, the month's income less what was moved to savings is what there is to spend.
  const fromIncome = set === null && income - transfers > 0;
  const limit = fromIncome ? round(income - transfers) : set;
  const [y, m] = month.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const daysLeft = today.startsWith(month) ? daysInMonth - Number(today.slice(8, 10)) + 1 : month > today ? daysInMonth : 0;
  const left = limit === null ? null : round(limit - spent);
  // Categories match whatever the capitals ("hrana" = "Hrana"); the limit's spelling, else the first seen, is shown.
  const key = (n: string) => n.trim().toLowerCase();
  const cats = new Map<string, { name: string; spent: number; limit: number | null }>();
  for (const [name, limit] of Object.entries(limits)) cats.set(key(name), { name, spent: 0, limit });
  for (const s of inMonth) {
    const name = s.category.trim() || "Other";
    const c = cats.get(key(name)) ?? { name, spent: 0, limit: null };
    c.spent += s.amount;
    cats.set(key(name), c);
  }
  const categories = [...cats.values()]
    .map((c) => ({ ...c, spent: round(c.spent) }))
    .sort((a, b) => b.spent - a.spent || (b.limit ?? 0) - (a.limit ?? 0));
  return {
    month,
    limit,
    limitSource: limit === null ? null : fromIncome ? "income" : opts.limitSource ?? (opts.limit != null ? "manual" : "plan"),
    spent,
    left,
    daysLeft,
    perDay: left !== null && daysLeft > 0 ? round(Math.max(0, left) / daysLeft) : null,
    categories,
    // Every change of the month, newest first.
    recent: [...all].sort((a, b) => b.day.localeCompare(a.day)).slice(0, 500),
    planSheet: opts.planSheet ?? null,
    income,
    transfers,
  };
}

// ---- start and current balance ---------------------------------------------------------------------

const START = /^(zacetno stanje|zacetno|zacetek meseca|stanje na zacetku|stanje ob zacetku|prenos iz prejsnjega|opening balance|opening|starting balance|start balance)\b/;
const CURRENT = /^(trenutno stanje|trenutno|koncno stanje|koncno|stanje na racunu|stanje|current balance|closing balance|balance|saldo)\b/;
const OVERVIEW_SHEET = /pregled|overview|povzetek|summary|stanje/;
const MONTHS = [
  ["jan", "jan"], ["feb", "feb"], ["mar", "mar"], ["apr", "apr"], ["maj", "may"], ["jun", "jun"],
  ["jul", "jul"], ["avg", "aug"], ["sep", "sep"], ["okt", "oct"], ["nov", "nov"], ["dec", "dec"],
];

/** Whether a cell names the month "YYYY-MM": a date in it, "12/2026", "2026-12" or "December (2026)". */
export function isMonthCell(c: Cell, month: string): boolean {
  if (c === null || typeof c === "boolean") return false;
  const [y, m] = month.split("-");
  if (typeof c === "number") return false;
  const d = dayOf(c);
  if (d) return d.startsWith(month);
  const s = norm(c);
  if (s.startsWith(month)) return true;
  const mm = s.match(/^(\d{1,2})\s*[./-]\s*(\d{4})$/);
  if (mm) return Number(mm[1]) === Number(m) && mm[2] === y;
  const [sl, en] = MONTHS[Number(m) - 1];
  if (!(s.startsWith(sl) || s.startsWith(en))) return false;
  const year = s.match(/\b(\d{4}|\d{2})\b/);
  return !year || year[1] === y || year[1] === y.slice(2);
}

/** The first number right of a label in its row (or just below it). */
function besideOf(rows: Cell[][], r: number, c: number): number | null {
  for (let j = c + 1; j < Math.min(rows[r].length, c + 6); j++) {
    const v = num(rows[r][j]);
    if (v !== null) return v;
    if (typeof rows[r][j] === "string" && String(rows[r][j]).trim()) break;
  }
  return num(rows[r + 1]?.[c] ?? null);
}

const FORECAST = /^(napoved stanja ob koncu (tekocega )?meseca|napoved ob koncu meseca|stanje ob koncu meseca \(?napoved|forecast end of month|end of month forecast|projected balance)/;
const ACCOUNT_COL = /^(racun|racuni|account|accounts)$/;

/** Which month a label like "Začetno stanje (december 2026)" names: this one, another, or none. */
function labelMonth(label: string, month: string): "this" | "other" | null {
  const m = label.match(/\b([a-z]{3,})\.?\s+(\d{4})\b/);
  if (!m) return null;
  const c = `${m[1]} ${m[2]}`;
  return isMonthCell(c, month) ? "this" : otherMonth(c, month) ? "other" : null;
}

export type Balances = {
  sheet: string;
  start: number | null;
  current: number | null;
  /** the plan's own forecast for the end of the month */
  forecast?: number;
  /** each account at the start of the month and now ("Stanje po računih") */
  accounts?: { name: string; start: number | null; current: number | null }[];
};

/**
 * The month's start and current balance as the plan states them, from an overview sheet ("Pregled") first:
 * a table by month with columns like "Začetno stanje" / "Končno stanje" (the row of this month), or labels
 * with the amount beside them. Labels that say "now" (current balance, forecast, accounts) count only for the
 * running month (isNow), and a label naming another month ("Začetno stanje (november 2026)") never counts.
 */
export function findBalances(sheets: Sheet[], month: string, isNow = true): Balances | null {
  const ranked = sheets
    .map((s, i) => ({ s, i, score: OVERVIEW_SHEET.test(norm(s.name)) ? 1 : SPEND_SHEET.test(norm(s.name)) ? -1 : 0 }))
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map((x) => x.s);
  for (const s of ranked) {
    const rows = s.rows;
    // A table by month: a header with start/end columns, and a row for this month named left of them.
    for (let h = 0; h < Math.min(rows.length, 30); h++) {
      const head = rows[h].map(norm);
      const sc = head.findIndex((x) => START.test(x));
      const cc = head.findIndex((x, i) => i !== sc && !START.test(x) && CURRENT.test(x));
      if (sc < 0 && cc < 0) continue;
      const first = Math.min(...[sc, cc].filter((i) => i >= 0));
      const row = rows.slice(h + 1).find((r) => r.slice(0, first).some((c) => isMonthCell(c, month)));
      if (!row) continue;
      const start = sc >= 0 ? num(row[sc]) : null;
      const current = cc >= 0 ? num(row[cc]) : null;
      if (start !== null || current !== null) return { sheet: s.name, start, current };
    }
    // Labels with the amount beside them.
    let start: number | null = null;
    let current: number | null = null;
    let forecast: number | null = null;
    rows.slice(0, 200).forEach((r, i) =>
      r.forEach((c, j) => {
        const n = norm(c);
        // A label without a month means the running one, so for any other month it must name it.
        const named = n ? labelMonth(n, month) : null;
        if (!n || named === "other" || (!isNow && named !== "this")) return;
        if (start === null && START.test(n)) start = besideOf(rows, i, j);
        else if (isNow && current === null && CURRENT.test(n)) current = besideOf(rows, i, j);
        else if (isNow && forecast === null && FORECAST.test(n)) forecast = besideOf(rows, i, j);
      }),
    );
    if (start !== null || current !== null) {
      const accounts = isNow ? accountTable(rows) : [];
      return { sheet: s.name, start, current, ...(forecast !== null ? { forecast } : {}), ...(accounts.length ? { accounts } : {}) };
    }
  }
  return null;
}

/** A table of accounts: "Račun | Začetno stanje | Trenutno stanje", rows up to "Skupaj". */
function accountTable(rows: Cell[][]): NonNullable<Balances["accounts"]> {
  for (let h = 0; h < Math.min(rows.length, 200); h++) {
    const head = rows[h].map(norm);
    const ac = head.findIndex((x) => ACCOUNT_COL.test(x));
    const sc = head.findIndex((x) => START.test(x));
    const cc = head.findIndex((x, i) => i !== sc && !START.test(x) && CURRENT.test(x));
    if (ac < 0 || (sc < 0 && cc < 0)) continue;
    const out: NonNullable<Balances["accounts"]> = [];
    for (const r of rows.slice(h + 1, h + 30)) {
      const name = typeof r[ac] === "string" ? String(r[ac]).trim() : "";
      if (!name || TOTAL.test(norm(name))) break;
      const start = sc >= 0 ? num(r[sc]) : null;
      const current = cc >= 0 ? num(r[cc]) : null;
      if (start !== null || current !== null) out.push({ name: name.slice(0, 40), start, current });
    }
    if (out.length) return out.slice(0, 12);
  }
  return [];
}
