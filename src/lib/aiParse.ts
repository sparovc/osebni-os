import { DAY_RE, TIME_RE } from "./http";
import { parseCommand } from "./command";
import { groqChat } from "./groq";
import { KINDS, type Kind } from "./kinds";

/** What the command line turns into; shown to the user to confirm before anything is saved. */
export type InputItem =
  | { type: "event"; title: string; date: string; start: string | null; end: string | null; place: string | null; kind?: Kind }
  | { type: "task"; title: string; date: string | null }
  | { type: "note"; text: string };

const WD = ["nedelja", "ponedeljek", "torek", "sreda", "četrtek", "petek", "sobota"];

export function addDays(day: string, n: number) {
  const [y, m, d] = day.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}
function weekday(day: string) {
  const [y, m, d] = day.split("-").map(Number);
  return WD[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}
function plusHour(t: string) {
  const [h, m] = t.split(":").map(Number);
  return h >= 23 ? "23:59" : `${String(h + 1).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}
export const clean = (v: unknown, max = 200) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** Checks and tidies what the AI returned; anything malformed is dropped. */
export function normalizeItems(raw: unknown, today: string): InputItem[] {
  const list = raw && typeof raw === "object" && Array.isArray((raw as { items?: unknown }).items) ? (raw as { items: unknown[] }).items : [];
  const min = addDays(today, -1);
  const max = addDays(today, 730);
  const okDay = (v: unknown) => (typeof v === "string" && DAY_RE.test(v) && v >= min && v <= max ? v : null);
  const okTime = (v: unknown) => (typeof v === "string" && TIME_RE.test(v.padStart(5, "0")) ? v.padStart(5, "0") : null);
  const out: InputItem[] = [];
  for (const it of list.slice(0, 10)) {
    if (!it || typeof it !== "object") continue;
    const o = it as Record<string, unknown>;
    if (o.type === "note") {
      const text = clean(o.text ?? o.title, 1000);
      if (text) out.push({ type: "note", text });
      continue;
    }
    const title = clean(o.title);
    if (!title) continue;
    const nice = title[0].toUpperCase() + title.slice(1);
    if (o.type === "event") {
      const date = okDay(o.date) ?? today;
      const start = okTime(o.start);
      let end = start ? okTime(o.end) : null;
      if (start && (!end || end <= start)) end = plusHour(start);
      const kind = KINDS.includes(o.kind as Kind) ? (o.kind as Kind) : undefined;
      out.push({ type: "event", title: nice, date, start, end, place: clean(o.place) || null, ...(kind ? { kind } : {}) });
    } else if (o.type === "task") {
      out.push({ type: "task", title: nice, date: okDay(o.date) });
    }
  }
  return out;
}

/** The rule-based parser, for when no AI is configured or it fails. */
export function ruleItems(text: string, now: Date): InputItem[] {
  const p = parseCommand(text, now);
  if (p.kind === "note") return [{ type: "note", text: p.text }];
  if (p.kind === "event") return [{ type: "event", title: p.title, date: p.date, start: p.start, end: p.end, place: null }];
  if (p.kind === "task") return [{ type: "task", title: p.title, date: p.date }];
  return [];
}

/**
 * The instructions for the model. `quick` (quick add from the phone) also allows expenses and shopping items;
 * it holds the user's budget categories, so the model can pick one of them.
 */
export function systemPrompt(today: string, time: string, quick?: string[]) {
  const week = Array.from({ length: 8 }, (_, i) => `${weekday(addDays(today, i))} ${addDays(today, i)}`).join(", ");
  const cats = quick?.length ? `one of ${quick.map((c) => JSON.stringify(c)).join(", ")} if one fits, else ` : "";
  const quickTypes = quick
    ? `
- {"type":"expense","amount":4.5,"category":"..." or null,"note":"..." or null,"date":"YYYY-MM-DD" or null}
- {"type":"shop","items":["...", "..."]}`
    : "";
  const quickRules = quick
    ? `
- An expense is money already spent or paid ("spent 4 € on coffee", "strošek 12 eur bencin", "plačal 20 € kosilo", "kava 2,5€"). amount: euros as a number. date: only if a past day is named ("yesterday", "včeraj"), else null. note: what it was for, short, in the user's words. category: ${cats}one short word in the user's language, or null.
- shop: groceries and household things to buy in a shop, for the shopping list ("buy milk and eggs", "kupi mleko in jajca", "na seznam: kruh", "zmanjkalo je olja"). One thing per entry, as written, without the verb. Something to buy that is not a shop item or that has a deadline (a gift by Friday, concert tickets) is a task.`
    : "";
  return `Extract calendar events, tasks and notes${quick ? ", expenses and things to buy" : ""} from the user's text (English or Slovenian, possibly casual, dictated or without diacritics).
Today is ${weekday(today)} ${today}, local time ${time} (Europe/Ljubljana). Coming days: ${week}.
Return ONLY JSON shaped {"items":[...]}, each item one of:
- {"type":"event","title":"...","date":"YYYY-MM-DD","start":"HH:MM" or null,"end":"HH:MM" or null,"place":"..." or null,"kind":"lecture" | "electure" | "exercise" | "work" | "personal"}
- {"type":"task","title":"...","date":"YYYY-MM-DD" or null}
- {"type":"note","text":"..."}${quickTypes}
Rules:
- An event happens at a time or on a day (meeting, lecture, training, birthday, exam, dinner). A task is something to do (buy, submit, call, read); its date is the deadline. A note is an idea or something to remember without a date ("note:", "n:", "z:", "remember", "idea", "zapisek", "zapomni si").
- "by Friday" / "do petka" on a task = that Friday's date. A weekday without "next" means the nearest upcoming such day (today if that time is still ahead). "next week" without a day = Monday of next week.
- Times: "3pm" / "ob 3 popoldne" = 15:00, "8 in the evening" / "zvečer ob 8" = 20:00, "half past 8" = 08:30, "ob pol 9" = 08:30 (Slovenian "pol 9" means 8:30). "morning" without a time = 08:00. If no time is given, start and end are null. If no end is given, end is null.
- Event kind: "lecture" for lectures/predavanja in a room, "electure" for online lectures (e-predavanje, online, Teams, Zoom), "exercise" for exercises, seminars, labs, tutorials (vaje, seminar), "work" for a job, shifts or work meetings, otherwise "personal".
- Short title without date or time, capitalised, in the same language the user wrote it. Place only if stated.
- One sentence can hold several items; return each one.${quickRules}
- Never invent anything that is not in the text. If nothing useful is there, return {"items":[]}.`;
}

/** Local date and time in Ljubljana, plus a Date whose local getters match it (for the rule parser). */
export function ljNow() {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Ljubljana", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
      .formatToParts(new Date())
      .map((x) => [x.type, x.value]),
  );
  return { today: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}`, local: new Date(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) };
}

export async function parseInput(text: string): Promise<{ items: InputItem[]; ai: boolean }> {
  const { today, time, local } = ljNow();
  const reply = await groqChat(
    [
      { role: "system", content: systemPrompt(today, time) },
      { role: "user", content: text },
    ],
    { temperature: 0, maxTokens: 900, json: true, timeoutMs: 15_000 },
  );
  if (reply) {
    try {
      const json = JSON.parse(reply.slice(reply.indexOf("{"), reply.lastIndexOf("}") + 1));
      const items = normalizeItems(json, today);
      if (items.length) return { items, ai: true };
    } catch {}
  }
  return { items: ruleItems(text, local), ai: false };
}
