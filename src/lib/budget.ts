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
  amount: number; // spent, always positive
  category: string;
  note: string;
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
const CATEGORY = /^(category|kategorija|vrsta|skupina|namen)$/;
const NOTE = /^(description|opis|note|opomba|komentar|naziv|kaj|trgovina|merchant|payee)$/;
const TYPE = /^(type|tip|vrsta transakcije|prihodek\/odhodek|in\/out)$/;
const PLANNED = /^(budget|proracun|limit|plan|planned|nacrtovano|predvideno|mesecni proracun|mesecno|monthly)( \(?(eur|€)\)?)?$/;

const INCOME_WORD = /prihod|placa|stipendij|income|salary|dohod|priliv|honorar|nakazilo prejeto|refund|vracilo/;
const EXPENSE_WORD = /odhod|strosek|izdat|expense|odliv|poraba|out\b|nakup/;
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

type Cols = Partial<Record<"date" | "amount" | "expense" | "income" | "category" | "note" | "type" | "planned", number>>;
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
    else if (TYPE.test(n)) set("type");
    else if (PLANNED.test(n)) set("planned");
    else if (NOTE.test(n)) set("note");
  });
  return col;
}

/**
 * Spending in the plan: the first sheet with a date column and an amount (or expense) column.
 * Which rows are spending: a type column ("odhodek"/"prihodek") decides; else negative amounts are
 * spending when there are any; else every row is, except ones that look like income (plača, štipendija…).
 */
export function findSpending(sheets: Sheet[]): { sheet: string; items: Spend[] } | null {
  for (const s of sheets) {
    const h = headerRow(s.rows);
    const col = columns(s.rows[h] ?? []);
    if (col.date === undefined || (col.amount === undefined && col.expense === undefined)) continue;
    const body = s.rows.slice(h + 1);
    const hasNegative = col.amount !== undefined && body.some((r) => (num(r[col.amount!]) ?? 0) < 0);
    const items: Spend[] = [];
    body.forEach((row, i) => {
      if (items.length >= 5000) return;
      const day = dayOf(row[col.date!]);
      if (!day) return;
      const category = col.category !== undefined ? String(row[col.category] ?? "").trim() : "";
      const note = col.note !== undefined ? String(row[col.note] ?? "").trim() : "";
      if (TOTAL.test(norm(note || category))) return;
      let spent: number | null = null;
      if (col.expense !== undefined) {
        const e = num(row[col.expense]);
        spent = e ? Math.abs(e) : null;
      } else {
        const a = num(row[col.amount!]);
        if (a === null || a === 0) return;
        const type = col.type !== undefined ? norm(row[col.type]) : "";
        if (type) spent = EXPENSE_WORD.test(type) ? Math.abs(a) : INCOME_WORD.test(type) ? null : a < 0 ? -a : null;
        else if (hasNegative) spent = a < 0 ? -a : null;
        else spent = INCOME_WORD.test(norm(category)) || INCOME_WORD.test(norm(note)) ? null : a;
      }
      if (!spent) return;
      items.push({ id: `plan:${s.name}:${h + 1 + i}`, source: "plan", day, amount: Math.round(spent * 100) / 100, category: category.slice(0, 40), note: note.slice(0, 80) });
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

export type BudgetView = {
  month: string; // YYYY-MM
  limit: number | null;
  limitSource: "manual" | "plan" | null;
  spent: number;
  left: number | null;
  daysLeft: number; // including today
  perDay: number | null; // what is left per remaining day
  categories: { name: string; spent: number; limit: number | null }[];
  recent: Spend[];
  planSheet: string | null;
};

const round = (v: number) => Math.round(v * 100) / 100;

/** The month's figures from all spending, the limits and today's date (YYYY-MM-DD, local). */
export function summarize(
  items: Spend[],
  today: string,
  opts: { month?: string; limit?: number | null; limits?: Record<string, number>; limitSource?: "manual" | "plan" | null; planSheet?: string | null } = {},
): BudgetView {
  const month = opts.month ?? today.slice(0, 7);
  const inMonth = items.filter((s) => s.day.startsWith(month));
  const spent = round(inMonth.reduce((a, s) => a + s.amount, 0));
  const limits = opts.limits ?? {};
  const limit = opts.limit ?? (Object.keys(limits).length ? round(Object.values(limits).reduce((a, b) => a + b, 0)) : null);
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
    limitSource: limit === null ? null : opts.limitSource ?? (opts.limit != null ? "manual" : "plan"),
    spent,
    left,
    daysLeft,
    perDay: left !== null && daysLeft > 0 ? round(Math.max(0, left) / daysLeft) : null,
    categories,
    recent: [...inMonth].sort((a, b) => b.day.localeCompare(a.day)).slice(0, 8),
    planSheet: opts.planSheet ?? null,
  };
}
