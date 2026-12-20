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
  /** Main colour; null = guessed from the name. */
  color?: Color | null;
  /** Patterned (plaid, camo, graphic…); null = guessed from the name. */
  pattern?: boolean | null;
  /** A favourite: picked a bit more often. */
  fav?: boolean;
  /** In the wash or lent out: not picked until it's back. */
  away?: boolean;
  /** Id of the piece's photo, if there is one. */
  photo?: string | null;
};

export const COLORS = [
  "black",
  "white",
  "grey",
  "navy",
  "denim",
  "beige",
  "brown",
  "olive",
  "blue",
  "green",
  "red",
  "burgundy",
  "pink",
  "purple",
  "yellow",
  "orange",
  "multi",
] as const;
export type Color = (typeof COLORS)[number];
/** Colours that go with anything; the rest are accents (one accent colour per outfit looks intentional). */
export const NEUTRALS = new Set<Color>(["black", "white", "grey", "navy", "denim", "beige", "brown", "olive"]);
export const COLOR_HEX: Record<Color, string> = {
  black: "#111111",
  white: "#f4f4f0",
  grey: "#8c8c8c",
  navy: "#1f2a4a",
  denim: "#4a6a94",
  beige: "#d8c7a6",
  brown: "#6b4a2f",
  olive: "#6b6b3a",
  blue: "#2f6fd6",
  green: "#2f8f4e",
  red: "#c8312c",
  burgundy: "#6e1f2e",
  pink: "#e889b5",
  purple: "#7a4cc2",
  yellow: "#e8c62e",
  orange: "#e8792e",
  multi: "conic-gradient(#c8312c, #e8c62e, #2f8f4e, #2f6fd6, #7a4cc2, #c8312c)",
};

// Colour words in English and Slovene (without diacritics, any ending), checked in this order.
const COLOR_WORDS: [Color, RegExp][] = [
  ["multi", /\b(tie-?dye|rainbow|multi-?colou?r\w*|pisan\w*|mavri\w*)\b/],
  ["navy", /\b(navy|(dark|temno)[ -]?(blue|modr\w*)|mornarsk\w*)\b/],
  ["burgundy", /\b(burgundy|bordo|maroon|wine|vinsk\w*)\b/],
  ["olive", /\b(olive|olivn\w*|army|khaki green|camo|maskirn\w*)\b/],
  ["black", /\b(black|crn\w*)\b/],
  ["white", /\b(white|off-?white|bel[aeiou]?|belo)\b/],
  ["grey", /\b(grey|gray|siv\w*|charcoal|antracit\w*|heather)\b/],
  ["beige", /\b(beige|bez|krem\w*|cream|ecru|sand|camel|tan|khaki)\b/],
  ["brown", /\b(brown|rjav\w*|chocolate|mocha|coffee)\b/],
  ["blue", /\b(blue|modr\w*|moder|turkiz\w*|teal|cyan|light ?blue)\b/],
  ["green", /\b(green|zelen\w*|forest|mint|lime)\b/],
  ["red", /\b(red|rdec\w*)\b/],
  ["pink", /\b(pink|roza|rozn\w*|rose)\b/],
  ["purple", /\b(purple|vijolic\w*|lila|lilac|violet)\b/],
  ["yellow", /\b(yellow|rumen\w*|mustard|gorcic\w*)\b/],
  ["orange", /\b(orange|oranzn\w*)\b/],
  ["denim", /\b(denim|jeans?|kavbojk\w*|jean jacket)\b/],
];
const PATTERN_WORDS =
  /\b(flannel|flanel\w*|plaid|karo|kariran\w*|checked|check|tartan|camo|maskirn\w*|stripe[sd]?|crtast\w*|graphic|print(ed)?|potisk\w*|band (tee|t-?shirt|majic\w*)|tie-?dye|argyle|leopard|zebra|floral|cvetlic\w*|paisley|all-?over)\b/;
