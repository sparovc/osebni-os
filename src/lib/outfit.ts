import type { Weather } from "./weather";

/** What a wardrobe piece is for. Warmth: 1 light, 2 medium, 3 warm. */
export const KINDS = [
  "outer",
  "layer",
  "top",
  "bottom",
  "shoes",
  "extra",
] as const;
export type WearKind = (typeof KINDS)[number];
export type WearItem = {
  id: string;
  name: string;
  kind: WearKind;
  warmth: 1 | 2 | 3;
  rain: boolean;
};

export const KIND_LABEL: Record<WearKind, string> = {
  outer: "Jacket",
  layer: "Mid layer",
  top: "Top",
  bottom: "Bottoms",
  shoes: "Shoes",
  extra: "Extras",
};

/** Ready-made pieces to start a wardrobe with one tap. */
export const BASICS: Omit<WearItem, "id">[] = [
  { name: "T-shirt", kind: "top", warmth: 1, rain: false },
  { name: "Long sleeve", kind: "top", warmth: 2, rain: false },
  { name: "Hoodie", kind: "layer", warmth: 2, rain: false },
  { name: "Knit sweater", kind: "layer", warmth: 3, rain: false },
  { name: "Flannel shirt", kind: "layer", warmth: 1, rain: false },
  { name: "Puffer jacket", kind: "outer", warmth: 3, rain: false },
  { name: "Rain jacket", kind: "outer", warmth: 1, rain: true },
  { name: "Denim jacket", kind: "outer", warmth: 2, rain: false },
  { name: "Baggy jeans", kind: "bottom", warmth: 2, rain: false },
  { name: "Cargo pants", kind: "bottom", warmth: 2, rain: false },
  { name: "Shorts", kind: "bottom", warmth: 1, rain: false },
  { name: "Sneakers", kind: "shoes", warmth: 1, rain: false },
  { name: "Boots", kind: "shoes", warmth: 3, rain: true },
  { name: "Beanie", kind: "extra", warmth: 3, rain: false },
  { name: "Gloves", kind: "extra", warmth: 3, rain: false },
  { name: "Cap", kind: "extra", warmth: 1, rain: false },
];

/** The weather a person dresses for on one day, while they are out (07–21 h). */
export type Conditions = {
  day: string;
  text: string;
  low: number;
  high: number;
  feels: number;
  rainChance: number | null;
  rainMm: number;
  wind: number | null;
  wet: boolean;
};

const ymd = (iso: string, tz = "Europe/Ljubljana") =>
  new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(iso));
const hourOf = (iso: string, tz = "Europe/Ljubljana") =>
  Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: tz,
      hour: "2-digit",
      hourCycle: "h23",
    }).format(new Date(iso)),
  );

export function conditions(
  w: Pick<Weather, "days" | "hours">,
  day: string,
): Conditions | null {
  const d = w.days.find((x) => x.date === day);
  if (!d) return null;
  // Daytime hours are closer to what you feel outside than the night's low.
  const hrs = (w.hours ?? []).filter(
    (h) =>
      h.temp != null &&
      ymd(h.time) === day &&
      hourOf(h.time) >= 7 &&
      hourOf(h.time) <= 21,
  );
  const temps = hrs.map((h) => h.temp as number);
  const low = temps.length >= 4 ? Math.min(...temps) : (d.min ?? d.max ?? 10);
  const high = temps.length >= 4 ? Math.max(...temps) : (d.max ?? d.min ?? 10);
  const wind =
    d.wind ?? (hrs.length ? Math.max(...hrs.map((h) => h.wind ?? 0)) : null);
  const chill = wind == null ? 0 : wind >= 35 ? 4 : wind >= 20 ? 2 : 0;
  const rainMm = d.rain ?? 0;
  return {
    day,
    text: d.text,
    low,
    high,
    feels: Math.round(low * 0.6 + high * 0.4) - chill,
    rainChance: d.rainChance ?? null,
    rainMm,
    wind,
    wet: (d.rainChance ?? 0) >= 50 || rainMm >= 2,
  };
}

type Need = {
  kind: WearKind;
  warmth: 1 | 2 | 3;
  generic: string;
  rain?: boolean;
};

