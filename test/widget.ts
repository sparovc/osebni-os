// Home-screen widgets: the data the API gives, and the Scriptable script run in a strict stand-in for
// Scriptable's runtime (only the API members the docs list, so a typo or a missing method fails here).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { zonedToUtc, type CalEvent } from "../src/lib/calendars";
import { LOOKS } from "../src/lib/looks";
import {
  WIDGET_KEY_RE,
  keyFromRequest,
  newWidgetKey,
  WIDGET_PARTS,
  parseParts,
  scriptFromRequest,
  pickCar,
  pickEvents,
  pickMarkets,
  pickMusic,
  sparkPoints,
  pickForecast,
  pickKitchen,
  pickTasks,
  sfSymbol,
  recentMoves,
  topCategories,
  widgetKeyHash,
  widgetNote,
  withExams,
  type WidgetData,
} from "../src/lib/widget";
import { WIDGET_CHOICES, WIDGET_SCRIPT_VERSION, WIDGET_THEMES, widgetScript } from "../src/lib/widgetScript";

// ---- symbols, events, tasks, keys -----------------------------------------------------------------
assert.equal(sfSymbol("clear_day"), "sun.max.fill");
assert.equal(sfSymbol("clear_night"), "moon.stars.fill");
assert.equal(sfSymbol("partCloudy_day"), "cloud.sun.fill");
assert.equal(sfSymbol("prevCloudy_night"), "cloud.fill");
assert.equal(sfSymbol("overcast_lightRA_day"), "cloud.sun.rain.fill");
assert.equal(sfSymbol("overcast_heavyRA_day"), "cloud.heavyrain.fill");
assert.equal(sfSymbol("prevCloudy_modSHRA_day"), "cloud.sun.rain.fill");
assert.equal(sfSymbol("overcast_modSN_day"), "cloud.snow.fill");
assert.equal(sfSymbol("overcast_modRASN_day"), "cloud.sleet.fill");
assert.equal(sfSymbol("overcast_FZRA_night"), "cloud.sleet.fill");
assert.equal(sfSymbol("overcast_modTSRA_day"), "cloud.bolt.rain.fill");
assert.equal(sfSymbol("FG_day"), "cloud.fog.fill");
assert.equal(sfSymbol("overcast_lightDZ_day"), "cloud.drizzle.fill");
assert.equal(sfSymbol(""), "cloud.fill");

const iso = (day: string, t: string) => zonedToUtc(day, t).toISOString();
const ev = (title: string, day: string, from: string | null, to: string | null, extra: Partial<CalEvent> = {}): CalEvent => ({
  id: title,
  cal: "Mine",
  color: "#111",
  title,
  start: from ? iso(day, from) : day,
  end: from ? (to ? iso(day, to) : null) : to,
  allDay: !from,
  ...extra,
});
{
  const now = zonedToUtc("2026-12-22", "13:00");
  const list = pickEvents(
    [
      ev("Teorije organizacije (e-P-) UNI-redni", "2026-12-22", "08:00", "09:30", { kind: "electure" }),
      ev("Delo", "2026-12-22", "12:30", "20:00", { kind: "work", location: " Trgovina " }),
      ev("Dentist", "2026-12-22", "16:00", null),
      ev("Holiday", "2026-12-22", null, "2026-12-23"),
      ev("Management informacijskih sistemov (P-)", "2026-12-23", "12:00", "14:00", { kind: "lecture" }),
      ev("Later", "2026-12-24", "09:00", "10:00"),
    ],
    now,
    "2026-12-22",
    "2026-12-23",
  );
  assert.deepEqual(list.map((e) => e.title), ["Holiday", "Delo", "Dentist", "Management informacijskih sistemov"]);
  assert.deepEqual(list.map((e) => e.day), ["today", "today", "today", "tomorrow"]);
  assert.equal(list[0].start, null);
  assert.equal(list[1].now, true);
  assert.equal(list[1].start, "12:30");
  assert.equal(list[1].end, "20:00");
  assert.equal(list[1].place, "Trgovina");
  assert.equal(list[1].until, iso("2026-12-22", "20:00"));
  assert.equal(list[2].now, false);
  assert.equal(list[2].end, null);
  assert.equal(list[3].short, "MIS");
  assert.equal(list[3].at, iso("2026-12-23", "12:00"));
  assert.equal(pickEvents([ev("A", "2026-12-22", "14:00", "15:00")], now, "2026-12-22", "2026-12-23", 0).length, 0);
}
{
  // An exam day isn't "Nothing else planned": today's and tomorrow's exams join the events.
  const now = zonedToUtc("2026-12-22", "13:00");
  const base = pickEvents(
    [
      ev("Delo", "2026-12-22", "12:30", "20:00", { kind: "work" }),
      ev("Dentist", "2026-12-22", "16:00", null),
      ev("Holiday", "2026-12-22", null, "2026-12-23"),
      ev("Management informacijskih sistemov (P-)", "2026-12-23", "12:00", "14:00", { kind: "lecture" }),
    ],
    now,
    "2026-12-22",
    "2026-12-23",
  );
  const x = (label: string, day: string, time: string | null, kind = "exam") => ({ label, kind, short: null, day, time, place: null });
  const list = withExams(
    base,
    [
      x("Organizacijsko vedenje", "2026-12-22", "15.30"),
      x("Kolokvij 1 · PIS", "2026-12-22", null, "midterm"),
      x("Morning quiz", "2026-12-22", "09:00"),
      x("Izpit - Management informacijskih sistemov", "2026-12-23", "12:00"),
      x("Later exam", "2026-12-25", "10:00"),
    ],
    now,
    "2026-12-22",
    "2026-12-23",
  );
  assert.deepEqual(list.map((e) => e.title), [
    "Holiday",
    "Kolokvij 1 · PIS",
    "Delo",
    "Exam · Organizacijsko vedenje",
    "Dentist",
    "Management informacijskih sistemov",
  ]);
  const ov = list[3];
  assert.equal(ov.start, "15:30");
  assert.equal(ov.at, iso("2026-12-22", "15:30"));
  assert.equal(ov.kind, "exam");
  assert.equal(list[1].start, null);
  assert.equal(withExams([], [x("Teorije organizacije", "2026-12-22", null)], now, "2026-12-22", "2026-12-23")[0].title, "Exam · Teorije organizacije");
  // Also in a calendar: listed once. That course's lecture on the same day stays beside it.
  const cal = pickEvents(
    [
      ev("Organizacijsko vedenje (P-)", "2026-12-22", "08:00", "09:30", { kind: "lecture" }),
      ev("Izpit organizacijsko vedenje", "2026-12-22", "14:00", "16:00"),
    ],
    zonedToUtc("2026-12-22", "07:00"),
    "2026-12-22",
    "2026-12-23",
  );
  const once = withExams(cal, [x("Organizacijsko vedenje", "2026-12-22", "15:30")], zonedToUtc("2026-12-22", "07:00"), "2026-12-22", "2026-12-23");
  assert.deepEqual(once.map((e) => e.start), ["08:00", "14:00"]);
  const lec = withExams(cal.slice(0, 1), [x("Organizacijsko vedenje", "2026-12-22", "15:30")], zonedToUtc("2026-12-22", "07:00"), "2026-12-22", "2026-12-23");
  assert.deepEqual(lec.map((e) => e.title), ["Organizacijsko vedenje", "Exam · Organizacijsko vedenje"]);
}
{
  const t = pickTasks(
    [
      { title: "No date", day: null },
      { title: "Today", day: "2026-12-22" },
      { title: "Late", day: "2026-12-20" },
      { title: "Future", day: "2026-12-30" },
      { title: "x".repeat(80), day: "2026-12-21" },
    ],
    "2026-12-22",
  );
  assert.deepEqual([t.due, t.overdue, t.open], [3, 2, 4]);
  assert.deepEqual(t.list.map((x) => x.due), ["overdue", "overdue", "today", null]);
  assert.equal(t.list[0].title, "Late");
  assert.ok(t.list[1].title.length <= 60 && t.list[1].title.endsWith("…"));
}
{
  const k = newWidgetKey();
  assert.match(k, WIDGET_KEY_RE);
  assert.notEqual(k, newWidgetKey());
  assert.match(widgetKeyHash(k), /^[0-9a-f]{64}$/);
  const req = (h?: string, url = "https://x.test/api/widget") => new Request(url, { headers: h ? { authorization: h } : {} });
  assert.equal(keyFromRequest(req(`Bearer ${k}`)), k);
  assert.equal(keyFromRequest(req(`bearer ${k}`)), k);
  assert.equal(keyFromRequest(req(`Bearer ${k}x`)), null);
  assert.equal(keyFromRequest(req("Bearer oos_s=abc")), null);
  // Never from the address, where it would end up in logs.
  assert.equal(keyFromRequest(req(undefined, `https://x.test/api/widget?key=${k}`)), null);
}

