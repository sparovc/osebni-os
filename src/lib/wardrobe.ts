import { db } from "./db";
import { groqChat } from "./groq";
import { loadUserEvents, TZ } from "./calendars";
import { userWeather } from "./weather";
import {
  cleanAiPick,
  colorOf,
  COLORS,
  conditions,
  KINDS,
  outfitFrom,
  patternOf,
  rankOutfits,
  ruleOutfit,
  type Color,
  type Conditions,
  type Outfit,
  type PickContext,
  type WearItem,
  type WearKind,
} from "./outfit";

import type { Wish } from "./wishlist";

type U = { id: string; lat: number; lon: number; place: string };

export async function loadWardrobe(
  userId: string,
): Promise<{ items: WearItem[]; style: string }> {
  const sql = await db();
  const items = await sql<WearItem[]>`
    select id, name, kind, warmth, rain, color, pattern, fav, away, photo_id as photo from wardrobe_items
    where user_id = ${userId} order by kind, warmth desc, created_at`;
  const [u] = await sql<
    { wear_style: string }[]
  >`select wear_style from users where id = ${userId}`;
  return {
    items: items.map((i) => ({ ...i, warmth: Number(i.warmth) as 1 | 2 | 3 })),
    style: u?.wear_style ?? "",
  };
}

/** Validates one wardrobe piece from a request body; `partial` checks only the fields that are there (edits). */
export function cleanItem(b: Record<string, unknown>, partial = false): Record<string, unknown> | null {
  const out: Record<string, unknown> = {};
  if (!partial || "name" in b) {
    const name = typeof b.name === "string" ? b.name.trim().slice(0, 60) : "";
    if (!name) return null;
    out.name = name;
  }
  if (!partial || "kind" in b) {
    if (!KINDS.includes(b.kind as WearKind)) return null;
    out.kind = b.kind;
  }
  if (!partial || "warmth" in b) {
    if (![1, 2, 3].includes(Number(b.warmth))) return null;
    out.warmth = Number(b.warmth);
  }
  if (!partial || "rain" in b) out.rain = b.rain === true;
  if ("color" in b) {
    if (b.color != null && b.color !== "" && !COLORS.includes(b.color as Color)) return null;
    out.color = b.color || null;
  }
  if ("pattern" in b) out.pattern = typeof b.pattern === "boolean" ? b.pattern : null;
  if ("fav" in b) out.fav = b.fav === true;
  if ("away" in b) out.away = b.away === true;
  return out;
}

const dayAfter = (day: string) =>
  new Date(Date.parse(`${day}T12:00:00Z`) + 24 * 3600e3)
    .toISOString()
    .slice(0, 10);
const todayStr = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());

const SYSTEM = `You help pick today's outfit. The options were put together from the user's own wardrobe and already fit the weather (warmth, rain). Reply with JSON only:
{"pick": <number of the option>, "note": "<one or two short sentences in English>"}
Rules:
- Pick the option that fits the user's style best (if given) and looks most put together: colours and pieces that go well, a good silhouette. Consider the day's plans (events) without inventing any.
- The note says why it works today (weather or plans) and gives one concrete styling tip for these pieces (e.g. how to wear or layer them). No emojis, no markdown.`;

/** The AI chooses among the rule's best outfits and writes the note; null when AI is not set up or the answer is unusable. */
async function aiOutfit(c: Conditions, options: Outfit[], items: WearItem[], style: string, plans: string[]) {
  if (options.length < 2 || items.filter((i) => i.kind !== "extra").length < 3) return null;
  const byId = new Map(items.map((i) => [i.id, i]));
  const text = await groqChat(
    [
      { role: "system", content: SYSTEM },
      {
        role: "user",
        content: JSON.stringify({
          weather: { feels: c.feels, low: c.low, high: c.high, wet: c.wet, wind: c.wind, text: c.text },
          style: style || null,
          plans,
          options: options.map((o, n) => ({
            option: n + 1,
            pieces: o.pieces.map((p) => {
              const it = p.id ? byId.get(p.id) : null;
              return { kind: p.kind, name: p.name, colour: it ? colorOf(it) : null, patterned: it ? patternOf(it) : null };
            }),
            extras: o.extras,
          })),
        }),
      },
    ],
    { json: true, temperature: 0.4, maxTokens: 300 },
  );
  if (!text) return null;
  try {
    return cleanAiPick(JSON.parse(text), options);
  } catch {
    return null;
  }
}