const SPORT_WORDS =
  /\b(jogger\w*|trenirk\w*|sweat ?pants|track ?(suit|pants|jacket|top)|trackies|running|tekask\w*|football|nogomet\w*|jersey|dres|slides|leggings|pajkic\w*|gym)\b/;
const DRESSY_WORDS =
  /\b(blazer|suknjic\w*|srajc\w*|button[- ]?(up|down)|dress shirt|oxford|chinos?|loafers?|mokasin\w*|derby|brogues?|chelsea|trench|overcoat|plasc\w*|elegant\w*|pleated)\b/;

/** "Black cargo pants" → "black", "Kavbojke" → "denim"; null when the name says no colour. */
export function guessColor(name: string): Color | null {
  const n = fold(name);
  return COLOR_WORDS.find(([, re]) => re.test(n))?.[0] ?? null;
}
export const guessPattern = (name: string) => PATTERN_WORDS.test(fold(name));
export const colorOf = (i: Pick<WearItem, "name" | "color">) => i.color ?? guessColor(i.name);
export const patternOf = (i: Pick<WearItem, "name" | "pattern">) => i.pattern ?? guessPattern(i.name);
/** Sporty (joggers, jersey) or dressy (shirt, blazer, loafers): the two don't mix well. */
export function vibeOf(name: string): "sport" | "dressy" | null {
  const n = fold(name);
  return SPORT_WORDS.test(n) ? "sport" : DRESSY_WORDS.test(n) ? "dressy" : null;
}
/** Plans that call for looking a bit sharper (exam, presentation, interview, wedding…). */
export const DRESSY_PLANS =
  /\b(izpit\w*|exam\w*|zagovor\w*|predstavitev\w*|presentation|interview|intervju\w*|razgovor\w*|poroka|wedding|pogreb\w*|funeral|gala|formal\w*|sestan\w*|meeting|obleka)\b/;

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

const fold = (t: string) =>
  t
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();

// Words that say what a piece is, in English and Slovene (without diacritics), checked in this order.
const KIND_WORDS: [WearKind, RegExp][] = [
  ["outer", /\b(outer|jacket|jakna|jakno|plasc|coat|parka|puffer|bunda|vetrovka|anorak|windbreaker|bomber|blazer|suknjic)\b/],
  ["layer", /\b(layer|mid ?layer|vmesni sloj|hoodie|hoody|sweater|sweatshirt|pulover|pulli|jopica|jopa|flanel|flanela|flannel|fleece|cardigan|crewneck|overshirt|zip)\b/],
  ["shoes", /\b(shoes?|cevlji|cevelj|superge|sneakers?|boots?|skornji|sandals?|sandali|trainers|obutev|copati)\b/],
  ["bottom", /\b(bottoms?|pants|trousers|jeans|hlace|kavbojke|cargos?|shorts|kratke|joggers|trenirka|skirt|krilo|spodnji del)\b/],
  ["extra", /\b(extras?|accessor(y|ies)|dodatek|dodatki|beanie|kapa|cap|sal|scarf|gloves|rokavice|belt|pas|bag|torba|socks|nogavice|sunglasses|ocala)\b/],
  ["top", /\b(tops?|t-?shirt|tee|majica|majico|shirt|srajca|long ?sleeve|longsleeve|polo|tank|zgornji del|jersey|dres)\b/],
];
/** What kind of piece a name says it is ("Black puffer jacket" → outer), or null. */
export const guessKind = (name: string): WearKind | null =>
  KIND_WORDS.find(([, re]) => re.test(fold(name)))?.[0] ?? null;

const WARMTH_WORDS: [1 | 2 | 3, RegExp][] = [
  [1, /^(1|light|lahk[aoe]?|lahek|tank[aoe]?|thin|summer|poletn[aeio]?)$/],
  [2, /^(2|medium|mid|srednj[aeio]?)$/],
  [3, /^(3|warm|topl[aeio]?|topel|debel[aeio]?|thick|winter|zimsk[aeio]?)$/],
];
const RAIN_WORD = /^(rain|rainproof|waterproof|wp|yes|y|da|dez|vodoodporn[aeio]?|nepremocljiv[aeio]?)$/;
const DRY_WORD = /^(no|n|ne|dry|-)$/;

