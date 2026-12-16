import { db } from "./db";
import { groqChat } from "./groq";
import { loadUserEvents, TZ } from "./calendars";
import { userWeather } from "./weather";
import {
  cleanAiOutfit,
  conditions,
  KINDS,
  ruleOutfit,
  type Conditions,
  type Outfit,
  type WearItem,
  type WearKind,
} from "./outfit";

type U = { id: string; lat: number; lon: number; place: string };

export async function loadWardrobe(
  userId: string,
): Promise<{ items: WearItem[]; style: string }> {
  const sql = await db();
  const items = await sql<WearItem[]>`
    select id, name, kind, warmth, rain from wardrobe_items where user_id = ${userId} order by kind, warmth desc, created_at`;
  const [u] = await sql<
    { wear_style: string }[]
  >`select wear_style from users where id = ${userId}`;
  return {
    items: items.map((i) => ({ ...i, warmth: Number(i.warmth) as 1 | 2 | 3 })),
    style: u?.wear_style ?? "",
  };
}

/** Validates one wardrobe piece from a request body. */
export function cleanItem(
  b: Record<string, unknown>,
): Omit<WearItem, "id"> | null {
  const name = typeof b.name === "string" ? b.name.trim().slice(0, 60) : "";
  const kind = KINDS.includes(b.kind as WearKind) ? (b.kind as WearKind) : null;
  const warmth = [1, 2, 3].includes(Number(b.warmth))
    ? (Number(b.warmth) as 1 | 2 | 3)
    : null;
  if (!name || !kind || !warmth) return null;
  return { name, kind, warmth, rain: b.rain === true };
}

const dayAfter = (day: string) =>
  new Date(Date.parse(`${day}T12:00:00Z`) + 24 * 3600e3)
    .toISOString()
    .slice(0, 10);
const todayStr = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());

const SYSTEM = `You pick an outfit from the user's own wardrobe for the weather of one day. Reply with JSON only:
{"items": ["<id>", ...], "note": "<one or two short sentences in English>"}
Rules:
- Use ONLY ids from the wardrobe list. At most one piece per kind (outer, layer, top, bottom, shoes); up to 3 extras.
- Dress for "feels" (what it feels like while out, °C), the low/high, wind and rain ("wet"). Follow "suggested" for how warm each kind should be; leave out a jacket or layer only if suggested leaves it out.
- When wet, prefer pieces with rain=true for jacket and shoes.
- Match the user's style (if given) and keep the colours and pieces going together. Consider the day's plans (events) without inventing any.
- The note says why this works today (weather) and one styling tip. No emojis, no markdown.`;

/** AI pick from the wardrobe; null when AI is not set up, the wardrobe is too small, or the answer is unusable. */
async function aiOutfit(
  c: Conditions,
  items: WearItem[],
  style: string,
  plans: string[],
  base: Outfit,
) {
  if (items.filter((i) => i.kind !== "extra").length < 3) return null;
  const text = await groqChat(
    [
      { role: "system", content: SYSTEM },
      {
        role: "user",
        content: JSON.stringify({
          weather: c,
          suggested: base.pieces.map((p) => ({ kind: p.kind, like: p.name })),
          extrasSuggested: base.extras,
          style: style || null,
          plans,
          wardrobe: items,
        }),
      },
    ],
    { json: true, temperature: 0.7, maxTokens: 500 },
  );
  if (!text) return null;
  try {
    return cleanAiOutfit(JSON.parse(text), items, base);
  } catch {
    return null;
  }
}

export type OutfitResult = {
  day: string;
  conditions: Conditions | null;
  outfit: Outfit | null;
  at: string;
};

/**
 * Today's or tomorrow's outfit: stored one, or a new one (AI from the wardrobe if possible, else by rule).
 * `refresh` asks for another idea (a different rule pick too).
 */
export async function getOutfit(
  u: U,
  forDay: "today" | "tomorrow",
  opts: { refresh?: boolean } = {},
): Promise<OutfitResult> {
  const sql = await db();
  const day = forDay === "tomorrow" ? dayAfter(todayStr()) : todayStr();
  type Row = { data: OutfitResult; created_at: Date; tries: number };
  const [row] = await sql<
    Row[]
  >`select data, created_at, tries from outfits where user_id = ${u.id} and day = ${day}::date`;
  if (row && !opts.refresh) return row.data;
  if (row && opts.refresh && Date.now() - row.created_at.getTime() < 20_000)
    return row.data;
  const tries = (row?.tries ?? 0) + (opts.refresh ? 1 : 0);
  const [w, wardrobe, ev] = await Promise.all([
    userWeather(u.lat, u.lon, u.place),
    loadWardrobe(u.id),
    loadUserEvents(u.id, 3).catch(() => ({
      events: [] as { title: string; start: string; allDay?: boolean }[],
    })),
  ]);
  const c = conditions(w, day);
  if (!c)
    return {
      day,
      conditions: null,
      outfit: null,
      at: new Date().toISOString(),
    };
  const base = ruleOutfit(
    c,
    wardrobe.items,
    Number(day.replaceAll("-", "")) + tries,
  );
  const plans = ev.events
    .filter((e) =>
      e.allDay
        ? e.start === day
        : new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(
            new Date(e.start),
          ) === day,
    )
    .slice(0, 6)
    .map((e) => e.title);
  const outfit =
    (await aiOutfit(c, wardrobe.items, wardrobe.style, plans, base)) ?? base;
  const data: OutfitResult = {
    day,
    conditions: c,
    outfit,
    at: new Date().toISOString(),
  };
  await sql`
    insert into outfits (user_id, day, data, tries) values (${u.id}, ${day}::date, ${sql.json(data)}, ${tries})
    on conflict (user_id, day) do update set data = excluded.data, tries = excluded.tries, created_at = now()`;
  return data;
}

/** Outfit by rule only (no AI call), for the briefing. */
export async function ruleOutfitFor(
  userId: string,
  w: Parameters<typeof conditions>[0],
  day: string,
) {
  const c = conditions(w, day);
  if (!c) return null;
  const { items } = await loadWardrobe(userId).catch(() => ({
    items: [] as WearItem[],
  }));
  return ruleOutfit(c, items, Number(day.replaceAll("-", "")));
}

/** A wardrobe change makes stored outfits stale. */
export async function forgetOutfits(userId: string) {
  const sql = await db();
  await sql`delete from outfits where user_id = ${userId}`;
}
