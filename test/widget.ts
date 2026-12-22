// Home-screen widgets: the data the API gives, and the Scriptable script run in a strict stand-in for
// Scriptable's runtime (only the API members the docs list, so a typo or a missing method fails here).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { zonedToUtc, type CalEvent } from "../src/lib/calendars";
import { LOOKS } from "../src/lib/looks";
import { WIDGET_KEY_RE, keyFromRequest, newWidgetKey, pickEvents, pickTasks, sfSymbol, widgetKeyHash, type WidgetData } from "../src/lib/widget";
import { WIDGET_THEMES, widgetScript } from "../src/lib/widgetScript";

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
type Tree = { kind: string; texts: string[]; dates: number; images: string[] };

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
const SYMBOLS = new Set([
  "cloud.bolt.rain.fill", "cloud.hail.fill", "cloud.sleet.fill", "cloud.snow.fill", "cloud.heavyrain.fill", "cloud.moon.rain.fill",
  "cloud.sun.rain.fill", "cloud.drizzle.fill", "cloud.fog.fill", "moon.stars.fill", "sun.max.fill", "cloud.moon.fill", "cloud.sun.fill",
  "cloud.fill", "checklist", "circle", "exclamationmark.circle", "calendar",
]);

async function runScript(script: string, o: { family: string | null; param?: string; respond: () => { status: number; body: unknown } | Error; cache?: Map<string, string>; inWidget?: boolean }) {
  const tree: Tree = { kind: "", texts: [], dates: 0, images: [] };
  let set: unknown = null;
  let presented = false;
  let completed = false;
  const cache = o.cache ?? new Map<string, string>();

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
  function container(kind: string) {
    const props = ["backgroundColor", "backgroundImage", "backgroundGradient", "spacing", "url", "size", "cornerRadius", "borderWidth", "borderColor",
      "refreshAfterDate", "addAccessoryWidgetBackground", "useDefaultPadding"];
    const self: Record<string, unknown> = {
      addText(t: string) {
        assert.equal(typeof t, "string");
        tree.texts.push(t);
        return item("WidgetText", textProps, { text: t });
      },
      addDate(d: Date) {
        assert.ok(d instanceof Date && !Number.isNaN(d.getTime()), "addDate takes a date");
        tree.dates++;
        return item("WidgetDate", [...textProps, "applyTimeStyle", "applyDateStyle", "applyRelativeStyle", "applyOffsetStyle", "applyTimerStyle"], {
          applyRelativeStyle() {}, applyTimerStyle() {}, applyOffsetStyle() {}, applyTimeStyle() {}, applyDateStyle() {},
        });
      },
      addImage(img: { symbol: string }) {
        assert.ok(img && typeof img.symbol === "string", "addImage takes an image");
        tree.images.push(img.symbol);
        return item("WidgetImage", ["image", "resizable", "imageSize", "imageOpacity", "cornerRadius", "borderWidth", "borderColor", "containerRelativeShape", "tintColor", "url", "leftAlignImage", "centerAlignImage", "rightAlignImage", "applyFittingContentMode", "applyFillingContentMode"]);
      },
      addSpacer(n?: number | null) {
        assert.ok(n === undefined || n === null || n >= 0);
        return item("WidgetSpacer", ["length"]);
      },
      addStack() {
        return container("WidgetStack");
      },
      setPadding(...p: number[]) {
        assert.equal(p.length, 4);
      },
    };
    if (kind === "WidgetStack")
      Object.assign(self, { layoutHorizontally() {}, layoutVertically() {}, topAlignContent() {}, centerAlignContent() {}, bottomAlignContent() {}, useDefaultPadding() {} });
    else
      Object.assign(self, {
        async presentSmall() { presented = true; }, async presentMedium() { presented = true; }, async presentLarge() { presented = true; },
        async presentExtraLarge() { presented = true; }, async presentAccessoryInline() { presented = true; },
        async presentAccessoryCircular() { presented = true; }, async presentAccessoryRectangular() { presented = true; },
      });
    return strict(self, kind, props);
  }
  class ListWidget {
    constructor() {
      return container("ListWidget");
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
      assert.match(url, /^https:\/\/[^/]+\/api\/widget$/);
      return strict(this, "Request", ["url", "method", "headers", "body", "timeoutInterval", "onRedirect", "allowInsecureRequest", "response", "load", "loadString", "loadJSON", "loadImage"]);
    }
    async loadJSON() {
      assert.match(this.headers.Authorization ?? "", /^Bearer oosw_/);
      const r = o.respond();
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
  const run = new AsyncFunction("Color", "Font", "Size", "ListWidget", "SFSymbol", "Request", "FileManager", "config", "args", "Script", script);
  await run(Color, Font, Size, ListWidget, SFSymbol, Request, FileManager, config, args, Script);
  assert.ok(completed, "Script.complete()");
  if (inWidget) assert.ok(set, "Script.setWidget()");
  else assert.ok(presented, "preview in the app");
  return { tree, widget: set as Record<string, unknown> | null, cache };
}

const DATA: WidgetData = {
  v: 1,
  at: new Date().toISOString(),
  date: "Tue 22 Dec",
  name: "Test",
  events: [
    { day: "today", start: "12:30", end: "20:00", title: "Delo", short: "Delo", kind: "work", place: "Trgovina", now: true, at: new Date(Date.now() - 30 * 60e3).toISOString(), until: new Date(Date.now() + 5 * 3600e3).toISOString() },
    { day: "today", start: "21:00", end: null, title: "Call home", short: "Call home", kind: "personal", place: null, now: false, at: new Date(Date.now() + 2 * 3600e3).toISOString(), until: null },
    { day: "tomorrow", start: "12:00", end: "14:00", title: "Management informacijskih sistemov", short: "MIS", kind: "lecture", place: "P2", now: false, at: new Date(Date.now() + 23 * 3600e3).toISOString(), until: null },
  ],
  tasks: { due: 3, overdue: 1, open: 4, list: [{ title: "Hand in report", due: "overdue" }, { title: "Buy milk", due: "today" }, { title: "Call the bank", due: "today" }, { title: "Read chapter 3", due: null }] },
  weather: { place: "Duplje", temp: 9.6, feels: 7, text: "Mostly cloudy", symbol: "cloud.sun.fill", low: 2, high: 11, rainPct: 20 },
  budget: { left: 189, limit: 307, perDay: 17.18 },
  exam: { title: "Projekt · OV", inDays: 1 },
};
const EMPTY: WidgetData = { ...DATA, events: [], tasks: { due: 0, overdue: 0, open: 0, list: [] }, weather: null, budget: null, exam: null };

const FAMILIES = ["small", "medium", "large", "extraLarge", "accessoryInline", "accessoryCircular", "accessoryRectangular", null];
const PARAMS = ["", "schedule", "tasks", "weather", "budget", " Tasks "];

async function widgetTests() {
  for (const l of LOOKS) {
    for (const mode of ["auto", "light", "dark"] as const) {
      const key = newWidgetKey();
      const script = widgetScript({ site: "https://osebni-os.example.app/", key, look: l.id, mode, made: "22 Dec 2026" });
      assert.ok(!/__[A-Z]+__/.test(script), "every placeholder filled");
      assert.ok(script.includes(`const KEY = "${key}";`));
      assert.ok(script.includes('const SITE = "https://osebni-os.example.app";'));
      for (const family of FAMILIES)
        for (const param of PARAMS)
          for (const data of [DATA, EMPTY]) {
            const { tree, widget } = await runScript(script, { family, param, respond: () => ({ status: 200, body: data }) });
            const all = tree.texts.join(" | ");
            assert.ok(tree.texts.length > 0, `${l.id} ${family} ${param}: shows something`);
            if (family === "medium" && !param.trim() && data === DATA) {
              assert.ok(all.includes("Delo") && all.includes("Hand in report"), all);
              assert.ok(!all.includes("undefined") && !all.includes("NaN") && !all.includes("null"), all);
            }
            if (family === "small" && !param.trim() && data === DATA) assert.ok(/now/i.test(all) && all.includes("12:30"), all);
            if (family === "large" && !param.trim() && data === DATA) assert.ok(all.includes("189 €") && all.includes("Projekt · OV tomorrow"), all);
            if (family === "accessoryInline" && data === DATA) assert.equal(all, "12:30 Delo · 10°");
            assert.ok(!all.includes("undefined") && !all.includes("NaN"), `${l.id} ${family} ${param}: ${all}`);
            const r = widget!.refreshAfterDate as Date;
            assert.ok(r instanceof Date && r.getTime() > Date.now() && r.getTime() <= Date.now() + 15 * 60e3 + 5e3);
          }
    }
  }
  const script = widgetScript({ site: "https://x.test", key: newWidgetKey(), look: "collage", mode: "auto", made: "22 Dec 2026" });
  // The key was turned off: say so, and how to fix it.
  {
    const { tree } = await runScript(script, { family: "medium", respond: () => ({ status: 401, body: { error: "This widget key doesn't work any more." } }) });
    assert.deepEqual(tree.texts, ["This widget key doesn't work any more."]);
  }
  // Offline: the last good answer, marked as such; with none, a short note.
  {
    const { cache } = await runScript(script, { family: "medium", respond: () => ({ status: 200, body: DATA }) });
    const { tree } = await runScript(script, { family: "medium", respond: () => new Error("offline"), cache });
    assert.ok(tree.texts.some((t) => t.startsWith("Offline · from ")) && tree.texts.includes("Delo"), tree.texts.join(" | "));
    const none = await runScript(script, { family: "small", respond: () => new Error("offline") });
    assert.deepEqual(none.tree.texts, ["Can't reach Personal OS right now."]);
    const bad = await runScript(script, { family: "small", respond: () => ({ status: 500, body: { error: "x" } }) });
    assert.deepEqual(bad.tree.texts, ["Can't reach Personal OS right now."]);
  }
  // The stand-in is strict: a misspelled member fails, as it would do nothing (or worse) on the phone.
  const ok = () => ({ status: 200, body: DATA });
  await assert.rejects(runScript(script.replace("x.minimumScaleFactor = 0.8;", "x.minimumScale = 0.8;"), { family: "medium", respond: ok }), /minimumScale/);
  await assert.rejects(runScript(script.replace("s.applyFont(Font.systemFont(size));", "s.applyFont(Font.sysFont(size));"), { family: "medium", respond: ok }), /sysFont/);
  await assert.rejects(runScript(script.replace('"checklist"', '"check.list"'), { family: "small", respond: ok }), /check\.list/);
  // Run in the app: a preview instead of a widget.
  await runScript(script, { family: null, inWidget: false, respond: () => ({ status: 200, body: DATA }) });
}

widgetTests().then(
  () => console.log("Widgeti: OK"),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
