/**
 * DIY: practical projects (room, car, builds, clothes) on a board: ideas → in progress → done, each with
 * steps and parts to buy with prices. Pure helpers (no database), so they can be tested.
 */

export const STATUSES = ["idea", "doing", "done"] as const;
export type DiyStatus = (typeof STATUSES)[number];
export const STATUS_LABEL: Record<DiyStatus, string> = { idea: "Ideas", doing: "In progress", done: "Done" };

export const CATEGORIES = [
  { id: "room", label: "Room" },
  { id: "car", label: "Car" },
  { id: "build", label: "Build / fix" },
  { id: "clothes", label: "Clothes" },
  { id: "tech", label: "Tech" },
  { id: "other", label: "Other" },
] as const;
export type DiyCategory = (typeof CATEGORIES)[number]["id"];

export type DiyItem = {
  id: string;
  project_id: string;
  type: "step" | "part";
  text: string;
  price: number | null;
  qty: number;
  link: string | null;
  done: boolean;
  done_at: string | null;
  from_ai: boolean;
};

export type DiyProject = {
  id: string;
  title: string;
  category: DiyCategory;
  status: DiyStatus;
  budget: number | null;
  note: string | null;
  link: string | null;
  due: string | null;
  started_at: string | null;
  done_at: string | null;
  created_at: string;
  items: DiyItem[];
};

const cents = (n: number) => Math.round(n * 100) / 100;
const cost = (i: Pick<DiyItem, "price" | "qty">) => (i.price ?? 0) * (i.qty || 1);

/**
 * A project's numbers: parts' total, what's bought (spent) and still to buy, parts without a price,
 * steps done of all, and whether the parts go over the budget.
 */
export function projectSums(p: Pick<DiyProject, "budget" | "items">) {
  const parts = p.items.filter((i) => i.type === "part");
  const steps = p.items.filter((i) => i.type === "step");
  const planned = cents(parts.reduce((s, i) => s + cost(i), 0));
  const spent = cents(parts.filter((i) => i.done).reduce((s, i) => s + cost(i), 0));
  return {
    planned,
    spent,
    toBuy: cents(planned - spent),
    unpriced: parts.filter((i) => i.price == null && !i.done).length,
    parts: parts.length,
    bought: parts.filter((i) => i.done).length,
    steps: steps.length,
    stepsDone: steps.filter((i) => i.done).length,
    over: p.budget != null && planned > p.budget ? cents(planned - p.budget) : null,
    next: steps.find((i) => !i.done)?.text ?? null,
  };
}

/** Across projects: spent this month and in all, and what's still to buy for ideas and projects in progress. */
export function totals(projects: DiyProject[], month: string) {
  let spentMonth = 0;
  let spentAll = 0;
  let toBuy = 0;
  for (const p of projects)
    for (const i of p.items) {
      if (i.type !== "part") continue;
      if (i.done) {
        spentAll += cost(i);
        if (i.done_at?.slice(0, 7) === month) spentMonth += cost(i);
      } else if (p.status === "doing") toBuy += cost(i);
    }
  return { spentMonth: cents(spentMonth), spentAll: cents(spentAll), toBuy: cents(toBuy) };
}

/** "12,50 €", "€12.5", "12 eur", "1.299,00" → 12.5 / 1299; null when it isn't a price. */
export function parsePrice(t: string): number | null {
  let s = t.replace(/\s|€|eur(os?)?|evr(ov|a)?/gi, "");
  if (!/^\d{1,3}([.,]\d{3})*([.,]\d{1,2})?$|^\d+([.,]\d{1,2})?$/.test(s)) return null;
  // The last separator followed by 1–2 digits is the decimal one; the others group thousands.
  const dec = s.match(/[.,](\d{1,2})$/);
  if (dec) s = s.slice(0, -dec[0].length).replace(/[.,]/g, "") + "." + dec[1];
  else s = s.replace(/[.,]/g, "");
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 && n <= 1_000_000 ? n : null;
}

/**
 * Steps or parts from pasted lines. A part line is "Name; price; qty" (also "Name 12,50 € x2", or a price at
 * the end); a step line is just its text. Bullets and numbers at the start are dropped.
 */
export function parseLines(text: string, type: "step" | "part") {
  const out: { text: string; price: number | null; qty: number }[] = [];
  for (const raw of text.split(/\r?\n/)) {
    let line = raw.replace(/^\s*(?:[-*•·]|\d+[.)]|\[[ xX]?\])\s*/, "").trim();
    if (!line || line.startsWith("#")) continue;
    let price: number | null = null;
    let qty = 1;
    if (type === "part") {
      const fields = line.split(/\s*[;|\t]\s*/);
      if (fields.length > 1) {
        line = fields[0];
        for (const f of fields.slice(1)) {
          const q = f.match(/^(?:x\s*)?(\d{1,3})\s*(?:x|kos\w*|pcs|pieces?)?$/i);
          const pr = parsePrice(f);
          if (/€|eur|evr|[.,]\d/i.test(f) && pr != null) price = pr;
          else if (q && fields.length > 2 && price != null) qty = Number(q[1]);
          else if (pr != null && price == null) price = pr;
          else if (q) qty = Number(q[1]);
        }
      } else {
        const q = line.match(/\s+(?:x\s*(\d{1,3})|(\d{1,3})\s*(?:x|kos\w*|pcs))$/i);
        if (q) {
          qty = Number(q[1] ?? q[2]);
          line = line.slice(0, q.index).trim();
        }
        const pm = line.match(/\s+[-–:]?\s*(€\s*\d[\d.,]*|\d[\d.,]*\s*(?:€|eur\w*|evr\w*))$/i);
        if (pm) {
          price = parsePrice(pm[1]);
          line = line.slice(0, pm.index).trim();
        }
      }
    }
    line = line.replace(/\s{2,}/g, " ").slice(0, 160);
    if (line) out.push({ text: line, price, qty: Math.max(1, Math.min(999, qty)) });
  }
  return out.slice(0, 60);
}

/** Money as "€12.50" or "€1,299". */
export const eur = (n: number) =>
  `€${n.toLocaleString("en-GB", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;

/** Keeps the AI's plan usable: short distinct strings, at most 12 steps and 15 parts, none already there. */
export function cleanPlan(raw: unknown, have: string[]) {
  const o = (raw && typeof raw === "object" ? raw : {}) as { steps?: unknown; parts?: unknown };
  const seen = new Set(have.map((h) => h.toLowerCase().trim()));
  const list = (v: unknown, max: number) =>
    (Array.isArray(v) ? v : [])
      .filter((x): x is string => typeof x === "string")
      .map((x) => x.replace(/\s+/g, " ").replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim().slice(0, 160))
      .filter((x) => {
        const k = x.toLowerCase();
        if (x.length < 3 || seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .slice(0, max);
  return { steps: list(o.steps, 12), parts: list(o.parts, 15) };
}
