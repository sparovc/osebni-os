/** Quick add from the phone (Siri, Shortcuts, Scriptable): one line of text becomes tasks, events, notes, expenses or things to buy. */
import { randomBytes } from "node:crypto";
import { addDays, clean, ljNow, normalizeItems, ruleItems, systemPrompt, type InputItem } from "./aiParse";
import { DAY_RE } from "./http";
import { groqChat } from "./groq";

export type QuickItem =
  | InputItem
  | { type: "expense"; amount: number; category: string; note: string; date: string }
  | { type: "shop"; items: string[] };

/** What was saved; for the shopping list also how many were new (the rest were on it already). */
export type SavedItem = QuickItem & { added?: number };

/** The add key: separate from the widget key, and it can only add. Only its SHA-256 hash is stored. */
export const QUICK_KEY_RE = /^oosq_[A-Za-z0-9_-]{32}$/;
export const QUICK_TEXT_MAX = 500;
/** Adds a key may make in an hour, so a leaked key can't flood the account or use up the AI. */
export const QUICK_PER_HOUR = 40;

export function newQuickKey() {
  return `oosq_${randomBytes(24).toString("base64url")}`;
}

/** The key from "Authorization: Bearer oosq_…", or null. Never from the URL, so it stays out of logs. */
export function quickKeyFromRequest(req: Request) {
  const m = /^Bearer\s+(\S+)$/i.exec(req.headers.get("authorization") ?? "");
  return m && QUICK_KEY_RE.test(m[1]) ? m[1] : null;
}