{
  // Only parts the widget knows; anything else is dropped.
  assert.deepEqual([...parseParts("forecast, notes,bogus,NEWS")], ["forecast", "notes", "news"]);
  assert.equal(parseParts(null).size, 0);
  const now = zonedToUtc("2026-12-22", "13:20");
  const hours = ["12:00", "13:00", "14:00", "14:00", "15:00"].map((t, i) => ({
    time: zonedToUtc("2026-12-22", t).toISOString(),
    temp: 5 + i,
    icon: "clear_day",
    rain: 0,
  }));
  const f = pickForecast(
    hours,
    [
      { date: "2026-12-22", min: 1, max: 6, icon: "clear_day" },
      { date: "2026-12-23", min: 0, max: 4, icon: "overcast_lightRA_day", rainChance: 70 },
    ],
    now,
    "2026-12-22",
  );
  // From the hour now on, one an hour, local time.
  assert.deepEqual(f.hours.map((h) => h.hour), ["13", "14", "15"]);
  assert.equal(f.hours[0].symbol, "sun.max.fill");
  assert.deepEqual(f.days, [{ day: "Wed", symbol: "cloud.sun.rain.fill", low: 0, high: 4, rainPct: 70 }]);
  assert.equal(widgetNote("  Call   home\n\n\nbring keys "), "Call home\nbring keys");
  assert.ok(widgetNote("word ".repeat(80)).length <= 240);
  const k = pickKitchen([{ text: "Milk", done: false }, { text: "Eggs", done: true }, { text: "x".repeat(50), done: false }], [{ slot: "dinner", title: "Pasta" }]);
  assert.equal(k.open, 2);
  assert.equal(k.list[0], "Milk");
  assert.ok(k.list[1].length <= 40);
  assert.deepEqual(k.meals, [{ slot: "dinner", title: "Pasta" }]);
  assert.deepEqual(
    topCategories([{ name: "A", spent: 5, limit: null }, { name: "B", spent: 50, limit: 40 }, { name: "C", spent: 0, limit: null }]).map((c) => c.name),
    ["B", "A"],
  );
  assert.deepEqual(
    recentMoves([
      { day: "2026-12-21", amount: 12.4, category: "Food", note: "Spar" },
      { day: "2026-12-20", amount: 100, category: "Savings", note: "", kind: "transfer" },
      { day: "2026-12-20", amount: 250, category: "Pay", note: "", kind: "income" },
    ]),
    [
      { day: "Mon 21", what: "Spar", amount: 12.4, income: false },
      { day: "Sun 20", what: "Pay", amount: 250, income: true },
    ],
  );
  assert.deepEqual([...parseParts("markets,music,car,x")], ["markets", "music", "car"]);
  const req = (v?: string) => new Request("https://x.test/api/widget", { headers: v === undefined ? {} : { "X-Widget-Script": v } });
  assert.equal(scriptFromRequest(req("3")), 3);
  assert.equal(scriptFromRequest(req()), null);
  assert.equal(scriptFromRequest(req("x")), null);
  assert.equal(scriptFromRequest(req("-1")), null);
  // Charts are thinned to 24 closes, first and last kept.
  const pts = Array.from({ length: 100 }, (_, i) => [i, 100 + i] as [number, number]);
  const sp = sparkPoints(pts);
  assert.equal(sp.length, 24);
  assert.equal(sp[0], 100);
  assert.equal(sp[23], 199);
  assert.deepEqual(sparkPoints([[1, 1.23456789]]), [1.23457]);
  const mk = pickMarkets([
    { name: "Gone", quote: null },
    { name: "A very long index name that goes on", quote: { price: 5890.123456, currency: "USD", change: 0.008123, points: pts } },
  ]);
  assert.equal(mk.length, 1);
  assert.ok(mk[0].name.length <= 22 && mk[0].name.endsWith("…"));
  assert.equal(mk[0].change, 0.0081);
  assert.equal(mk[0].points.length, 24);
  assert.equal(pickMusic({ track: null, today: null, week: null, artists: [], next: null, under: [] }), null);
  const mu = pickMusic({
    track: { artist: "Band", name: "Song", album: "Album", cover: null, nowPlaying: true, at: null },
    today: 3,
    week: 20,
    artists: Array.from({ length: 8 }, (_, i) => ({ name: `A${i}`, plays: 10 - i })),
    next: null,
    under: [{ artist: "Band", title: "LP", lowest: 21 }, { artist: "Band", title: "No price", lowest: null }],
  })!;
  assert.equal(mu.track!.now, true);
  assert.equal(mu.artists.length, 5);
  assert.deepEqual(mu.vinyl, [{ artist: "Band", title: "LP", price: 21 }]);
  // The car: the latest entry of each kind, soonest first; one past its day or km is late.
  const car = pickCar(
    [
      { id: "a", name: "Mine", owned: true, km_now: 150000, target_price: null },
      { id: "b", name: "Wanted", owned: false, km_now: null, target_price: "8000" },
    ],
    [
      { car_id: "a", day: "2026-06-01", what: "Oil change", next_day: "2027-06-01", next_km: 165000 },
      { car_id: "a", day: "2025-06-01", what: "oil change", next_day: "2026-06-01", next_km: 150000 },
      { car_id: "a", day: "2026-01-10", what: "Inspection", next_day: "2026-12-20", next_km: null },
      { car_id: "a", day: "2026-03-01", what: "Wipers", next_day: null, next_km: null },
      { car_id: "a", day: "2026-05-01", what: "Timing belt", next_day: null, next_km: 151000 },
    ],
    [{ car_id: "b", price: "8500" }, { car_id: "b", price: 7900 }, { car_id: null, price: 1 }],
    "2026-12-22",
  )!;
  assert.deepEqual(car.own!.due.map((x) => [x.what, x.late]), [["Inspection", true], ["Timing belt", false], ["Oil change", false]]);
  assert.equal(car.own!.due[0].inDays, -2);
  assert.equal(car.own!.due[1].kmLeft, 1000);
  assert.deepEqual(car.own!.last, { what: "Oil change", day: "2026-06-01" });
  assert.deepEqual(car.watch, [{ name: "Wanted", ads: 2, min: 7900, target: 8000 }]);
  assert.equal(pickCar([], [], [], "2026-12-22"), null);
}

