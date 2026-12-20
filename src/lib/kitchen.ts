/**
 * Kitchen: recipes to try and a shopping list. Pure helpers (no database), so they can be tested.
 */

export type RecipeFields = {
  title: string | null;
  image: string | null;
  servings: number | null;
  minutes: number | null;
  ingredients: string[];
  steps: string[];
};

const EMPTY: RecipeFields = { title: null, image: null, servings: null, minutes: null, ingredients: [], steps: [] };

const NAMED: Record<string, string> = {
  nbsp: " ", amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", scaron: "š", Scaron: "Š", ccaron: "č", Ccaron: "Č",
  zcaron: "ž", Zcaron: "Ž", cacute: "ć", eacute: "é", auml: "ä", ouml: "ö", uuml: "ü", szlig: "ß", hellip: "…",
  ndash: "–", mdash: "—", deg: "°", frac12: "½", frac14: "¼", frac34: "¾", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“",
};

/** Text from a page: entities decoded, tags (also escaped ones such as &lt;b&gt;) removed. */
export function decode(s: string) {
  return s
    .replace(/<[^>]+>/g, " ")
    .replace(/&([a-z]+\d*);/gi, (m, n) => NAMED[n] ?? m)
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** ISO 8601 durations as recipe sites write them: "PT1H30M" → 90, "PT45M" → 45, "P0DT0H20M" → 20. */
export function isoMinutes(v: unknown): number | null {
  if (typeof v !== "string") return null;
  const m = v.match(/^P(?:(\d+)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:\d+(?:\.\d+)?S)?)?$/i);
  if (!m) return null;
  const min = Number(m[1] ?? 0) * 1440 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
  return min > 0 ? Math.round(min) : null;
}

/** "4", "4 servings", ["4", "4 porcije"], 4 → 4. */
export function servingsOf(v: unknown): number | null {
  const s = Array.isArray(v) ? v.map(String).join(" ") : v == null ? "" : String(v);
  const m = s.match(/\d+/);
  const n = m ? Number(m[0]) : NaN;
  return n > 0 && n <= 100 ? n : null;
}

type Json = Record<string, unknown>;
function ldObjects(html: string): Json[] {
  const out: Json[] = [];
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const walk = (v: unknown) => {
        if (Array.isArray(v)) v.forEach(walk);
        else if (v && typeof v === "object") {
          out.push(v as Json);
          if ((v as Json)["@graph"]) walk((v as Json)["@graph"]);
        }
      };
      walk(JSON.parse(m[1].trim()));
    } catch {
      // a broken block: skip it
    }
  }
  return out;
}

/** Steps as sites write them: a string, a list of strings, HowToStep objects or HowToSection groups. */
function stepsOf(v: unknown): string[] {
  if (typeof v === "string") {
    return v
      .split(/\n+|(?<=\.)\s+(?=\d+[.)]\s)/)
      .map((s) => decode(s).replace(/^\d+[.)]\s*/, ""))
      .filter(Boolean);
  }
  if (Array.isArray(v)) return v.flatMap(stepsOf);
  if (v && typeof v === "object") {
    const o = v as Json;
    if (o.itemListElement) return stepsOf(o.itemListElement);
    if (typeof o.text === "string") return [decode(o.text)];
    if (typeof o.name === "string") return [decode(o.name)];
  }
  return [];
}