/** The text sent: JSON { text } (a list is joined, as Shortcuts may send one), or the plain body. */
export async function quickText(req: Request): Promise<string> {
  let raw: unknown;
  try {
    const body = await req.text();
    if (/json/i.test(req.headers.get("content-type") ?? "") || /^\s*\{/.test(body)) {
      try {
        raw = (JSON.parse(body) as { text?: unknown })?.text;
      } catch {
        raw = body;
      }
    } else raw = body;
  } catch {
    return "";
  }
  if (Array.isArray(raw)) raw = raw.filter((x) => typeof x === "string").join(", ");
  return typeof raw === "string" ? raw.replace(/\s+/g, " ").trim().slice(0, QUICK_TEXT_MAX) : "";
}

const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();

/** The user's own spelling of a category if it is one of theirs, else the word with a capital letter. */
export function matchCategory(name: string, categories: string[]) {
  const n = clean(name, 40);
  if (!n) return "";
  const hit = categories.find((c) => fold(c) === fold(n));
  return hit ?? n[0].toUpperCase() + n.slice(1);
}

const money = (v: unknown) => {
  const n = typeof v === "string" ? Number(v.replace(/[€\s]/g, "").replace(",", ".")) : v;
  return typeof n === "number" && Number.isFinite(n) && n > 0 && n < 100_000 ? Math.round(n * 100) / 100 : null;
};

/** Checks and tidies what the AI returned, keeping its order; anything malformed is dropped. */
export function normalizeQuick(raw: unknown, today: string, categories: string[] = []): QuickItem[] {
  const list = raw && typeof raw === "object" && Array.isArray((raw as { items?: unknown }).items) ? (raw as { items: unknown[] }).items : [];
  const out: QuickItem[] = [];
  for (const it of list.slice(0, 10)) {
    if (!it || typeof it !== "object") continue;
    const o = it as Record<string, unknown>;
    if (o.type === "expense") {
      const amount = money(o.amount);
      if (!amount) continue;
      const day = typeof o.date === "string" && DAY_RE.test(o.date) && o.date <= today && o.date >= addDays(today, -60) ? o.date : today;
      out.push({ type: "expense", amount, category: matchCategory(String(o.category ?? ""), categories), note: clean(o.note, 80), date: day });
    } else if (o.type === "shop") {
      const items = (Array.isArray(o.items) ? o.items : [o.items ?? o.text]).map((x) => clean(x, 80)).filter(Boolean).slice(0, 20);
      if (items.length) out.push({ type: "shop", items });
    } else out.push(...normalizeItems({ items: [o] }, today));
  }
  return out;
}

const AMOUNT_RE = /€\s*(\d{1,5}(?:[.,]\d{1,2})?)|(\d{1,5}(?:[.,]\d{1,2})?)\s*(?:€|(?:eur|evr)(?:o|a|i|ov|ih)?\b)/i;
const SPENT_RE = /\b(?:strošek|strosek|stroški|stroski|expense|spent|paid|plačala?|placala?|zapravila?|porabila?)\b\s*(?:za|for|on)?\s*/gi;
const SHOP_RE = /^\s*(?:na seznam|nakupni seznam|seznam|nakup|shopping list|to the list)\s*[:–-]?\s*(.+)$/i;

/** Without the AI (not set up or it failed): a list word means shopping, an amount in euros an expense, else the usual rules. */
export function ruleQuick(text: string, now: Date, today: string, categories: string[] = []): QuickItem[] {
  const shop = SHOP_RE.exec(text);
  if (shop) {
    const items = shop[1].split(/\s*(?:,|;|\bin\b|\band\b|\bpa\b)\s*/i).map((x) => clean(x, 80)).filter(Boolean).slice(0, 20);
    if (items.length) return [{ type: "shop", items }];
  }
  const m = AMOUNT_RE.exec(text);
  if (m) {
    const amount = money(m[1] ?? m[2]);
    if (amount) {
      const yesterday = /\b(?:včeraj|vceraj|yesterday)\b/i.test(text);
      const note = clean(
        text
          .replace(m[0], " ")
          .replace(SPENT_RE, " ")
          .replace(/\b(?:včeraj|vceraj|yesterday|danes|today)\b/gi, " ")
          .replace(/^\s*(?:za|for|on)\s+/i, "")
          .replace(/^[\s,.:;–-]+|[\s,.:;–-]+$/g, ""),
        80,
      );
      const words = new Set(fold(text).match(/[a-z]+/g) ?? []);
      const category = categories.find((c) => words.has(fold(c))) ?? "";
      return [{ type: "expense", amount, category, note, date: yesterday ? addDays(today, -1) : today }];
    }
  }
  return ruleItems(text, now);
}

/** Reads one line with the AI (expenses and shopping included), or with the rules when that fails. */
export async function parseQuick(text: string, categories: string[]): Promise<{ items: QuickItem[]; ai: boolean; today: string }> {
  const { today, time, local } = ljNow();
  const reply = await groqChat(
    [
      { role: "system", content: systemPrompt(today, time, categories.slice(0, 30)) },
      { role: "user", content: text },
    ],
    { temperature: 0, maxTokens: 900, json: true, timeoutMs: 12_000 },
  );
  if (reply) {
    try {
      const items = normalizeQuick(JSON.parse(reply.slice(reply.indexOf("{"), reply.lastIndexOf("}") + 1)), today, categories);
      if (items.length) return { items, ai: true, today };
    } catch {}
  }
  return { items: ruleQuick(text, local, today, categories), ai: false, today };
}

const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function dayWord(day: string, today: string) {
  if (day === today) return "today";
  if (day === addDays(today, 1)) return "tomorrow";
  if (day === addDays(today, -1)) return "yesterday";
  const [y, m, d] = day.split("-").map(Number);
  return `${WD[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d} ${MON[m - 1]}`;
}

const euro = (n: number) => `${n.toFixed(n % 1 ? 2 : 0).replace(".", ",")} €`;

function listWords(xs: string[]) {
  return xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
}

/** One sentence that says what was added, for Siri to read out or Shortcuts to show. */
export function describe(saved: SavedItem[], today: string): string {
  const parts: string[] = [];
  const already: string[] = [];
  for (const it of saved) {
    if (it.type === "task") parts.push(`the task “${it.title}”${it.date ? ` for ${dayWord(it.date, today)}` : ""}`);
    else if (it.type === "event")
      parts.push(`“${it.title}” ${it.date === today || it.date === addDays(today, 1) ? "" : "on "}${dayWord(it.date, today)}${it.start ? ` at ${it.start}` : ""} to the calendar`);
    else if (it.type === "note") parts.push("a note");
    else if (it.type === "expense")
      parts.push(`an expense of ${euro(it.amount)}${it.note ? ` for ${it.note}` : ""}${it.category && fold(it.category) !== fold(it.note) ? ` (${it.category})` : ""}${it.date !== today ? `, ${dayWord(it.date, today)}` : ""}`);
    else if (it.type === "shop") {
      const n = it.added ?? it.items.length;
      if (!n) already.push(listWords(it.items));
      else parts.push(n === it.items.length && n <= 3 ? `${listWords(it.items)} to the shopping list` : `${n} ${n === 1 ? "thing" : "things"} to the shopping list`);
    }
  }
  const said = parts.length ? `Added ${listWords(parts)}.` : "";
  const on = already.length ? `${listWords(already)} ${already.length === 1 && !/,| and /.test(already[0]) ? "is" : "are"} already on the shopping list.` : "";
  return [said, on].filter(Boolean).join(" ") || "Nothing was added.";
}