/** Which pieces the weather calls for, warmest first. */
export function needs(c: Conditions): {
  need: Need[];
  extras: string[];
  tips: string[];
} {
  const f = c.feels;
  const need: Need[] = [];
  const extras: string[] = [];
  const tips: string[] = [];
  if (f <= 0)
    need.push(
      { kind: "outer", warmth: 3, generic: "warm winter jacket" },
      { kind: "layer", warmth: 3, generic: "warm sweater or hoodie" },
    );
  else if (f <= 7)
    need.push(
      { kind: "outer", warmth: 3, generic: "warm jacket" },
      { kind: "layer", warmth: 2, generic: "hoodie or sweater" },
    );
  else if (f <= 13)
    need.push(
      { kind: "outer", warmth: 2, generic: "light jacket" },
      { kind: "layer", warmth: 1, generic: "light layer" },
    );
  else if (f <= 18)
    need.push({
      kind: "layer",
      warmth: 1,
      generic: "overshirt or light hoodie",
    });
  need.push({
    kind: "top",
    warmth: f <= 7 ? 2 : 1,
    generic: f <= 7 ? "long sleeve" : "T-shirt",
  });
  need.push({
    kind: "bottom",
    warmth: f <= 0 ? 3 : f >= 24 ? 1 : 2,
    generic: f >= 24 ? "shorts" : f <= 0 ? "warm trousers" : "jeans or cargos",
  });
  need.push({
    kind: "shoes",
    warmth: f <= 3 ? 3 : 1,
    generic: c.wet ? "waterproof shoes" : f <= 3 ? "boots" : "sneakers",
    rain: c.wet,
  });
  if (c.wet) {
    const jacket = need.find((n) => n.kind === "outer");
    if (jacket) {
      jacket.rain = true;
      jacket.generic =
        jacket.warmth >= 3 ? "warm waterproof jacket" : "rain jacket";
    } else
      need.unshift({
        kind: "outer",
        warmth: 1,
        generic: "rain jacket",
        rain: true,
      });
    extras.push("umbrella");
  }
  if (f <= 4) extras.push("beanie");
  if (f <= 0) extras.push("gloves");
  if (f <= -4) extras.push("scarf");
  if (f >= 22 && !c.wet) extras.push("cap or sunglasses");
  if (c.high - c.low >= 8)
    tips.push(
      `It goes from ${c.low}° to ${c.high}°, so wear layers you can take off.`,
    );
  if ((c.wind ?? 0) >= 40)
    tips.push(`Strong wind (${c.wind} km/h): a windproof jacket helps.`);
  return { need, extras, tips };
}

export type OutfitPiece = { kind: WearKind; name: string; id: string | null };
export type Outfit = {
  pieces: OutfitPiece[];
  extras: string[];
  tips: string[];
  note: string | null;
  ai: boolean;
};

/** Picks pieces from the wardrobe by kind and warmth (rain-proof first when wet); `seed` varies ties day to day. */
export function ruleOutfit(c: Conditions, items: WearItem[], seed = 0): Outfit {
  const { need, extras, tips } = needs(c);
  const pieces: OutfitPiece[] = need.map((n) => {
    const cands = items
      .filter((i) => i.kind === n.kind)
      .map((i) => ({
        i,
        score: Math.abs(i.warmth - n.warmth) * 2 + (n.rain && !i.rain ? 3 : 0),
      }))
      .sort((a, b) => a.score - b.score);
    const best = cands.filter((x) => x.score === cands[0]?.score);
    const pick = best.length ? best[seed % best.length].i : null;
    return {
      kind: n.kind,
      name: pick?.name ?? n.generic,
      id: pick?.id ?? null,
    };
  });
  // Extras the wardrobe has (beanie, gloves…) by name; the rest stay generic.
  const ex = extras.map(
    (e) =>
      items.find(
        (i) =>
          i.kind === "extra" &&
          e.split(" or ").some((w) => i.name.toLowerCase().includes(w)),
      )?.name ?? e,
  );
  return { pieces, extras: ex, tips, note: null, ai: false };
}

/** One line for the briefing, e.g. "warm jacket, hoodie, beanie and umbrella". */
export function outfitLine(o: Outfit) {
  const names = [
    ...o.pieces
      .filter((p) => p.kind === "outer" || p.kind === "layer")
      .map((p) => p.name),
    ...o.extras,
  ];
  if (!names.length) return o.pieces.find((p) => p.kind === "top")?.name ?? "";
  return names.length === 1
    ? names[0]
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** Keeps only what the AI may return: pieces from the wardrobe (one per kind, extras up to 3) and a short note. */
export function cleanAiOutfit(
  raw: unknown,
  items: WearItem[],
  base: Outfit,
): Outfit | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as { items?: unknown; note?: unknown };
  const ids = Array.isArray(o.items)
    ? o.items.filter((x): x is string => typeof x === "string")
    : [];
  const byId = new Map(items.map((i) => [i.id, i]));
  const seen = new Set<WearKind>();
  const chosen: WearItem[] = [];
  for (const id of ids) {
    const it = byId.get(id);
    if (!it) continue;
    if (it.kind !== "extra" && seen.has(it.kind)) continue;
    seen.add(it.kind);
    chosen.push(it);
  }
  const wearables = chosen.filter((i) => i.kind !== "extra");
  if (
    !wearables.some((i) => i.kind === "top") &&
    !wearables.some((i) => i.kind === "layer")
  )
    return null;
  // Kinds the weather needs but the AI left out keep the rule's pick.
  const pieces: OutfitPiece[] = base.pieces.map((p) => {
    const it = wearables.find((i) => i.kind === p.kind);
    return it ? { kind: it.kind, name: it.name, id: it.id } : p;
  });
  for (const it of wearables)
    if (!pieces.some((p) => p.kind === it.kind))
      pieces.push({ kind: it.kind, name: it.name, id: it.id });
  const extraNames = chosen
    .filter((i) => i.kind === "extra")
    .slice(0, 3)
    .map((i) => i.name);
  const extras = [
    ...new Set([...extraNames, ...base.extras.filter((e) => e === "umbrella")]),
  ];
  const note =
    typeof o.note === "string" ? o.note.trim().slice(0, 300) || null : null;
  const order = KINDS as readonly WearKind[];
  pieces.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  return { pieces, extras, tips: base.tips, note, ai: true };
}
