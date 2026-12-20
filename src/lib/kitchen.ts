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
const QTY_RE = new RegExp(String.raw`^((?:\d+(?:[.,]\d+)?|\d+\/\d+|[½¼¾⅓⅔])(?:\s*[-–]\s*\d+(?:[.,]\d+)?)?)\s*((?:${UNITS})\.?)?\s+(.+)$`, "i");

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