const httpsOnly = (u: unknown) => (typeof u === "string" && /^https:\/\/[^\s"'<>]+$/i.test(u) ? u.slice(0, 500) : null);
function imageOf(v: unknown): string | null {
  if (Array.isArray(v)) return imageOf(v[0]);
  if (v && typeof v === "object") return httpsOnly((v as Json).url);
  return httpsOnly(v);
}

const cap = (list: string[], n = 60, len = 300) => list.map((s) => s.slice(0, len)).filter(Boolean).slice(0, n);

/** A recipe page: schema.org Recipe data (almost every recipe site has it), else its title. */
export function parseRecipeHtml(html: string): RecipeFields {
  const r = ldObjects(html).find((o) => /\bRecipe\b/.test([o["@type"]].flat().map(String).join(" ")));
  const og = html.match(/<meta[^>]+property=["']og:title["'][^>]*content=["']([^"']*)["']/i)?.[1];
  const ogImg = html.match(/<meta[^>]+property=["']og:image["'][^>]*content=["']([^"']*)["']/i)?.[1];
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  if (!r) {
    return { ...EMPTY, title: og || title ? decode(og ?? title ?? "").slice(0, 140) : null, image: httpsOnly(ogImg) };
  }
  const total = isoMinutes(r.totalTime);
  const parts = (isoMinutes(r.prepTime) ?? 0) + (isoMinutes(r.cookTime) ?? 0);
  return {
    title: typeof r.name === "string" ? decode(r.name).slice(0, 140) : og ? decode(og) : null,
    image: imageOf(r.image) ?? httpsOnly(ogImg),
    servings: servingsOf(r.recipeYield),
    minutes: total ?? (parts || null),
    ingredients: cap(([r.recipeIngredient ?? r.ingredients].flat().filter((x) => typeof x === "string") as string[]).map(decode)),
    steps: cap(stepsOf(r.recipeInstructions), 40, 600),
  };
}

const ING_HEAD = /^(sestavine|potrebujemo|potrebujete|ingredients|zutaten)\b[^\n]*:?$/i;
const STEP_HEAD = /^(postopek|priprava|navodila|način priprave|instructions|method|directions|steps|preparation|zubereitung)\b[^\n]*:?$/i;
const bullet = (l: string) => l.replace(/^\s*(?:[-–•*·▢□☐]|\d+[.)])\s*/, "").trim();

/** A recipe copied as text: the title, "Sestavine"/"Ingredients" lines, then "Postopek"/"Method" steps. */
export function parseRecipeText(text: string): RecipeFields {
  const lines = text.replace(/\r/g, "").split("\n").map((l) => l.trim());
  const firstReal = lines.find((l) => l.length >= 3 && !ING_HEAD.test(l) && !STEP_HEAD.test(l));
  let mode: "head" | "ing" | "steps" = "head";
  const ingredients: string[] = [];
  const steps: string[] = [];
  for (const l of lines) {
    if (!l) continue;
    if (ING_HEAD.test(l)) {
      mode = "ing";
      continue;
    }
    if (STEP_HEAD.test(l)) {
      mode = "steps";
      continue;
    }
    if (mode === "ing") ingredients.push(bullet(l));
    else if (mode === "steps") steps.push(bullet(l));
  }
  const all = text.toLowerCase();
  const serv = all.match(/(?:za|serves|servings|porcij[eai]?|osebe|oseb)\s*:?\s*(\d{1,2})|(\d{1,2})\s*(?:porcij|oseb|servings|people)/);
  const mins = all.match(/(\d{1,3})\s*(?:min\b|minut)/);
  const hours = all.match(/(\d{1,2})\s*(?:h\b|ur[ea]?\b|hours?)/);
  return {
    title: firstReal ? firstReal.slice(0, 140) : null,
    image: null,
    servings: serv ? Number(serv[1] ?? serv[2]) || null : null,
    minutes: mins ? Number(mins[1]) + (hours ? Number(hours[1]) * 60 : 0) : hours ? Number(hours[1]) * 60 : null,
    ingredients: cap(ingredients),
    steps: cap(steps, 40, 600),
  };
}

/* ---------- quantities ---------- */

const UNITS =
  "kg|dag|g|mg|ml|cl|dl|l|žlic[aei]?|žličk[aei]?|čajn[aei] žličk[aei]|jediln[aei] žlic[aei]|tsp|tbsp|cups?|oz|lb|kos[aiov]?|pcs?|strok[aiov]?|cloves?|pest|ščepec|ščepca|vrečk[aei]?|lonček|lončka|pločevink[aei]?|cans?|glav[aei]?|šopek|šopka|rezin[aei]?|slices?|pinch";
const QTY_RE = new RegExp(String.raw`^((?:\d+[½¼¾⅓⅔]|\d+(?:[.,]\d+)?|\d+\/\d+|[½¼¾⅓⅔])(?:\s*[-–]\s*\d+(?:[.,]\d+)?)?)\s*((?:${UNITS})\.?)?\s+(.+)$`, "i");

/** "200 g moke" → { qty: "200 g", name: "moke" }; "2 jajci" → { qty: "2", name: "jajci" }; "sol" → { qty: "", name: "sol" }. */
export function splitQty(line: string): { qty: string; name: string } {
  const s = line.replace(/\s+/g, " ").trim();
  const m = s.match(QTY_RE);
  if (!m) return { qty: "", name: s };
  return { qty: [m[1], m[2]].filter(Boolean).join(" "), name: m[3].trim() };
}

const FRACTIONS: Record<string, number> = { "½": 0.5, "¼": 0.25, "¾": 0.75, "⅓": 1 / 3, "⅔": 2 / 3 };
function qtyNumber(s: string): number | null {
  if (FRACTIONS[s] != null) return FRACTIONS[s];
  const mixed = s.match(/^(\d+)([½¼¾⅓⅔])$/);
  if (mixed) return Number(mixed[1]) + FRACTIONS[mixed[2]];
  const f = s.match(/^(\d+)\/(\d+)$/);
  if (f) return Number(f[1]) / Number(f[2]);
  const v = Number(s.replace(",", "."));
  return Number.isFinite(v) ? v : null;
}
/** 1.5 → "1½", 0.25 → "¼", 12.4 → "12": readable in any language. */
const nice = (v: number) => {
  if (v >= 10) return String(Math.round(v));
  const r = Math.round(v * 4) / 4;
  const whole = Math.floor(r);
  const frac = ({ 0.25: "¼", 0.5: "½", 0.75: "¾" } as Record<number, string>)[r - whole] ?? "";
  return whole === 0 && frac ? frac : `${whole}${frac}`;
};

/** An ingredient line for more or fewer servings: "200 g moke" × 1.5 → "300 g moke". Lines without a number stay. */
export function scaleLine(line: string, factor: number): string {
  if (factor === 1) return line;
  const { qty, name } = splitQty(line);
  if (!qty) return line;
  const [num, ...unit] = qty.split(" ");
  const range = num.split(/\s*[-–]\s*/);
  const vals = range.map(qtyNumber);
  if (vals.some((v) => v == null)) return line;
  return `${vals.map((v) => nice(v! * factor)).join("–")}${unit.length ? ` ${unit.join(" ")}` : ""} ${name}`;
}

/* ---------- shop aisles ---------- */

export const AISLES = [
  { id: "produce", label: "Fruit & veg" },
  { id: "bakery", label: "Bread & bakery" },
  { id: "dairy", label: "Dairy & eggs" },
  { id: "meat", label: "Meat & fish" },
  { id: "pantry", label: "Pasta, rice & pantry" },
  { id: "frozen", label: "Frozen" },
  { id: "drinks", label: "Drinks" },
  { id: "household", label: "Home & care" },
  { id: "other", label: "Other" },
] as const;
export type Aisle = (typeof AISLES)[number]["id"];

const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

// Word starts (without diacritics), Slovenian and English. The first aisle that matches wins.
const AISLE_WORDS: [Aisle, string[]][] = [
  ["frozen", ["zamrznjen", "frozen", "sladoled", "ice cream", "smrznjen"]],
  ["drinks", ["voda", "vode", "water", "sok", "juice", "pivo", "beer", "vino", "wine", "kava", "coffee", "caj", "tea", "cola", "kokakol", "mineraln", "radensk", "energij", "red bull", "sirup"]],
  ["household", ["toaletn", "toilet", "papirnat", "brisac", "detergent", "pralni", "mehcalec", "cistil", "gobic", "sponge", "zobn", "tooth", "sampon", "shampoo", "milo", "soap", "gel za tusir", "deodorant", "vrecke za smeti", "bin bag", "foli", "alu folij", "pek papir", "baking paper", "vlazilni"]],
  ["meat", ["piscan", "piscanc", "chicken", "puran", "turkey", "govej", "govedin", "beef", "svinj", "pork", "mlet", "minced", "ground beef", "slanin", "bacon", "pancet", "prsut", "ham", "salam", "klobas", "sausage", "hrenovk", "tuna", "tune", "tun ", "losos", "salmon", "riba ", "ribe ", "ribj", "fish", "kozic", "shrimp", "prawn", "zrezek", "steak", "file"]],
  ["dairy", ["mleko", "mlek", "milk", "jajc", "jajca", "egg", "sir", "cheese", "parmezan", "mozzarel", "jogurt", "yog", "skut", "maslo", "masl", "butter", "smetan", "cream", "kisla smetana", "mascarpone", "feta", "ricotta", "kefir", "margarin"]],
  ["bakery", ["kruh", "bread", "zemlj", "kajzer", "zemljic", "toast", "bageta", "baguette", "tortilj", "tortilla", "pita", "rogljic", "croissant", "buns", "wrap"]],
  ["produce", ["paradiz", "tomat", "cebul", "onion", "cesen", "cesn", "garlic", "krompir", "potato", "korenj", "carrot", "paprik", "pepper", "kumar", "cucumber", "solat", "lettuce", "salad", "spinac", "spinach", "rukol", "rocket", "brokol", "broccoli", "cvetac", "cauliflower", "buc", "zucchin", "courgette", "jajcevec", "aubergine", "eggplant", "gob", "mushroom", "sampinjon", "avokad", "avocado", "limon", "lemon", "limet", "lime", "banan", "pomaranc", "orange", "jagod", "strawberr", "boroni", "blueberr", "malin", "raspberr", "grozdj", "grape", "hrusk", "pear", "breskv", "peach", "kivi", "kiwi", "ananas", "pineapple", "mango", "lubenic", "melon", "peteršilj", "petersilj", "parsley", "bazilik", "basil", "koriand", "coriander", "cilantro", "dill", "mint", "meta ", "drobnjak", "chive", "ingver", "ginger", "por ", "leek", "zelen", "celery", "fizol strok", "grah", "peas", "koruz", "corn", "jabolk", "apple", "slive", "plum", "cesnj", "cherr", "rdeca pesa", "beetroot", "zelje", "cabbage", "redkvic", "radish", "zeleni", "herbs"]],
  ["pantry", ["test", "pasta", "spaget", "spaghetti", "makaron", "penne", "njoki", "gnocchi", "riz", "rice", "kus", "couscous", "moka", "moke", "flour", "sladkor", "sugar", "sol", "salt", "poper", "popr", "olj", "oil", "kis", "vinegar", "omak", "sauce", "pelat", "passat", "konzerv", "canned", "fizol", "beans", "cicerik", "chickpea", "lec", "lentil", "ovsen", "oat", "kosmic", "cereal", "musli", "muesli", "med", "honey", "marmelad", "jam", "nutell", "cokolad", "chocolate", "kakav", "cocoa", "pecilni", "baking", "kvas", "yeast", "zacimb", "spice", "curry", "kumin", "cumin", "cimet", "cinnamon", "origano", "oregano", "timijan", "thyme", "rozmarin", "rosemary", "paprika v prahu", "jusna kocka", "stock", "bujon", "soja", "soy", "majonez", "mayo", "gorcic", "mustard", "kecap", "ketchup", "oreh", "nuts", "mandelj", "mandlj", "almond", "arasid", "peanut", "semen", "seeds", "drobtin", "breadcrumb", "zdrob", "semolina", "polent", "kokos", "coconut", "tortilja chips", "cips", "chips", "kreker", "cracker", "piskot", "biscuit", "cookie"]],
];

/** Which part of the shop an item is in, from its name ("200 g piščančjih prsi" → meat). */
export function aisleOf(text: string): Aisle {
  const t = ` ${plain(splitQty(text).name)} `;
  for (const [aisle, words] of AISLE_WORDS) {
    if (words.some((w) => t.includes(` ${w}`) || t.includes(`-${w}`))) return aisle;
  }
  return "other";
}

/** The same thing on a list: case, diacritics, quantities and word endings don't matter. */
export function itemKey(text: string) {
  return plain(splitQty(text).name)
    .replace(/[^a-z0-9 ]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    // Endings: "mleko"/"mleka", "jajci"/"jajc", "eggs"/"egg", "tomatoes"/"tomato".
    .map((w) => (w.length > 3 ? w.replace(/(es|s)$/, "") : w))
    .map((w) => (w.length > 3 ? w.replace(/[aeiou]$/, "") : w))
    .join(" ");
}

/** Items typed in one line: "milk, 6 eggs; bread" → ["milk", "6 eggs", "bread"]. */
export function splitItems(text: string): string[] {
  return text
    .split(/[,;\n]+/)
    .map((s) => s.replace(/^\s*[-•*]\s*/, "").replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .map((s) => s.slice(0, 120))
    .slice(0, 50);
}

/* ---------- foods the user doesn't eat ---------- */

/**
 * Lines of a recipe that contain a food the user avoids. Each avoided food is a word or phrase
 * ("apples", "red wine", "jabolka"); every word of it must start a word in the line, with
 * Slovenian and English endings allowed (jabolka → jabolčni, red wine → red wines).
 */
// Slovenian word starts (no diacritics) for English food words, so "apples" also finds "jabolko" on a
// Slovenian menu or recipe. The longest English start that fits the word is used.
const SL_FOOD: Record<string, string> = {
  apple: "jabol[kc]",
  pear: "hrus[kc]",
  plum: "sliv",
  cherr: "cesnj",
  strawberr: "jagod",
  banana: "banan",
  orange: "pomaranc",
  lemon: "limon",
  fish: "rib(?:a|e|i|o|am|ah|j|ic)\\b|ribj",
  tuna: "tun(?:a|e|o|in)\\b",
  salmon: "losos",
  shrimp: "kozic|rakc",
  prawn: "kozic|rakc",
  mushroom: "gob(?:a|e|i|o|ic|ov|n|am|ah)",
  pork: "svinj",
  beef: "gove[jd]",
  chicken: "piscan",
  lamb: "jagnj",
  veal: "telet",
  turkey: "puran",
  egg: "jaj[cn]",
  milk: "mle[kc]",
  cheese: "sir(?!up)",
  cream: "smetan",
  butter: "masl",
  walnut: "oreh|ores",
  hazelnut: "lesnik",
  almond: "mandelj|mandlj",
  peanut: "arasid",
  nut: "oreh|ores|lesnik|mandelj|mandlj|arasid",
  tomato: "paradiznik",
  onion: "cebul",
  garlic: "cesen|cesn(?!j)",
  pepper: "paprik",
  olive: "oliv",
  spinach: "spinac",
  cabbage: "zelj",
  bean: "fizol",
  lentil: "lec(?:a|e|i|o|in)\\b",
  corn: "koruz",
  rice: "riz(?!ling)",
  potato: "krompir",
  cucumber: "kumar",
  wine: "vin(?:o|a|u|om|sk)",
  red: "rdec",
  white: "bel(?:o|a|i|e)\\b",
  beer: "piv(?:o|a|u|om|sk)",
  coffee: "kav(?:a|e|i|o)\\b",
  chocolate: "cokolad",
  coconut: "kokos",
  spicy: "pekoc",
  lactose: "laktoz",
  gluten: "gluten",
};
const SL_KEYS = Object.keys(SL_FOOD).sort((a, b) => b.length - a.length);

export function avoidedIn(lines: string[], avoid: string): { food: string; line: string }[] {
  const foods = avoid
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2)
    .slice(0, 30);
  const out: { food: string; line: string }[] = [];
  for (const food of foods) {
    const res = plain(food)
      .split(/\s+/)
      .map((w) => w.replace(/[^a-z0-9]/g, ""))
      .filter(Boolean)
      .map((w) => {
        const own = w.length <= 3 ? `${w}(s|es)?\\b` : w.length >= 6 ? w.slice(0, -2) : w.slice(0, -1);
        const key = SL_KEYS.find((k) => w.startsWith(k));
        return new RegExp(`\\b(?:${own}${key ? `|${SL_FOOD[key]}` : ""})`);
      });
    if (!res.length) continue;
    const hit = lines.find((l) => res.every((re) => re.test(plain(l))));
    if (hit) out.push({ food, line: hit });
  }
  return out;
}

/* ---------- week meal plan ---------- */

export const SLOTS = [
  { id: "lunch", label: "Lunch" },
  { id: "dinner", label: "Dinner" },
] as const;
export type Slot = (typeof SLOTS)[number]["id"];
export const MEAL_KINDS = ["recipe", "leftovers", "student", "out", "other"] as const;
export type MealKind = (typeof MEAL_KINDS)[number];

export type PlannedMeal = {
  id: string;
  day: string; // YYYY-MM-DD
  slot: Slot;
  kind: MealKind;
  recipe_id: string | null;
  title: string;
  /** recipe: servings cooked */
  servings: number | null;
  /** what it cost, for meals without a recipe (a student meal's supplement, eating out) */
  price: number | null;
};

/** A real calendar day written YYYY-MM-DD. */
export const isDay = (d: unknown): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;
const dayMs = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (d: string, n: number) => iso(dayMs(d) + n * 864e5);
/** The Monday of the week a day is in. */
export const mondayOf = (d: string) => addDays(d, -((new Date(dayMs(d)).getUTCDay() + 6) % 7));
/** The 7 days of the week starting on a Monday. */
export const weekOf = (monday: string) => Array.from({ length: 7 }, (_, i) => addDays(monday, i));

const round2 = (v: number) => Math.round(v * 100) / 100;

/** What one serving of a recipe costs: the batch's cost over its servings. */
export function perServing(r: { cost: number | null; servings: number | null }): number | null {
  return r.cost != null && r.cost > 0 && r.servings ? round2(r.cost / r.servings) : null;
}

/**
 * What a planned meal costs: a recipe's servings at its cost per serving, the price typed for the
 * others; leftovers cost nothing more (they were counted when cooked). null when unknown.
 */
export function mealCost(m: PlannedMeal, recipes: Map<string, { cost: number | null; servings: number | null }>): number | null {
  if (m.kind === "leftovers") return 0;
  if (m.kind === "recipe") {
    const r = m.recipe_id ? recipes.get(m.recipe_id) : undefined;
    const each = r ? perServing(r) : null;
    return each === null ? null : round2(each * (m.servings ?? r?.servings ?? 1));
  }
  return m.price ?? null;
}

/** The week's money: total of the meals with a known cost, how many meals, how many without a price. */
export function weekCost(plan: PlannedMeal[], recipes: Map<string, { cost: number | null; servings: number | null }>) {
  let total = 0;
  let priced = 0;
  let unknown = 0;
  for (const m of plan) {
    const c = mealCost(m, recipes);
    if (c === null) unknown++;
    else {
      total += c;
      priced++;
    }
  }
  return { total: round2(total), meals: plan.length, priced, unknown, perMeal: priced ? round2(total / priced) : null };
}

// Things almost every kitchen has: offered on the list unticked.
const BASICS = /\b(sol|soli|salt|poper|popra|black pepper|olje|olja|oil|voda|vode|water)\b/;
// "ščepec soli", "malo olja", "salt to taste": the thing itself, for adding up.
const VAGUE = /^(scepec|scepca|malo|nekaj|pinch of|a pinch of|a little|some|a dash of)\s+|\s*,?\s*(po okusu|po zelji|to taste|optional|po potrebi)$/g;
// Units that add up across sizes: everything in grams or millilitres.
const BASE: Record<string, [string, number]> = { g: ["g", 1], dag: ["g", 10], kg: ["g", 1000], ml: ["ml", 1], cl: ["ml", 10], dl: ["ml", 100], l: ["ml", 1000] };
// Exact, never rounded down (a shopping list mustn't come up short): 1600 g → "1.6 kg", 150 ml → "1.5 dl".
const dec = (v: number) => String(Math.ceil(v * 100 - 1e-9) / 100);
const showBase = (unit: string, v: number) =>
  unit === "g" ? (v >= 1000 ? `${dec(v / 1000)} kg` : `${Math.ceil(v)} g`) : v >= 1000 ? `${dec(v / 1000)} l` : v >= 100 ? `${dec(v / 100)} dl` : `${Math.ceil(v)} ml`;

/**
 * Ingredients of the planned recipes, each scaled to the servings cooked, the same thing from several
 * recipes added up ("200 g moke" + "300 g moke" → "500 g moke"; different units are kept side by side).
 */
export function weekIngredients(items: { lines: string[]; factor: number; recipe: string }[]): { text: string; basic: boolean; recipes: string[] }[] {
  const groups = new Map<string, { name: string; qtys: string[]; recipes: Set<string> }>();
  for (const it of items)
    for (const raw of it.lines) {
      const line = scaleLine(raw.replace(/\s+/g, " ").trim(), it.factor);
      if (!line) continue;
      const { qty, name: full } = splitQty(line);
      const name = plain(full).replace(VAGUE, "").trim() ? full.replace(/^(ščepec|ščepca|malo|nekaj|pinch of|a pinch of|a little|some|a dash of)\s+/i, "").replace(/\s*,?\s*(po okusu|po želji|to taste|optional|po potrebi)$/i, "") : full;
      const key = itemKey(name);
      if (!key) continue;
      const g = groups.get(key) ?? { name, qtys: [], recipes: new Set<string>() };
      if (qty) g.qtys.push(qty);
      g.recipes.add(it.recipe);
      groups.set(key, g);
    }
  return [...groups.values()].map((g) => {
    // Add up amounts in the same unit: "200 g" + "1 kg" stay apart, "2" + "3" → "5".
    const byUnit = new Map<string, number | null>();
    const loose: string[] = [];
    for (const q of g.qtys) {
      const [n, ...u] = q.split(" ");
      const v = n.includes("–") || n.includes("-") ? null : qtyNumber(n);
      let unit = u.join(" ").toLowerCase().replace(/\.$/, "");
      let amount = v;
      if (v !== null && BASE[unit]) [unit, amount] = [BASE[unit][0], v * BASE[unit][1]];
      if (amount === null) loose.push(q);
      else byUnit.set(unit, (byUnit.get(unit) ?? 0) + amount);
    }
    const parts = [...[...byUnit].map(([u, v]) => (u === "g" || u === "ml" ? showBase(u, v!) : `${nice(v!)}${u ? ` ${u}` : ""}`)), ...loose];
    return {
      text: `${parts.length ? `${parts.join(" + ")} ` : ""}${g.name}`.slice(0, 120),
      basic: BASICS.test(plain(g.name)),
      recipes: [...g.recipes],
    };
  });
}

type PlanRecipe = { id: string; title: string; servings: number | null; status: "try" | "tried"; rating: number | null; ingredients: string[]; created_at: string };

/**
 * Fills the empty dinners from `from` to the week's end with the user's recipes: favourites (4–5 stars)
 * and ones to try in turn, none already in the week, none with a food the user avoids. A dinner cooked
 * for 2 leaves leftovers for the next day's lunch when that is empty.
 */
export function fillWeek(days: string[], from: string, plan: PlannedMeal[], recipes: PlanRecipe[], avoid: string): Omit<PlannedMeal, "id">[] {
  const used = new Set(plan.map((m) => m.recipe_id).filter(Boolean));
  const ok = recipes.filter((r) => !used.has(r.id) && !avoidedIn(r.ingredients, avoid).length);
  const fav = ok.filter((r) => r.status === "tried" && (r.rating ?? 0) >= 4).sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
  const fresh = ok.filter((r) => r.status === "try").sort((a, b) => a.created_at.localeCompare(b.created_at));
  const rest = ok.filter((r) => r.status === "tried" && (r.rating ?? 0) === 3);
  const order: PlanRecipe[] = [];
  for (let i = 0; i < Math.max(fav.length, fresh.length); i++) {
    if (fav[i]) order.push(fav[i]);
    if (fresh[i]) order.push(fresh[i]);
  }
  order.push(...rest);
  const taken = new Set(plan.map((m) => `${m.day}|${m.slot}`));
  const out: Omit<PlannedMeal, "id">[] = [];
  for (const day of days) {
    if (day < from || taken.has(`${day}|dinner`)) continue;
    const r = order.shift();
    if (!r) break;
    const next = addDays(day, 1);
    const leftovers = days.includes(next) && !taken.has(`${next}|lunch`);
    out.push({ day, slot: "dinner", kind: "recipe", recipe_id: r.id, title: r.title, servings: leftovers ? 2 : 1, price: null });
    taken.add(`${day}|dinner`);
    if (leftovers) {
      out.push({ day: next, slot: "lunch", kind: "leftovers", recipe_id: r.id, title: r.title, servings: 1, price: null });
      taken.add(`${next}|lunch`);
    }
  }
  return out;
}
