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
  parseParts,
  pickEvents,
  pickForecast,
  pickKitchen,
  pickTasks,
  sfSymbol,
  recentMoves,
  topCategories,
  widgetKeyHash,
  widgetNote,
  type WidgetData,
} from "../src/lib/widget";
import { WIDGET_CHOICES, WIDGET_THEMES, widgetScript } from "../src/lib/widgetScript";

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
  "eurosign.circle", "graduationcap",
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
};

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
  class Request {
    headers: Record<string, string> = {};
    timeoutInterval = 60;
    method = "GET";
    response: { statusCode: number } | null = null;
    constructor(public url: string) {
      assert.match(url, /^https:\/\/[^/]+\/api\/widget(\?parts=[a-z]+(,[a-z]+)*)?$/);
      urls.push(url);
      return strict(this, "Request", ["url", "method", "headers", "body", "timeoutInterval", "onRedirect", "allowInsecureRequest", "response", "load", "loadString", "loadJSON", "loadImage"]);
    }
    async loadJSON() {
      assert.match(this.headers.Authorization ?? "", /^Bearer oosw_/);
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
  const run = new AsyncFunction("Color", "Font", "Size", "ListWidget", "SFSymbol", "Request", "FileManager", "Device", "Alert", "config", "args", "Script", script);
  await run(Color, Font, Size, ListWidget, SFSymbol, Request, FileManager, Device, Alert, config, args, Script);
  assert.ok(completed, "Script.complete()");
  if (inWidget) assert.ok(set, "Script.setWidget()");
  return { tree, widget: (set ?? root.o) as Record<string, unknown> | null, cache, urls, presented, screen: scr };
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
};
// What the site sends: only the parts asked for, as it really does.
function answer(data: WidgetData) {
  return (url: string) => {
    const parts = parseParts(new URL(url).searchParams.get("parts"));
    const body: Record<string, unknown> = { ...data };
    for (const k of ["forecast", "wear", "money", "portfolio", "exams", "notes", "kitchen", "news", "fuel"] as const) if (!parts.has(k)) delete body[k];
    return { status: 200, body };
  };
}

// iOS 27's extra large widget (4 × 6 icons) is a size Scriptable's docs don't name yet.
const FAMILIES = ["small", "medium", "large", "extraLargePortrait", "accessoryInline", "accessoryCircular", "accessoryRectangular", null];
const PARAMS = ["", "schedule", "tasks", "weather", "money", "study", "kitchen", "notes", "news", "fuel", "wear", " Tasks ", "vreme", "weather, tasks, notes", "today+money", "bogus"];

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
              if ((family === "large" || family === "extraLargePortrait") && data === DATA && !/notes|fuel|wear|bogus|today\+/.test(param)) {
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
          }
      // Each widget asks only for what it shows.
      const asks = async (family: string, param: string) => (await runScript(script, { family, param, respond: answer(DATA) })).urls[0];
      if (mode === "auto") {
        assert.equal(await asks("small", ""), "https://osebni-os.example.app/api/widget");
        assert.equal(await asks("accessoryRectangular", "weather"), "https://osebni-os.example.app/api/widget");
        assert.equal(await asks("medium", "weather"), "https://osebni-os.example.app/api/widget?parts=forecast,wear");
        assert.equal(await asks("small", "notes"), "https://osebni-os.example.app/api/widget?parts=notes");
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
  await assert.rejects(runScript(script.replace('"checklist"', '"check.list"'), { family: "small", respond: ok }), /check\.list/);
  // Run in the app: pick what to preview and its size.
  {
    const r = await runScript(script, { family: null, inWidget: false, sheet: [3, 2], respond: ok });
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