/**
 * Pieces from a pasted list, one per line: "Name; kind; warmth 1–3; waterproof; colour".
 * Only the name is required: the kind and warmth are guessed from it when left out.
 * Fields may also be separated by "|", a tab or commas; lines starting with # are skipped.
 */
export function parseWardrobeList(text: string): {
  items: Omit<WearItem, "id">[];
  bad: { line: number; text: string }[];
} {
  const items: Omit<WearItem, "id">[] = [];
  const bad: { line: number; text: string }[] = [];
  const kindOf = guessKind;
  const read = (fields: string[]) => {
    const name = fields[0].replace(/\s+/g, " ").trim().slice(0, 60);
    let kind: WearKind | null = null;
    let warmth: 1 | 2 | 3 | null = null;
    let rain: boolean | null = null;
    let color: Color | null = null;
    for (const f of fields.slice(1).map(fold).filter(Boolean)) {
      const w = WARMTH_WORDS.find(([, re]) => re.test(f.replace(/^warmth\s*|^toplota\s*/, "")))?.[0];
      if (w && warmth === null) warmth = w;
      else if (RAIN_WORD.test(f) && rain === null) rain = true;
      else if (DRY_WORD.test(f) && rain === null) rain = false;
      else if ((KINDS as readonly string[]).includes(f) && !kind) kind = f as WearKind;
      else if (kindOf(f) && !kind) kind = kindOf(f);
      else if (!color && /^((dark|light|temno|svetlo)[ -]?)?[a-z-]+$/.test(f) && guessColor(f)) color = guessColor(f);
      else return null;
    }
    kind ??= kindOf(name);
    if (!name || !kind) return null;
    const n = fold(name);
    warmth ??= /\b(puffer|parka|winter|zimsk|knit|pleten|wool|volnen|beanie|kapa|gloves|rokavice|fleece|boots|skornji)/.test(n)
      ? 3
      : /\b(t-?shirt|tee|tank|shorts|kratke|sandal|cap|linen|lanen|rain jacket)\b/.test(n)
        ? 1
        : 2;
    rain ??= /\b(rain|dezn|gore-?tex|waterproof|vodoodporn|nepremocljiv)/.test(n);
    return { name, kind, warmth, rain, ...(color ? { color } : {}) };
  };
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.replace(/^\s*(?:[-*•·]|\d+[.)])\s+/, "").trim();
    if (!line || line.startsWith("#")) return;
    const strong = /[;|\t]/.test(line);
    const fields = line.split(strong ? /\s*[;|\t]\s*/ : /\s*,\s*/);
    // With commas a name may contain one ("Hoodie, black"): fall back to the whole line as the name.
    const piece = read(fields) ?? (strong ? null : read([line]));
    if (piece) items.push(piece);
    else bad.push({ line: i + 1, text: line.slice(0, 80) });
  });
  return { items, bad };
}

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

export type OutfitPiece = { kind: WearKind; name: string; id: string | null; color?: Color | null };
export type Outfit = {
  pieces: OutfitPiece[];
  extras: string[];
  tips: string[];
  note: string | null;
  ai: boolean;
};

/** What else the pick takes into account: pieces worn the last days, pieces swapped out, the day's plans. */
export type PickContext = {
  /** id → how recently worn: 1 yesterday, 0.6 two days ago, 0.3 three days ago. */
  recent?: Record<string, number>;
  /** Pieces the user swapped out for this day. */
  skip?: string[];
  /** Titles of the day's events. */
  plans?: string[];
};

/** Upper-body warmth (jacket + layer + top, each 1–3) that feels right at a "feels like" temperature. */
export function targetWarmth(feels: number) {
  return feels <= -5 ? 8 : feels <= 0 ? 7 : feels <= 4 ? 6 : feels <= 8 ? 5 : feels <= 12 ? 4 : feels <= 16 ? 3 : feels <= 21 ? 2 : 1;
}