export type OutfitResult = {
  day: string;
  conditions: Conditions | null;
  outfit: Outfit | null;
  at: string;
  /** Pieces swapped out for this day. */
  skip?: string[];
};

const ID_RE = /^[0-9a-f-]{36}$/i;

/** Pieces worn on the three days before `day` (from the stored outfits): id → 1, 0.6 or 0.3. */
async function recentlyWorn(userId: string, day: string) {
  const sql = await db();
  const rows = await sql<{ back: number; data: OutfitResult }[]>`
    select (${day}::date - day)::int as back, data from outfits
    where user_id = ${userId} and day between ${day}::date - 3 and ${day}::date - 1`;
  const out: Record<string, number> = {};
  for (const r of rows)
    for (const p of r.data?.outfit?.pieces ?? [])
      if (p.id) out[p.id] = Math.max(out[p.id] ?? 0, r.back === 1 ? 1 : r.back === 2 ? 0.6 : 0.3);
  return out;
}

/**
 * Today's or tomorrow's outfit: the stored one, or a new one. The rule ranks whole outfits; the AI (when set
 * up) picks among the best three and says why. `refresh` asks for another idea, `swap` leaves a piece out
 * for that day.
 */
export async function getOutfit(
  u: U,
  forDay: "today" | "tomorrow",
  opts: { refresh?: boolean; swap?: string } = {},
): Promise<OutfitResult> {
  const sql = await db();
  const day = forDay === "tomorrow" ? dayAfter(todayStr()) : todayStr();
  type Row = { data: OutfitResult; created_at: Date; tries: number };
  const [row] = await sql<Row[]>`select data, created_at, tries from outfits where user_id = ${u.id} and day = ${day}::date`;
  const swap = opts.swap && ID_RE.test(opts.swap) ? opts.swap : null;
  if (row && !opts.refresh && !swap) return row.data;
  if (row && opts.refresh && !swap && Date.now() - row.created_at.getTime() < 3_000) return row.data;
  const skip = [...new Set([...(row?.data.skip ?? []), ...(swap ? [swap] : [])])].slice(-30);
  const tries = swap ? 0 : (row?.tries ?? 0) + (opts.refresh ? 1 : 0);
  const [w, wardrobe, ev, recent] = await Promise.all([
    userWeather(u.lat, u.lon, u.place),
    loadWardrobe(u.id),
    loadUserEvents(u.id, 3).catch(() => ({
      events: [] as { title: string; start: string; allDay?: boolean }[],
    })),
    recentlyWorn(u.id, day).catch(() => ({})),
  ]);
  const c = conditions(w, day);
  if (!c) return { day, conditions: null, outfit: null, at: new Date().toISOString() };
  const plans = ev.events
    .filter((e) =>
      e.allDay ? e.start === day : new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(e.start)) === day,
    )
    .slice(0, 6)
    .map((e) => e.title);
  const ctx: PickContext = { recent, skip, plans };
  const ranked = rankOutfits(c, wardrobe.items, Number(day.replaceAll("-", "")), ctx);
  const options = ranked.map((combo) => outfitFrom(c, wardrobe.items, combo));
  // "Another idea" moves on through the list; the AI sees three options from there.
  const start = options.length ? tries % options.length : 0;
  const shown = [...options.slice(start), ...options.slice(0, start)].slice(0, 3);
  const outfit = (await aiOutfit(c, shown, wardrobe.items, wardrobe.style, plans)) ?? shown[0] ?? outfitFrom(c, wardrobe.items, undefined);
  const data: OutfitResult = { day, conditions: c, outfit, at: new Date().toISOString(), skip };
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