// ---- colours match the looks ----------------------------------------------------------------------
{
  const globals = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");
  const looks = readFileSync(new URL("../src/app/looks.css", import.meta.url), "utf8");
  const block = (id: string) => {
    if (id === "classic") return globals.slice(globals.indexOf(":root {"), globals.indexOf("}", globals.indexOf(":root {")));
    const at = looks.indexOf(`:root[data-look="${id}"] {`);
    assert.ok(at >= 0, id);
    return looks.slice(at, looks.indexOf("\n}", at));
  };
  for (const l of LOOKS) {
    const b = block(l.id);
    const t = WIDGET_THEMES[l.id];
    for (const name of ["card", "ink", "mut", "alert", "line"] as const) {
      const m = new RegExp(`--${name}:\\s*light-dark\\((#[0-9a-f]{6}),\\s*(#[0-9a-f]{6})\\)`, "i").exec(b);
      assert.ok(m, `${l.id} --${name}`);
      assert.deepEqual(t[name], [m[1].toLowerCase(), m[2].toLowerCase()], `${l.id} --${name}`);
    }
  }
}

// ---- the Scriptable script, in a strict stand-in for Scriptable ----------------------------------------
type Node =
  | { t: "text"; text: string; o: Record<string, unknown> }
  | { t: "date"; o: Record<string, unknown> }
  | { t: "image"; symbol: string; o: Record<string, unknown> }
  | { t: "spacer"; length: number | null }
  | { t: "stack"; vertical: boolean; o: Record<string, unknown>; kids: Node[] };
type Tree = { kind: string; texts: string[]; dates: number; images: string[]; root: Node & { t: "stack" } };

/** An object that throws on any member Scriptable doesn't have, so mistakes fail here and not on the phone. */
function strict<T extends object>(o: T, name: string, props: string[]): T {
  const ok = new Set([...props, ...Object.keys(o)]);
  return new Proxy(o, {
    get(t, p, r) {
      if (typeof p === "symbol" || p === "then" || p === "toJSON" || p === "constructor") return Reflect.get(t, p, r);
      if (!(p in t) && !ok.has(p)) throw new Error(`${name}.${p} doesn't exist in Scriptable`);
      return Reflect.get(t, p, r);
    },
    set(t, p, v) {
      if (typeof p === "string" && !ok.has(p)) throw new Error(`${name}.${p} can't be set in Scriptable`);
      return Reflect.set(t, p, v);
    },
  });
}

const FONTS = [
  "largeTitle", "title1", "title2", "title3", "headline", "subheadline", "body", "callout", "footnote", "caption1", "caption2",
  ...["ultraLight", "thin", "light", "regular", "medium", "semibold", "bold", "heavy", "black"].flatMap((w) => [
    `${w}SystemFont`, `${w}MonospacedSystemFont`, `${w}RoundedSystemFont`,
  ]),
  "systemFont", "italicSystemFont",
];
// Every SF Symbol the script may ask for, checked by hand in Apple's SF Symbols app (iOS 17 or later).
const SYMBOLS = new Set([
  "cloud.bolt.rain.fill", "cloud.hail.fill", "cloud.sleet.fill", "cloud.snow.fill", "cloud.heavyrain.fill", "cloud.moon.rain.fill",
  "cloud.sun.rain.fill", "cloud.drizzle.fill", "cloud.fog.fill", "moon.stars.fill", "sun.max.fill", "cloud.moon.fill", "cloud.sun.fill",
  "cloud.fill", "checklist", "circle", "exclamationmark.circle", "calendar", "checkmark.circle", "fork.knife", "tshirt",
  "eurosign.circle", "graduationcap", "exclamationmark.circle.fill", "exclamationmark.triangle.fill", "chart.line.uptrend.xyaxis",
  "music.note", "wrench.and.screwdriver",
]);
// Screens (points, portrait) and Apple's widget sizes on them: small, medium width and height, large height.
const SCREENS: Record<string, [number, number, number, number, number, number]> = {
  "iPhone 15": [393, 852, 158, 338, 158, 354],
  "iPhone 14": [390, 844, 158, 338, 158, 354],
  "iPhone SE": [375, 667, 148, 321, 148, 324],
  "iPhone 16 Pro Max": [440, 956, 170, 364, 170, 382],
};

type RunOpts = {
  family: string | null;
  param?: string;
  respond: (url: string) => { status: number; body: unknown } | Error;
  cache?: Map<string, string>;
  inWidget?: boolean;
  screen?: keyof typeof SCREENS;
  sheet?: number[];
  /** The phone's clock, for widgets that change with the time of day. */
  now?: number;
  /** Pictures from the web load (true) or fail. */
  pictures?: boolean;
};

// A clock that stands still at `fixed`, for the script only.
function fakeDate(fixed: number): DateConstructor {
  class FakeDate extends Date {
    constructor(...a: unknown[]) {
      if (a.length) super(...(a as [string]));
      else super(fixed);
    }
    static now() {
      return fixed;
    }
  }
  return FakeDate as unknown as DateConstructor;
}