type Slot = { kind: WearKind; item: WearItem | null; name: string; warmth: number; rain: boolean };
type Combo = { slots: Slot[]; score: number };

const RECENT_WEIGHT: Partial<Record<WearKind, number>> = { top: 3, bottom: 2, layer: 1.5, outer: 0.5, shoes: 0.5 };

/** A small, stable number from a seed and ids, to vary ties from day to day. */
function jitter(seed: number, ids: string) {
  let h = seed | 0;
  for (let i = 0; i < ids.length; i++) h = (Math.imul(h, 31) + ids.charCodeAt(i)) | 0;
  return ((h >>> 0) % 1000) / 2000;
}

/**
 * Whole outfits ranked best first. Instead of picking each piece on its own, it scores combinations: the
 * layers together give the right warmth for the day (a puffer needs less underneath), waterproof on top and
 * on the feet when it rains, at most one accent colour and one patterned piece, no sporty and dressy mix,
 * something sharper on exam or presentation days, and not the same top and bottoms as the last days.
 * The list keeps only outfits that differ from the better ones in at least two pieces ("Another idea").
 */
export function rankOutfits(c: Conditions, items: WearItem[], seed = 0, ctx: PickContext = {}): Combo[] {
  const { need } = needs(c);
  const f = c.feels;
  const skip = new Set(ctx.skip ?? []);
  const recent = ctx.recent ?? {};
  const dressyDay = (ctx.plans ?? []).some((p) => DRESSY_PLANS.test(fold(p)));
  const usable = items.filter((i) => !i.away && !skip.has(i.id));
  const needOf = (k: WearKind) => need.find((n) => n.kind === k);
  const solo = (i: WearItem, k: WearKind) => {
    const n = needOf(k);
    return (
      (n ? Math.abs(i.warmth - n.warmth) : i.warmth - 1) +
      (c.wet && n?.rain && !i.rain ? 2 : 0) +
      (recent[i.id] ?? 0) * (RECENT_WEIGHT[k] ?? 0) -
      (i.fav ? 0.5 : 0)
    );
  };
  const pool = (k: WearKind, optional: boolean): Slot[] => {
    const own = usable
      .filter((i) => i.kind === k)
      .sort((a, b) => solo(a, k) - solo(b, k))
      .slice(0, 7)
      .map((i) => ({ kind: k, item: i, name: i.name, warmth: i.warmth, rain: i.rain }));
    const n = needOf(k);
    const generic = n ? [{ kind: k, item: null, name: n.generic, warmth: n.warmth, rain: !!n.rain }] : [];
    const list: Slot[] = own.length ? own : generic;
    return optional ? [...list, { kind: k, item: null, name: "", warmth: 0, rain: false }] : list;
  };
  const outers = pool("outer", true);
  const layers = pool("layer", true);
  const tops = pool("top", false);
  const bottoms = pool("bottom", false);
  const shoes = pool("shoes", false);
  const target = targetWarmth(f);
  const tb = f <= 0 ? 3 : f >= 24 ? 1 : 2;

  const score = (o: Slot, l: Slot, t: Slot, b: Slot, sh: Slot) => {
    const hasO = !!o.name;
    const hasL = !!l.name;
    const upper = o.warmth + l.warmth + t.warmth;
    let s = upper < target ? 3 * (target - upper) : 2 * (upper - target);
    // A jacket to go out in the cold; none when it's warm (a rain jacket in warm rain is fine).
    if (!hasO && f <= 8) s += 6;
    if (!hasO && !hasL && f <= 12) s += 3;
    if (hasO && f >= 18 && !(c.wet && o.rain)) s += 4;
    if (hasO && o.warmth >= 3 && f > 8) s += f > 12 ? 6 : 3;
    // In real cold the jacket itself should be warm, not a denim jacket over a thick sweater.
    if (hasO && f <= 4 && o.warmth < 3) s += 2 * (3 - o.warmth);
    else if (hasO && f <= 8 && o.warmth < 2) s += 2;
    if (c.wet) {
      if (!hasO && f < 18) s += 5;
      if (hasO && !o.rain) s += 3;
      if (!sh.rain) s += 3;
    }
    if (f <= 3 && sh.warmth <= 1) s += 2;
    if (f >= 20 && sh.warmth >= 3) s += 3;
    s += Math.abs(b.warmth - tb) * 2;
    if (b.warmth <= 1 && f < 18) s += 6;
    const worn = [o, l, t, b, sh].filter((x) => x.item);
    const accents = new Set(worn.map((x) => colorOf(x.item!)).filter((col): col is Color => !!col && !NEUTRALS.has(col)));
    if (accents.size > 1) s += 3 * (accents.size - 1);
    const patterns = worn.filter((x) => patternOf(x.item!)).length;
    if (patterns > 1) s += 4 * (patterns - 1);
    const vibes = worn.map((x) => vibeOf(x.item!.name));
    if (vibes.includes("sport") && vibes.includes("dressy")) s += 3;
    if (dressyDay) s += 2 * vibes.filter((v) => v === "sport").length;
    for (const x of worn) {
      s += (recent[x.item!.id] ?? 0) * (RECENT_WEIGHT[x.kind] ?? 0);
      if (x.item!.fav) s -= 0.6;
    }
    return s + jitter(seed, worn.map((x) => x.item!.id).join());
  };

  const all: Combo[] = [];
  for (const o of outers)
    for (const l of layers)
      for (const t of tops)
        for (const b of bottoms)
          for (const sh of shoes) all.push({ slots: [o, l, t, b, sh], score: score(o, l, t, b, sh) });
  all.sort((a, b) => a.score - b.score);
  const ids = (x: Combo) => x.slots.map((s) => s.item?.id ?? `-${s.kind}${s.name ? "g" : ""}`);
  const differs = (a: Combo, b: Combo) => ids(a).filter((id, i) => id !== ids(b)[i]).length;
  for (const minDiff of [2, 1]) {
    const out: Combo[] = [];
    for (const x of all) {
      if (out.length >= 6) break;
      if (out.every((y) => differs(x, y) >= minDiff)) out.push(x);
    }
    if (out.length >= 3 || minDiff === 1) return out;
  }
  return all.slice(0, 1);
}