/** A wardrobe change makes today's and later outfits stale; earlier ones stay as "worn" history. */
export async function forgetOutfits(userId: string) {
  const sql = await db();
  await sql`delete from outfits where user_id = ${userId} and day >= ${todayStr()}::date`;
}

/** The clothes wishlist: open ones by priority then newest, bought ones after (newest first). */
export async function loadWishlist(userId: string): Promise<Wish[]> {
  const sql = await db();
  const rows = await sql<
    {
      id: string;
      name: string;
      kind: Wish["kind"];
      link: string | null;
      price: string | null;
      first_price: string | null;
      size: string | null;
      priority: number;
      note: string;
      photo_id: string | null;
      bought_at: string | null;
      bought_price: string | null;
      created_at: Date;
    }[]
  >`select id, name, kind, link, price, first_price, size, priority, note, photo_id,
      to_char(bought_at, 'YYYY-MM-DD') as bought_at, bought_price, created_at
    from wear_wishlist where user_id = ${userId}
    order by bought_at is not null, bought_at desc, priority, created_at desc`;
  const num = (v: string | null) => (v == null ? null : Number(v));
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    kind: r.kind,
    link: r.link,
    price: num(r.price),
    firstPrice: num(r.first_price),
    size: r.size,
    priority: (r.priority as 1 | 2 | 3) ?? 2,
    note: r.note,
    photo: r.photo_id,
    boughtAt: r.bought_at,
    boughtPrice: num(r.bought_price),
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

/** Photos belong to a wardrobe piece or a wishlist item. */
export const PHOTO_OWNER = { piece: "wardrobe_items", wish: "wear_wishlist" } as const;
export type PhotoOwner = keyof typeof PHOTO_OWNER;

/** Put a new photo on a piece or wish, and drop the one it had. False when the thing isn't the user's. */
export async function setPhoto(userId: string, owner: PhotoOwner, id: string, data: Uint8Array) {
  const sql = await db();
  return sql.begin(async (tx) => {
    const table = tx(PHOTO_OWNER[owner]);
    const [row] = await tx<{ photo_id: string | null }[]>`
      select photo_id from ${table} where id = ${id} and user_id = ${userId} for update`;
    if (!row) return null;
    const [p] = await tx<{ id: string }[]>`
      insert into wear_photos (user_id, data) values (${userId}, ${Buffer.from(data)}) returning id`;
    await tx`update ${table} set photo_id = ${p.id} where id = ${id} and user_id = ${userId}`;
    if (row.photo_id) await tx`delete from wear_photos where id = ${row.photo_id} and user_id = ${userId}`;
    return p.id;
  });
}

/** Take the photo off a piece or wish. */
export async function dropPhoto(userId: string, owner: PhotoOwner, id: string) {
  const sql = await db();
  const table = sql(PHOTO_OWNER[owner]);
  const [row] = await sql<{ photo_id: string | null }[]>`
    select photo_id from ${table} where id = ${id} and user_id = ${userId}`;
  if (!row?.photo_id) return;
  await sql`update ${table} set photo_id = null where id = ${id} and user_id = ${userId}`;
  await sql`delete from wear_photos where id = ${row.photo_id} and user_id = ${userId}`;
}

/** Photos no piece or wish uses any more (after a delete), for this user. */
export async function prunePhotos(userId: string) {
  const sql = await db();
  await sql`
    delete from wear_photos p where p.user_id = ${userId}
      and not exists (select 1 from wardrobe_items i where i.photo_id = p.id)
      and not exists (select 1 from wear_wishlist w where w.photo_id = p.id)`;
}