async function runScript(script: string, o: RunOpts) {
  const root: Node & { t: "stack" } = { t: "stack", vertical: true, o: {}, kids: [] };
  const tree: Tree = { kind: "", texts: [], dates: 0, images: [], root };
  const urls: string[] = [];
  let set: unknown = null;
  let presented = "";
  let completed = false;
  const cache = o.cache ?? new Map<string, string>();
  const sheet = [...(o.sheet ?? [0, 1])];

  class Color {
    constructor(public hex: string, public alpha = 1) {
      assert.match(hex, /^#[0-9a-f]{6}$/i, "colour");
      assert.ok(alpha >= 0 && alpha <= 1);
    }
    static dynamic(a: Color, b: Color) {
      assert.ok(a instanceof Color && b instanceof Color, "Color.dynamic takes two colours");
      return new Color(a.hex, a.alpha);
    }
  }
  class Font {
    constructor(public name: string, public size: number) {
      assert.ok(typeof name === "string" && size > 0, "font");
    }
  }
  for (const f of FONTS) (Font as unknown as Record<string, unknown>)[f] = (size: number) => new Font(f, size);
  class Size {
    constructor(public width: number, public height: number) {}
  }
  const item = (kind: string, props: string[], extra: Record<string, unknown> = {}) => strict({ kind, ...extra } as Record<string, unknown>, kind, props);
  const textProps = ["font", "textColor", "lineLimit", "minimumScaleFactor", "shadowColor", "shadowOffset", "shadowRadius", "textOpacity", "url", "leftAlignText", "centerAlignText", "rightAlignText"];
  function container(kind: string, node: Node & { t: "stack" }) {
    const props = ["backgroundColor", "backgroundImage", "backgroundGradient", "spacing", "url", "size", "cornerRadius", "borderWidth", "borderColor",
      "refreshAfterDate", "addAccessoryWidgetBackground", "useDefaultPadding"];
    const self: Record<string, unknown> = {
      addText(t: string) {
        assert.equal(typeof t, "string");
        tree.texts.push(t);
        const x = item("WidgetText", textProps, { text: t });
        node.kids.push({ t: "text", text: t, o: x });
        return x;
      },
      addDate(d: Date) {
        assert.ok(d instanceof Date && !Number.isNaN(d.getTime()), "addDate takes a date");
        tree.dates++;
        const x = item("WidgetDate", [...textProps, "applyTimeStyle", "applyDateStyle", "applyRelativeStyle", "applyOffsetStyle", "applyTimerStyle"], {
          applyRelativeStyle() {}, applyTimerStyle() {}, applyOffsetStyle() {}, applyTimeStyle() {}, applyDateStyle() {},
        });
        node.kids.push({ t: "date", o: x });
        return x;
      },
      addImage(img: { symbol: string }) {
        assert.ok(img && typeof img.symbol === "string", "addImage takes an image");
        tree.images.push(img.symbol);
        const x = item("WidgetImage", ["image", "resizable", "imageSize", "imageOpacity", "cornerRadius", "borderWidth", "borderColor", "containerRelativeShape", "tintColor", "url", "leftAlignImage", "centerAlignImage", "rightAlignImage", "applyFittingContentMode", "applyFillingContentMode"]);
        node.kids.push({ t: "image", symbol: img.symbol, o: x });
        return x;
      },
      addSpacer(n?: number | null) {
        assert.ok(n === undefined || n === null || n >= 0);
        node.kids.push({ t: "spacer", length: n ?? null });
        return item("WidgetSpacer", ["length"]);
      },
      addStack() {
        const kid: Node & { t: "stack" } = { t: "stack", vertical: false, o: {}, kids: [] };
        node.kids.push(kid);
        return container("WidgetStack", kid);
      },
      setPadding(...p: number[]) {
        assert.equal(p.length, 4);
      },
    };
    if (kind === "WidgetStack")
      Object.assign(self, {
        layoutHorizontally() { node.vertical = false; },
        layoutVertically() { node.vertical = true; },
        topAlignContent() { node.o.align = "top"; }, centerAlignContent() { node.o.align = "center"; }, bottomAlignContent() { node.o.align = "bottom"; }, useDefaultPadding() {},
      });
    else
      Object.assign(self, Object.fromEntries(
        ["Small", "Medium", "Large", "ExtraLarge", "AccessoryInline", "AccessoryCircular", "AccessoryRectangular"].map((s) => [`present${s}`, async () => { presented = s; }]),
      ));
    const proxy = strict(self, kind, props);
    node.o = self;
    return proxy;
  }
  class ListWidget {
    constructor() {
      return container("ListWidget", root);
    }
  }
  const SFSymbol = {
    named(n: string) {
      assert.ok(SYMBOLS.has(n), `SF Symbol ${n} not checked`);
      return strict({ image: { symbol: n }, applyFont(f: Font) { assert.ok(f instanceof Font); } }, "SFSymbol", ["applyFont", "image"]);
    },
  };
  class Point {
    constructor(public x: number, public y: number) {
      assert.ok(Number.isFinite(x) && Number.isFinite(y), "point");
    }
  }
  class Path {
    points: Point[] = [];
    constructor() {
      return strict(this, "Path", ["move", "addLine", "addLines", "addRect", "addRects", "addEllipse", "addRoundedRect", "addCurve", "addQuadCurve", "closeSubpath"]);
    }
    addLines(p: Point[]) {
      assert.ok(Array.isArray(p) && p.length > 1 && p.every((x) => x instanceof Point), "addLines takes points");
      this.points.push(...p);
    }
  }
  class DrawContext {
    size: Size | null = null;
    opaque = true;
    respectScreenScale = false;
    paths = 0;
    constructor() {
      return strict(this, "DrawContext", ["size", "opaque", "respectScreenScale", "getImage", "drawImageInRect", "drawImageAtPoint", "setFillColor", "setStrokeColor", "setLineWidth",
        "fill", "fillRect", "fillEllipse", "stroke", "strokeRect", "strokeEllipse", "addPath", "strokePath", "fillPath", "drawText", "drawTextInRect", "setFont", "setTextColor",
        "setTextAlignedLeft", "setTextAlignedCenter", "setTextAlignedRight"]);
    }
    addPath(p: Path) {
      assert.ok(p instanceof Path);
      this.paths++;
    }
    setStrokeColor(c: Color) {
      assert.ok(c instanceof Color);
    }
    setLineWidth(n: number) {
      assert.ok(n > 0);
    }
    strokePath() {
      assert.ok(this.paths > 0, "strokePath after addPath");
    }
    getImage() {
      assert.ok(this.size instanceof Size, "a size first");
      return { symbol: "chart" };
    }
  }
  class Request {
    headers: Record<string, string> = {};
    timeoutInterval = 60;
    method = "GET";
    response: { statusCode: number } | null = null;
    constructor(public url: string) {
      assert.match(url, /^https:\/\//);
      urls.push(url);
      return strict(this, "Request", ["url", "method", "headers", "body", "timeoutInterval", "onRedirect", "allowInsecureRequest", "response", "load", "loadString", "loadJSON", "loadImage"]);
    }
    async loadImage() {
      assert.ok(!/\/api\//.test(this.url), "pictures only from the web");
      assert.equal(this.headers.Authorization, undefined, "the key never goes to another site");
      if (o.pictures === false) throw new Error("offline");
      return { symbol: "picture" };
    }
    async loadJSON() {
      assert.match(this.url, /^https:\/\/[^/]+\/api\/widget(\?parts=[a-z]+(,[a-z]+)*)?$/);
      assert.match(this.headers.Authorization ?? "", /^Bearer oosw_/);
      assert.equal(this.headers["X-Widget-Script"], String(WIDGET_SCRIPT_VERSION), "the script says its version");
      const r = o.respond(this.url);
      if (r instanceof Error) throw r;
      this.response = { statusCode: r.status };
      return r.body;
    }
  }
  const FileManager = {
    local: () =>
      strict(
        {
          cacheDirectory: () => "/cache",
          documentsDirectory: () => "/docs",
          joinPath: (a: string, b: string) => `${a}/${b}`,
          writeString: (p: string, s: string) => void cache.set(p, s),
          readString: (p: string) => cache.get(p) ?? null,
          fileExists: (p: string) => cache.has(p),
          writeImage: (p: string, img: { symbol: string }) => void cache.set(p, img.symbol),
          readImage: (p: string) => ({ symbol: cache.get(p) ?? "picture" }),
        },
        "FileManager",
        [],
      ),
  };
  const scr = SCREENS[o.screen ?? "iPhone 14"];
  const Device = strict(
    { isPhone: () => true, isPad: () => false, screenSize: () => new Size(scr[0], scr[1]), screenScale: () => 3 },
    "Device",
    ["name", "systemName", "systemVersion", "model", "isPhone", "isPad", "screenSize", "screenResolution", "screenScale", "screenBrightness", "isInPortrait", "isUsingDarkAppearance", "locale", "language"],
  );
  class Alert {
    title = "";
    message = "";
    actions: string[] = [];
    constructor() {
      return strict(this, "Alert", ["title", "message", "addAction", "addDestructiveAction", "addCancelAction", "addTextField", "addSecureTextField", "textFieldValue", "present", "presentAlert", "presentSheet"]);
    }
    addAction(t: string) {
      assert.equal(typeof t, "string");
      this.actions.push(t);
    }
    addCancelAction(t: string) {
      assert.equal(typeof t, "string");
    }
    async presentSheet() {
      const i = sheet.shift() ?? -1;
      assert.ok(i < this.actions.length);
      return i;
    }
  }
  const inWidget = o.inWidget ?? true;
  const config = strict({ widgetFamily: o.family, runsInWidget: inWidget, runsInApp: !inWidget, runsWithSiri: false, runsInActionExtension: false, runsInNotification: false, runsFromHomeScreen: false, runsInAccessoryWidget: (o.family ?? "").startsWith("accessory") }, "config", []);
  const args = strict({ widgetParameter: o.param ?? null, queryParameters: {}, plainTexts: [], urls: [], fileURLs: [], images: [] }, "args", []);
  const Script = strict(
    {
      setWidget(w: unknown) {
        assert.equal(set, null, "setWidget once");
        set = w;
      },
      complete() {
        completed = true;
      },
      name: () => "Personal OS",
    },
    "Script",
    [],
  );
  const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
  const names = ["Color", "Font", "Size", "Point", "Path", "DrawContext", "ListWidget", "SFSymbol", "Request", "FileManager", "Device", "Alert", "config", "args", "Script", "Date"];
  const run = new AsyncFunction(...names, script);
  await run(Color, Font, Size, Point, Path, DrawContext, ListWidget, SFSymbol, Request, FileManager, Device, Alert, config, args, Script, o.now ? fakeDate(o.now) : Date);
  assert.ok(completed, "Script.complete()");
  if (inWidget) assert.ok(set, "Script.setWidget()");
  return { tree, widget: (set ?? root.o) as Record<string, unknown> | null, cache, urls, presented, screen: scr };
}

/** Every link a part of the widget opens when tapped (the widget's own link not counted). */
function taps(n: Node, out: string[] = [], top = true): string[] {
  if (n.t !== "stack") return out;
  if (!top && typeof n.o.url === "string") out.push(n.o.url);
  for (const k of n.kids) taps(k, out, false);
  return out;
}
/** The colours of the texts that say `t`. */
function colours(n: Node, t: string, out: { hex: string; alpha: number }[] = []) {
  if (n.t === "text" && n.text === t) out.push(n.o.textColor as { hex: string; alpha: number });
  if (n.t === "stack") for (const k of n.kids) colours(k, t, out);
  return out;
}

/**
 * How tall the drawn widget is, worked out from the tree the way iOS lays it out: a vertical stack adds up
 * its rows and the spacing between them, a horizontal one is as tall as its tallest item, a flexible
 * spacer can shrink to nothing and a text is as tall as its line limit allows. Line heights per font as
 * iOS draws them (SF and the rounded and mono faces about 1.2 × the size, Avenir Next Condensed 1.37,
 * Georgia and Courier about 1.15).
 */
function heightOf(n: Node): number {
  const lineH = (o: Record<string, unknown>) => {
    const f = o.font as { name: string; size: number };
    const k = /Avenir/.test(f.name) ? 1.37 : /Georgia|Courier/.test(f.name) ? 1.15 : 1.2;
    return f.size * k;
  };
  if (n.t === "text") return ((n.o.lineLimit as number) || 1) * lineH(n.o);
  if (n.t === "date") return lineH(n.o);
  if (n.t === "image") return (n.o.imageSize as { height: number }).height;
  if (n.t === "spacer") return n.length ?? 0;
  const size = n.o.size as { height: number } | undefined;
  if (size && size.height > 0) return size.height;
  const hs = n.kids.map(heightOf);
  if (!n.vertical) return Math.max(0, ...hs);
  const sp = (n.o.spacing as number) || 0;
  return hs.reduce((a, b) => a + b, 0) + sp * Math.max(0, n.kids.length - 1);
}
const familyHeight = (family: string | null, s: [number, number, number, number, number, number]) =>
  family === "small" ? s[2] : family === "medium" ? s[4] : family === "large" ? s[5] : 2 * s[5] - s[4];

const ago = (min: number) => new Date(Date.now() + min * 60e3).toISOString();
const DATA: WidgetData = {
  v: 1,
  at: new Date().toISOString(),
  date: "Tue 22 Dec",
  name: "Test",
  events: [
    { day: "today", start: "12:30", end: "20:00", title: "Delo", short: "Delo", kind: "work", place: "Trgovina", now: true, at: ago(-30), until: ago(300) },
    { day: "today", start: "21:00", end: null, title: "Call home", short: "Call home", kind: "personal", place: null, now: false, at: ago(120), until: null },
    { day: "tomorrow", start: "08:00", end: "09:30", title: "Osnove statistike", short: "OS", kind: "lecture", place: "P1", now: false, at: ago(19 * 60), until: null },
    { day: "tomorrow", start: "12:00", end: "14:00", title: "Spletne tehnologije v praksi", short: "STP", kind: "lecture", place: "P2", now: false, at: ago(23 * 60), until: null },
  ],
  tasks: {
    due: 3,
    overdue: 1,
    open: 7,
    list: [
      { title: "Hand in report", due: "overdue" },
      { title: "Buy milk", due: "today" },
      { title: "Call the bank", due: "today" },
      { title: "Read chapter 3", due: null },
      { title: "Book the dentist", due: null },
      { title: "Sort the photos", due: null },
    ],
  },
  weather: { place: "Duplje", temp: 9.6, feels: 7, text: "Mostly cloudy", symbol: "cloud.sun.fill", low: 2, high: 11, rainPct: 20 },
  budget: { left: 189, limit: 307, perDay: 17.18 },
  exam: { title: "Projekt · STP", inDays: 1 },
  forecast: {
    hours: Array.from({ length: 12 }, (_, i) => ({ hour: String((14 + i) % 24).padStart(2, "0"), symbol: i > 4 ? "cloud.moon.fill" : "cloud.sun.fill", temp: 9 - i * 0.5, rain: 0 })),
    days: ["Wed", "Thu", "Fri", "Sat", "Sun", "Mon"].map((day, i) => ({ day, symbol: i % 2 ? "cloud.snow.fill" : "sun.max.fill", low: -2 + i, high: 4 + i, rainPct: i % 2 ? 60 : null })),
  },
  wear: "Puffer jacket, hoodie and beanie",
  money: {
    spent: 118,
    daysLeft: 10,
    top: [{ name: "Food", spent: 64.2, limit: 120 }, { name: "Fuel", spent: 40, limit: 35 }, { name: "Going out", spent: 13.8, limit: null }],
    recent: [
      { day: "Mon 21", what: "Spar", amount: 12.4, income: false },
      { day: "Sun 20", what: "Pay", amount: 250, income: true },
      { day: "Sat 19", what: "Petrol", amount: 40, income: false },
    ],
    balance: 1240,
  },
  portfolio: { value: 2300, dayEur: 12, dayPct: 0.0052, plPct: 0.08 },
  exams: [
    { title: "Projekt · STP", inDays: 1, date: "Wed 23 Dec", time: "11:00", place: "P3" },
    { title: "Izpit · OS", inDays: 9, date: "Thu 31 Dec", time: null, place: null },
  ],
  notes: [
    { text: "Ask about the internship form before Friday", pinned: true },
    { text: "Ideas for the garage: shelf above the bench, hooks for the bike", pinned: false },
  ],
  kitchen: { open: 9, list: ["Milk", "Eggs", "Rice", "Onions", "Garlic", "Feta", "Lemons", "Tortillas"], meals: [{ slot: "dinner", title: "Chili con carne" }] },
  news: [
    { title: "Parliament passes the new housing law after a long debate", source: "RTV SLO", level: 4 },
    { title: "Storm warning for the north of the country tonight", source: "24ur", level: 5 },
    { title: "Central bank keeps interest rates as they are for now", source: "Reuters", level: 3 },
    { title: "New tram line for the capital gets its money from the EU", source: "Euronews", level: 3 },
    { title: "Chip maker shows a phone that folds twice", source: "The Verge", level: 3 },
  ],
  fuel: { petrol: 1.529, diesel: 1.559, near: [{ kind: "petrol", name: "Petrol Kranj", price: 1.489, km: 3.2 }] },
  markets: [
    ["S&P 500", 5890.12, 0.0081],
    ["Nasdaq", 19020.5, 0.012],
    ["Euro Stoxx 50", 4920.3, -0.0042],
    ["DAX", 19800.4, -0.001],
    ["FTSE All-World ETF", 128.44, 0.0035],
    ["EUR/USD", 1.0412, 0.0008],
    ["Gold", 2630.5, 0.004],
    ["Bitcoin", 92000, -0.021],
  ].map(([name, price, change], i) => ({
    name: name as string,
    price: price as number,
    currency: "EUR",
    change: change as number,
    points: Array.from({ length: 24 }, (_, j) => 100 + Math.sin(i + j / 3) * 2 + j * (change as number) * 50),
  })),
  music: {
    track: { artist: "The Made-up Band", name: "Night Drive", album: "City Lights", cover: "https://coverartarchive.org/release/0000/front-250.jpg", now: false, at: ago(-25) },
    today: 14,
    week: 212,
    artists: ["The Made-up Band", "Second Band", "Third Act", "Fourth Wall", "Fifth Gear"].map((name, i) => ({ name, plays: 40 - i * 6 })),
    next: { artist: "Another Band", title: "Slow Morning", cover: "https://coverartarchive.org/release/0001/front-250.jpg" },
    vinyl: [{ artist: "The Made-up Band", title: "City Lights", price: 24 }],
  },
  car: {
    own: {
      name: "Honda Civic",
      km: 152300,
      due: [
        { what: "Winter tyres check", day: "2026-12-20", km: null, inDays: -2, kmLeft: null, late: true },
        { what: "Oil change", day: "2027-01-10", km: 155000, inDays: 19, kmLeft: 2700, late: false },
        { what: "Inspection", day: "2027-03-04", km: null, inDays: 72, kmLeft: null, late: false },
      ],
      last: { what: "Brake pads", day: "2026-11-02" },
    },
    watch: [
      { name: "BMW E46 330i", ads: 6, min: 7900, target: 8500 },
      { name: "Mazda MX-5 NB", ads: 3, min: 9400, target: 8000 },
    ],
  },
};
const EMPTY: WidgetData = {
  ...DATA,
  events: [],
  tasks: { due: 0, overdue: 0, open: 0, list: [] },
  weather: null,
  budget: null,
  exam: null,
  forecast: null,
  wear: null,
  money: null,
  portfolio: null,
  exams: [],
  notes: [],
  kitchen: { open: 0, list: [], meals: [] },
  news: [],
  fuel: null,
  markets: [],
  music: null,
  car: null,
};
// What the site sends: only the parts asked for, as it really does.
function answer(data: WidgetData) {
  return (url: string) => {
    const parts = parseParts(new URL(url).searchParams.get("parts"));
    const body: Record<string, unknown> = { ...data };
    for (const k of WIDGET_PARTS) if (!parts.has(k)) delete body[k];
    return { status: 200, body };
  };
}

// iOS 27's extra large widget (4 × 6 icons) is a size Scriptable's docs don't name yet.
const FAMILIES = ["small", "medium", "large", "extraLargePortrait", "accessoryInline", "accessoryCircular", "accessoryRectangular", null];
const PARAMS = ["", "auto", "schedule", "tasks", "weather", "money", "markets", "study", "kitchen", "notes", "news", "fuel", "car", "music", "wear", " Tasks ", "vreme", "weather, tasks, notes", "today+money", "bogus"];

async function widgetTests() {
  for (const l of LOOKS) {
    for (const mode of ["auto", "light", "dark"] as const) {
      const key = newWidgetKey();
      const script = widgetScript({ site: "https://osebni-os.example.app/", key, look: l.id, mode, made: "22 Dec 2026" });
      assert.ok(!/__[A-Z]+__/.test(script), "every placeholder filled");
      assert.ok(script.includes(`const KEY = "${key}";`));
      assert.ok(script.includes('const SITE = "https://osebni-os.example.app";'));
      const params = mode === "auto" ? PARAMS : ["", "weather", "money", "weather, tasks, notes"];
      for (const family of FAMILIES)
        for (const param of params)
          for (const data of [DATA, EMPTY]) {
            const at = `${l.id} ${mode} ${family} "${param}" ${data === DATA ? "data" : "empty"}`;
            const { tree, widget, screen } = await runScript(script, { family, param, respond: answer(data) });
            const all = tree.texts.join(" | ");
            const has = (s: string) => all.toLowerCase().includes(s.toLowerCase());
            assert.ok(tree.texts.length > 0, `${at}: shows something`);
            assert.ok(!all.includes("undefined") && !all.includes("NaN") && !all.includes("null"), `${at}: ${all}`);
            // "No tasks due" once at most (it was there twice).
            assert.ok(all.split("No tasks due").length <= 2, `${at}: ${all}`);
            const r = widget!.refreshAfterDate as Date;
            assert.ok(r instanceof Date && r.getTime() > Date.now() && r.getTime() <= Date.now() + 15 * 60e3 + 5e3, at);
            if (family && !family.startsWith("accessory")) {
              // Everything fits: nothing cut off at the top or the bottom.
              const h = heightOf(tree.root) + 28;
              const max = familyHeight(family, screen);
              assert.ok(h <= max, `${at}: ${Math.round(h)} pt tall, the widget is ${max}`);
              if ((family === "large" || family === "extraLargePortrait") && data === DATA && !/notes|fuel|wear|bogus|today\+|auto/.test(param)) {
                if (process.env.FILL) console.log(`${Math.round((100 * h) / max)}% ${at}`);
                else assert.ok(h >= max * 0.7, `${at}: only ${Math.round(h)} of ${max} pt used`);
              }
            }
            if (param === "bogus" && family && !family.startsWith("accessory")) assert.ok(all.includes("Unknown: bogus"), all);
            if (data !== DATA || mode !== "auto") continue;
            if (family === "medium" && !param) assert.ok(all.includes("Delo") && all.includes("Hand in report"), all);
            if (family === "small" && !param) assert.ok(/now/i.test(all) && all.includes("12:30"), all);
            if (family === "large" && !param) for (const s of ["Delo", "Hand in report", "189 €", "Projekt · STP", "Tomorrow"]) assert.ok(has(s), `${s}: ${all}`);
            if (family === "extraLargePortrait" && !param)
              for (const s of ["Spletne tehnologije v praksi", "Book the dentist", "189 €", "Projekt · STP", ...(l.id === "classic" ? ["Puffer jacket, hoodie and beanie"] : [])])
                assert.ok(all.includes(s), `${s}: ${all}`);
            if (family === "accessoryInline" && !param) assert.equal(all, "12:30 Delo · 10°");
            const big = family === "large" || family === "extraLargePortrait" || family === "medium";
            if (big && param === "weather") for (const s of ["Duplje", "10°", "Wed"]) assert.ok(has(s), `${s}: ${all}`);
            if (big && param === "money") assert.ok(all.includes("189 €") || all.includes("Food"), all);
            if (family === "large" && param === "money") for (const s of ["189 €", "Food", "Portfolio", "2.300 €", "+0,5 %"]) assert.ok(all.includes(s), `${s}: ${all}`);
            if (big && param === "study") assert.ok(all.includes("Projekt · STP") && all.includes("Izpit · OS"), all);
            if (big && param === "kitchen") assert.ok(all.includes("Milk") && all.includes("Chili con carne"), all);
            if (big && param === "notes") assert.ok(all.includes("Ask about the internship form before Friday"), all);
            if (big && param === "news") assert.ok(all.includes("Storm warning for the north of the country tonight"), all);
            if (big && param === "fuel") assert.ok(all.includes("1,529 €") && all.includes("1,559 €"), all);
            if (param === "wear" && family && !family.startsWith("accessory")) assert.ok(all.includes("Puffer jacket, hoodie and beanie"), all);
            if (family === "medium" && param === "weather, tasks, notes") assert.ok(has("Duplje") && has("Hand in report"), all);
            if (big && param === "markets") for (const s of ["2.300 €", "S&P 500", "+0,8 %"]) assert.ok(has(s), `${s}: ${all}`);
            if (family === "large" && param === "markets") assert.ok(all.includes("Bitcoin") && tree.images.includes("chart"), all);
            if (big && param === "music") assert.ok(all.includes("Night Drive") && tree.images.includes("picture"), all);
            if (family === "large" && param === "music") for (const s of ["Slow Morning", "Second Band", "24 €"]) assert.ok(has(s), `${s}: ${all}`);
            if (big && param === "car") assert.ok(has("Honda Civic") && has("Late · since 20 Dec"), all);
            if (family === "large" && param === "car") for (const s of ["Oil change", "Watching", "BMW E46 330i", "1,529 €"]) assert.ok(has(s), `${s}: ${all}`);
            if (family === "accessoryRectangular" && param === "car") assert.ok(all.includes("Winter tyres check"), all);
            if (family === "accessoryInline" && param === "markets") assert.equal(all, "Portfolio +0,5 %");
            if (family === "accessoryInline" && param === "music") assert.equal(all, "Night Drive – The Made-up Band");
            // Tapping a part opens its own tab (not on small widgets, which have one link).
            const links = taps(tree.root);
            if (family === "small" || family?.startsWith("accessory")) assert.deepEqual(links, [], at);
            if (family === "medium" && !param) for (const s of ["/#calendar", "/#tasks", "/"]) assert.ok(links.some((u) => u.endsWith(s)), `${s}: ${links}`);
            if (family === "large" && !param) for (const s of ["/#calendar", "/#tasks", "/#markets/budget", "/#study"]) assert.ok(links.includes("https://osebni-os.example.app" + s), `${s}: ${links}`);
            // What's on now counts down to its end by itself.
            // (A small widget leaves it out when a tall font leaves no room for it.)
            if ((family === "medium" || family === "large" || family === "accessoryRectangular" || (family === "small" && l.id === "classic")) && (!param || param === "schedule"))
              assert.ok(tree.dates >= 1, `${at}: no live time`);
          }
      // Each widget asks only for what it shows.
      const asks = async (family: string, param: string) => (await runScript(script, { family, param, respond: answer(DATA) })).urls[0];
      if (mode === "auto") {
        assert.equal(await asks("small", ""), "https://osebni-os.example.app/api/widget");
        assert.equal(await asks("accessoryRectangular", "weather"), "https://osebni-os.example.app/api/widget");
        assert.equal(await asks("medium", "weather"), "https://osebni-os.example.app/api/widget?parts=forecast,wear");
        assert.equal(await asks("small", "notes"), "https://osebni-os.example.app/api/widget?parts=notes");
        assert.equal(await asks("medium", "markets"), "https://osebni-os.example.app/api/widget?parts=markets,portfolio");
        assert.equal(await asks("accessoryRectangular", "music"), "https://osebni-os.example.app/api/widget?parts=music");
        assert.equal(await asks("large", "car"), "https://osebni-os.example.app/api/widget?parts=car,fuel");
      }
    }
  }
  const script = widgetScript({ site: "https://x.test", key: newWidgetKey(), look: "collage", mode: "auto", made: "22 Dec 2026" });
  // Settings lists the same choices the script knows, and each one draws something of its own.
  assert.ok(script.includes(`const CHOICES = [${WIDGET_CHOICES.map((c) => JSON.stringify(c.id)).join(", ")}];`));
  for (const c of WIDGET_CHOICES) assert.ok(script.includes(`  ${c.id}: "${c.id}",`) || script.includes(` ${c.id}: "${c.id}"`), c.id);
  // Fits on every phone size, the smallest included, in every look, offline too (with its note at the bottom).
  for (const l of LOOKS) {
    const sc = widgetScript({ site: "https://x.test", key: newWidgetKey(), look: l.id, mode: "auto", made: "22 Dec 2026" });
    for (const screen of Object.keys(SCREENS) as (keyof typeof SCREENS)[])
      for (const family of ["small", "medium", "large", "extraLargePortrait"])
        for (const param of PARAMS)
          for (const stale of [false, true]) {
            const body = { ...DATA, stale };
            const { tree, screen: s } = await runScript(sc, { family, param, screen, respond: answer(body as WidgetData) });
            const h = heightOf(tree.root) + 28;
            assert.ok(h <= familyHeight(family, s), `${l.id} ${screen} ${family} "${param}"${stale ? " offline" : ""}: ${Math.round(h)} pt`);
          }
  }
  // Muted text is the ink made see-through (it keeps its place when iOS tints the Home Screen); warnings
  // carry a sign and the head font as well as the colour.
  for (const l of LOOKS) {
    const sc = widgetScript({ site: "https://x.test", key: newWidgetKey(), look: l.id, mode: "light", made: "x" });
    const { tree } = await runScript(sc, { family: "medium", param: "money", respond: answer(DATA) });
    const [c] = colours(tree.root, "of 307 € · 17 € a day");
    assert.ok(c && c.hex === WIDGET_THEMES[l.id].ink[0] && c.alpha >= 0.4 && c.alpha <= 0.9, `${l.id}: ${JSON.stringify(c)}`);
    assert.ok(tree.images.includes("exclamationmark.triangle.fill"), l.id);
  }
  // Covers are loaded once and kept; without a connection the widget still draws, without them.
  {
    const first = await runScript(script, { family: "large", param: "music", respond: answer(DATA) });
    assert.equal(first.urls.filter((u) => u.includes("coverartarchive")).length, 2);
    const again = await runScript(script, { family: "large", param: "music", respond: answer(DATA), cache: first.cache });
    assert.equal(again.urls.filter((u) => u.includes("coverartarchive")).length, 0);
    const off = await runScript(script, { family: "large", param: "music", respond: answer(DATA), pictures: false });
    assert.ok(off.tree.texts.includes("Night Drive") && !off.tree.images.includes("picture"), off.tree.texts.join(" | "));
  }
  // auto: weekday morning the weather and the day, midday the overview, evenings tomorrow, weekend days
  // the kitchen; it refreshes when the next part of the day starts.
  {
    const at = (iso: string) => Date.parse(iso);
    // In the evening today's events are over: only tomorrow's are left.
    const run = async (family: string, iso: string, data = DATA) => {
      const r = await runScript(script, { family, param: "auto", respond: answer(data), now: at(iso) });
      return { ...r, tree: { ...r.tree, texts: r.tree.texts.map((t) => t.toLowerCase()) } };
    };
    const morning = await run("large", "2026-12-22T07:30:00Z");
    assert.ok(morning.tree.texts.includes("duplje") && morning.tree.texts.includes("delo") && morning.tree.texts.includes("hand in report"), morning.tree.texts.join(" | "));
    const late = await run("medium", "2026-12-22T09:52:00Z");
    assert.equal((late.widget!.refreshAfterDate as Date).getTime(), at("2026-12-22T10:00:05Z"));
    const small = await run("small", "2026-12-22T07:30:00Z");
    assert.ok(small.tree.texts.includes("duplje"), small.tree.texts.join(" | "));
    const noon = await run("medium", "2026-12-22T13:00:00Z");
    assert.ok(noon.tree.texts.includes("hand in report") && !noon.tree.texts.includes("duplje"), noon.tree.texts.join(" | "));
    const evening = await run("large", "2026-12-22T20:00:00Z", { ...DATA, events: DATA.events.filter((e) => e.day === "tomorrow") });
    assert.ok(evening.tree.texts.includes("osnove statistike") && evening.tree.texts.includes("milk"), evening.tree.texts.join(" | "));
    const weekend = await run("medium", "2026-12-26T11:00:00Z");
    assert.ok(weekend.tree.texts.includes("milk") && weekend.tree.texts.includes("dinner · chili con carne"), weekend.tree.texts.join(" | "));
    assert.equal((weekend.widget!.refreshAfterDate as Date).getTime(), at("2026-12-26T11:15:00Z"));
    for (const iso of ["2026-12-22T07:30:00Z", "2026-12-22T13:00:00Z", "2026-12-22T20:00:00Z", "2026-12-26T11:00:00Z", "2026-12-27T03:00:00Z"])
      for (const family of ["small", "medium", "large", "extraLargePortrait"]) {
        const r = await run(family, iso);
        assert.ok(heightOf(r.tree.root) + 28 <= familyHeight(family, r.screen), `auto ${family} ${iso}`);
      }
  }
  // Words mixed with commas share the widget: each one shows something, the first can't take it all, and
  // "today" stands for the day's events and tasks. Today shows the next exam even weeks ahead.
  {
    const far = { ...DATA, exam: { title: "Izpit · OS", inDays: 25 }, exams: DATA.exams!.map((e, i) => ({ ...e, inDays: 25 + i * 3 })) } as WidgetData;
    const today0 = {
      ...DATA,
      exam: { title: "Izpit · TO", inDays: 0 },
      exams: [{ title: "Izpit · TO", inDays: 0, date: "Tue 22 Dec", time: "10:00", place: "P1" }, ...DATA.exams!.slice(1)],
    } as WidgetData;
    const listed = {
      ...today0,
      events: [
        { day: "today", start: "10:00", end: null, title: "Izpit · TO", short: "TO", kind: "exam", place: "P1", now: false, at: null, until: null },
        ...DATA.events.slice(1),
      ],
    } as WidgetData;
    const MIXES: [string, string, string[][]][] = [
      ["large", "weather, tasks, notes", [["duplje"], ["hand in report"], ["internship form"]]],
      ["large", "money, study, kitchen", [["189 €"], ["projekt · stp"], ["milk", "chili con carne"]]],
      ["large", "today, study", [["delo"], ["hand in report"], ["projekt · stp"]]],
      ["extraLargePortrait", "weather, tasks, notes", [["duplje"], ["hand in report"], ["internship form"]]],
      ["medium", "weather, tasks, notes", [["duplje"], ["hand in report"], ["internship form"]]],
      ["medium", "today, tasks", [["delo"], ["hand in report"]]],
      ["medium", "weather, study", [["duplje"], ["projekt · stp"]]],
    ];
    const SMALL_MIXES: [string, string[]][] = [
      ["today, study", ["delo", "projekt · stp"]],
      ["weather, tasks", ["duplje", "hand in report"]],
      ["money, study", ["189 €", "projekt · stp"]],
    ];
    for (const l of LOOKS) {
      const sc = widgetScript({ site: "https://x.test", key: newWidgetKey(), look: l.id, mode: "auto", made: "23 Dec 2026" });
      for (const screen of Object.keys(SCREENS) as (keyof typeof SCREENS)[]) {
        for (const [family, param, want] of MIXES) {
          const { tree, screen: s } = await runScript(sc, { family, param, screen, respond: answer(DATA) });
          const all = tree.texts.join(" | ").toLowerCase();
          for (const any of want) assert.ok(any.some((w) => all.includes(w)), `${l.id} ${screen} ${family} "${param}": no ${any[0]} in ${all}`);
          assert.ok(heightOf(tree.root) + 28 <= familyHeight(family, s), `${l.id} ${screen} ${family} "${param}" fits`);
        }
        // A small square holds two parts, except on the smallest iPhone in the roomiest looks.
        for (const [param, want] of SMALL_MIXES) {
          if (screen === "iPhone SE") continue;
          const { tree, screen: s } = await runScript(sc, { family: "small", param, screen, respond: answer(DATA) });
          const all = tree.texts.join(" | ").toLowerCase();
          for (const w of want) assert.ok(all.includes(w), `${l.id} ${screen} small "${param}": no ${w} in ${all}`);
          assert.ok(heightOf(tree.root) + 28 <= familyHeight("small", s), `${l.id} ${screen} small "${param}" fits`);
        }
        for (const family of ["medium", "large", "extraLargePortrait"]) {
          const { tree } = await runScript(sc, { family, param: "", screen, respond: answer(far) });
          const all = tree.texts.join(" | ").toLowerCase();
          assert.ok(all.includes("in 25 days"), `${l.id} ${screen} ${family} today: no exam in ${all}`);
        }
        // An exam today is on every size of Today, the small one included.
        for (const family of ["small", "medium", "large", "extraLargePortrait"]) {
          const { tree } = await runScript(sc, { family, param: "", screen, respond: answer(today0) });
          const all = tree.texts.join(" | ");
          assert.ok(all.includes("Izpit · TO"), `${l.id} ${screen} ${family} today: no exam today in ${all}`);
          if (family === "small") assert.ok(all.includes("Today: Izpit · TO"), all);
        }
        // Once the site lists it among the events, Today says it once.
        for (const family of ["small", "medium", "large", "extraLargePortrait"]) {
          const { tree } = await runScript(sc, { family, param: "", screen, respond: answer(listed) });
          const n = tree.texts.filter((t) => t.includes("Izpit · TO")).length;
          assert.equal(n, 1, `${l.id} ${screen} ${family}: exam ${n} times in ${tree.texts.join(" | ")}`);
        }
      }
    }
  }
  // A newer script on the site: the widget says so at the bottom (and still fits).
  {
    const r = await runScript(script, { family: "large", respond: answer({ ...DATA, script: WIDGET_SCRIPT_VERSION + 1 }) });
    assert.ok(r.tree.texts.includes("New widget script in Settings"), r.tree.texts.join(" | "));
    assert.ok(heightOf(r.tree.root) + 28 <= familyHeight("large", r.screen));
    const same = await runScript(script, { family: "large", respond: answer({ ...DATA, script: WIDGET_SCRIPT_VERSION }) });
    assert.ok(!same.tree.texts.includes("New widget script in Settings"));
    const small = await runScript(script, { family: "small", respond: answer({ ...DATA, script: WIDGET_SCRIPT_VERSION + 1 }) });
    assert.ok(heightOf(small.tree.root) + 28 <= familyHeight("small", small.screen));
  }
  // The key was turned off: say so, and how to fix it.
  {
    const { tree } = await runScript(script, { family: "medium", respond: () => ({ status: 401, body: { error: "This widget key doesn't work any more." } }) });
    assert.deepEqual(tree.texts, ["This widget key doesn't work any more."]);
  }
  // Offline: the last good answer, marked as such; with none, a short note.
  {
    const { cache } = await runScript(script, { family: "medium", respond: answer(DATA) });
    const { tree } = await runScript(script, { family: "medium", respond: () => new Error("offline"), cache });
    assert.ok(tree.texts.some((t) => t.startsWith("Offline · from ")) && tree.texts.includes("Delo"), tree.texts.join(" | "));
    const none = await runScript(script, { family: "small", respond: () => new Error("offline") });
    assert.deepEqual(none.tree.texts, ["Can't reach Personal OS right now."]);
    const bad = await runScript(script, { family: "small", respond: () => ({ status: 500, body: { error: "x" } }) });
    assert.deepEqual(bad.tree.texts, ["Can't reach Personal OS right now."]);
  }
  // The stand-in is strict: a misspelled member fails, as it would do nothing (or worse) on the phone.
  const ok = answer(DATA);
  await assert.rejects(runScript(script.replace("x.minimumScaleFactor = 0.8;", "x.minimumScale = 0.8;"), { family: "medium", respond: ok }), /minimumScale/);
  await assert.rejects(runScript(script.replace("s.applyFont(Font.systemFont(size));", "s.applyFont(Font.sysFont(size));"), { family: "medium", respond: ok }), /sysFont/);
  await assert.rejects(runScript(script.replace('t.overdue ? "exclamationmark.circle.fill"', 't.overdue ? "exclamation.mark"'), { family: "small", respond: answer({ ...DATA, exam: null, exams: [] } as WidgetData) }), /exclamation\.mark/);
  // Run in the app: pick what to preview and its size.
  {
    const r = await runScript(script, { family: null, inWidget: false, sheet: [4, 2], respond: ok });
    assert.equal(r.presented, "Large");
    assert.ok(r.tree.texts.some((t) => t.toLowerCase() === "duplje"), r.tree.texts.join(" | "));
    const none = await runScript(script, { family: null, inWidget: false, sheet: [-1], respond: ok });
    assert.equal(none.presented, "");
  }
}

widgetTests().then(
  () => console.log("Widgeti: OK"),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