/** An outfit from a ranked combination, with the extras and tips for the weather. */
export function outfitFrom(c: Conditions, items: WearItem[], combo: Combo | undefined): Outfit {
  const { need, extras, tips } = needs(c);
  const pieces: OutfitPiece[] = combo
    ? combo.slots
        .filter((s) => s.name)
        .map((s) => ({ kind: s.kind, name: s.name, id: s.item?.id ?? null, color: s.item ? colorOf(s.item) : null }))
    : need.map((n) => ({ kind: n.kind, name: n.generic, id: null, color: null }));
  // Extras the wardrobe has (beanie, gloves…) by name; the rest stay generic.
  const ex = extras.map(
    (e) =>
      items.find((i) => i.kind === "extra" && !i.away && e.split(" or ").some((w) => fold(i.name).includes(w)))?.name ?? e,
  );
  return { pieces, extras: ex, tips, note: null, ai: false };
}

/** The rule's outfit: the best combination, or the `pick`-th different one for "Another idea". */
export function ruleOutfit(c: Conditions, items: WearItem[], seed = 0, ctx: PickContext = {}, pick = 0): Outfit {
  const ranked = rankOutfits(c, items, seed, ctx);
  return outfitFrom(c, items, ranked[ranked.length ? pick % ranked.length : 0]);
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

/**
 * The AI only chooses among the rule's best outfits (so warmth and rain stay right) and writes the note:
 * { pick: 1..n, note }. Null when the answer is unusable.
 */
export function cleanAiPick(raw: unknown, options: Outfit[]): Outfit | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as { pick?: unknown; note?: unknown };
  const n = Number(o.pick);
  if (!Number.isInteger(n) || n < 1 || n > options.length) return null;
  const note = typeof o.note === "string" ? o.note.replace(/\s+/g, " ").trim().slice(0, 300) || null : null;
  return { ...options[n - 1], note, ai: true };
}
