import type { LookId, Mode } from "./looks";

/**
 * Colours (the looks' own --card, --ink, --mut, --alert and --line, light and dark) and iOS fonts for the
 * widgets, so a widget looks like the site. iOS can't load web fonts in a widget, so each look gets the
 * closest built-in faces: "system…", "rounded…" and "mono…" are Apple's, the rest are fonts that ship with iOS.
 * A test checks the colours against looks.css and globals.css.
 */
export const WIDGET_THEMES: Record<
  LookId,
  {
    card: [string, string];
    ink: [string, string];
    mut: [string, string];
    alert: [string, string];
    line: [string, string];
    fonts: { head: string; sub: string; body: string };
    /** Small labels in capitals (DATE, NEXT…). */
    caps: boolean;
  }
> = {
  classic: {
    card: ["#ffffff", "#18181c"], ink: ["#111114", "#f1f1ec"], mut: ["#5a5d66", "#9a9aa3"], alert: ["#f2600c", "#ff7a2e"], line: ["#d4d7de", "#2b2b31"],
    fonts: { head: "system-heavy", sub: "system-semibold", body: "system" }, caps: false,
  },
  chrome: {
    card: ["#ffffff", "#1a1d25"], ink: ["#0d1020", "#eef0ff"], mut: ["#555c70", "#9ea6bc"], alert: ["#b9530b", "#ffa04d"], line: ["#cdd3de", "#2b303c"],
    fonts: { head: "rounded-heavy", sub: "rounded-bold", body: "system" }, caps: true,
  },
  zine: {
    card: ["#fffdf7", "#201e18"], ink: ["#151515", "#f3eee2"], mut: ["#585244", "#aaa28e"], alert: ["#d62828", "#ff5a4f"], line: ["#d2c9b4", "#3b372d"],
    fonts: { head: "AvenirNextCondensed-Heavy", sub: "AvenirNextCondensed-DemiBold", body: "system" }, caps: true,
  },
  street: {
    card: ["#ffffff", "#131313"], ink: ["#0a0a0a", "#f2f2ef"], mut: ["#575757", "#a3a3a0"], alert: ["#d0101b", "#ff4136"], line: ["#d9d9d5", "#2c2c2c"],
    fonts: { head: "AvenirNextCondensed-Bold", sub: "mono-bold", body: "system" }, caps: true,
  },
  grunge: {
    card: ["#e9e7e0", "#161614"], ink: ["#121211", "#e8e6de"], mut: ["#4a4842", "#a19e94"], alert: ["#a8380f", "#ff6a3d"], line: ["#b3afa3", "#33322e"],
    fonts: { head: "Courier-Bold", sub: "Courier-Bold", body: "Courier" }, caps: true,
  },
  collage: {
    card: ["#f6f3ec", "#24221f"], ink: ["#141414", "#ece6d8"], mut: ["#5a554c", "#a59e90"], alert: ["#c3201a", "#ff6150"], line: ["#cdc6b6", "#3b3833"],
    fonts: { head: "Georgia-Bold", sub: "AvenirNextCondensed-DemiBold", body: "Georgia" }, caps: true,
  },
};

/** What a widget can show: the word for its Parameter in Scriptable, and what it shows. The script knows the same words. */
export const WIDGET_CHOICES: { id: string; what: string }[] = [
  { id: "today", what: "The next events, tasks due, the budget and the next exam; bigger sizes add the forecast, what to wear, pinned notes, the shopping list and news. The default." },
  { id: "schedule", what: "Today's and tomorrow's events; bigger sizes add exams and tasks." },
  { id: "tasks", what: "Tasks that are late or due today first, then the rest." },
  { id: "weather", what: "Weather where you are, the next hours and days, and what to wear." },
  { id: "money", what: "What's left of the budget, the biggest spending, the portfolio and the latest payments." },
  { id: "study", what: "A countdown to the next exam, the ones after it and your classes." },
  { id: "kitchen", what: "Today's planned meals and the shopping list." },
  { id: "notes", what: "Pinned notes first, then the latest ones." },
  { id: "news", what: "The day's biggest stories, picked as in your News settings." },
  { id: "fuel", what: "Today's petrol and diesel prices and the cheapest station near home." },
  { id: "wear", what: "What to wear today, from your wardrobe and the weather." },
];

/**
 * The Scriptable script for the widgets, with the site's address, the widget key and the look filled in.
 * Plain JavaScript for Scriptable's runtime (no imports); it keeps the last good answer to show when offline.
 */
export function widgetScript(o: { site: string; key: string; look: LookId; mode: Mode; made: string }) {
  const theme = { ...WIDGET_THEMES[o.look], mode: o.mode };
  return SCRIPT.replace("__MADE__", o.made)
    .replace("__SITE__", JSON.stringify(o.site.replace(/\/+$/, "")))
    .replace("__KEY__", JSON.stringify(o.key))
    .replace("__THEME__", JSON.stringify(theme));
}

// The script itself. No backticks, backslashes or template placeholders inside, so it can live in this string as it is.
const SCRIPT = `// Personal OS widget for Scriptable (scriptable.app). Made in Settings → Widgets on __MADE__.
// Keep it private: it holds your widget key. To stop it, turn the key off in Settings → Widgets.
//
// Sizes: small, medium, large and extra large on the Home Screen; inline, circular and rectangular on the
// Lock Screen. To choose what a widget shows, long-press it → Edit Widget → Parameter, and type one of
//   today · schedule · tasks · weather · money · study · kitchen · notes · news · fuel · wear
// (empty is today), or several with commas for your own mix, such as: weather, tasks, notes
// Run this script in Scriptable to preview them.

const SITE = __SITE__;
const KEY = __KEY__;
const THEME = __THEME__;

// ---- look ----------------------------------------------------------------------------------------
function col(pair, alpha) {
  const a = alpha === undefined ? 1 : alpha;
  if (THEME.mode === "light") return new Color(pair[0], a);
  if (THEME.mode === "dark") return new Color(pair[1], a);
  return Color.dynamic(new Color(pair[0], a), new Color(pair[1], a));
}
const C = {
  card: col(THEME.card),
  ink: col(THEME.ink),
  mut: col(THEME.mut),
  alert: col(THEME.alert),
  line: col(THEME.line),
  faint: col(THEME.ink, 0.22),
  soft: col(THEME.ink, 0.12),
};
function font(role, size) {
  const f = THEME.fonts[role];
  if (f === "system") return Font.systemFont(size);
  if (f === "system-semibold") return Font.semiboldSystemFont(size);
  if (f === "system-heavy") return Font.heavySystemFont(size);
  if (f === "rounded-bold") return Font.boldRoundedSystemFont(size);
  if (f === "rounded-heavy") return Font.heavyRoundedSystemFont(size);
  if (f === "mono-bold") return Font.boldMonospacedSystemFont(size);
  return new Font(f, size);
}
const caps = (t) => (THEME.caps ? String(t).toUpperCase() : String(t));

// How tall a line of each font is and how wide its letters are, roughly, so the widget can work out
// what fits before it draws it (iOS cuts off whatever doesn't fit, at the top and the bottom).
function lineK(role) {
  const f = THEME.fonts[role];
  if (f.indexOf("Avenir") === 0) return 1.37;
  if (f.indexOf("Georgia") === 0 || f.indexOf("Courier") === 0) return 1.17;
  return 1.22;
}
function charK(role) {
  const f = THEME.fonts[role];
  if (f.indexOf("Condensed") >= 0) return 0.48;
  if (f.indexOf("Courier") === 0 || f.indexOf("mono") === 0) return 0.62;
  return 0.56;
}
const lh = (role, size) => Math.ceil(size * lineK(role));
const NL = String.fromCharCode(10);
function linesFor(t, role, size, width, max) {
  const per = Math.max(4, Math.floor(width / (size * charK(role))));
  let n = 0;
  for (const part of String(t).split(NL)) n += Math.max(1, Math.ceil(part.length / per));
  return Math.max(1, Math.min(max || 1, n));
}

// ---- data ----------------------------------------------------------------------------------------
// What each kind of content needs from the site beyond the basics (events, tasks, weather, budget).
const PARTS = {
  weather: ["forecast", "wear"],
  forecast: ["forecast"],
  money: ["money", "portfolio"],
  study: ["exams"],
  kitchen: ["kitchen"],
  notes: ["notes"],
  news: ["news"],
  fuel: ["fuel"],
  wear: ["wear"],
};

async function load(parts) {
  const fm = FileManager.local();
  const file = fm.joinPath(fm.cacheDirectory(), "personal-os-widget" + (parts.length ? "-" + parts.join("-") : "") + ".json");
  try {
    const r = new Request(SITE + "/api/widget" + (parts.length ? "?parts=" + parts.join(",") : ""));
    r.headers = { Authorization: "Bearer " + KEY };
    r.timeoutInterval = 15;
    const j = await r.loadJSON();
    const code = r.response ? r.response.statusCode : 0;
    if (code === 401) return { error: (j && j.error) || "This widget key was turned off." };
    if (code !== 200 || !j || j.v !== 1) throw new Error("HTTP " + code);
    fm.writeString(file, JSON.stringify(j));
    return j;
  } catch (e) {
    if (fm.fileExists(file)) {
      const j = JSON.parse(fm.readString(file));
      j.stale = true;
      return j;
    }
    return { error: "Can't reach Personal OS right now." };
  }
}

const hhmm = (iso) => {
  const d = new Date(iso);
  return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
};
const eur = (n) => Math.round(n).toLocaleString("de-DE") + " €";
const deg = (n) => (n === null || n === undefined ? "–" : Math.round(n) + "°");
const litre = (n) => n.toFixed(3).replace(".", ",") + " €";
function pct(x) {
  const v = Math.round(x * 1000) / 10;
  return (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toLocaleString("de-DE") + " %";
}
const upper1 = (t) => (t ? t.charAt(0).toUpperCase() + t.slice(1) : t);
const inDays = (n) => (n <= 0 ? "Today" : n === 1 ? "Tomorrow" : "In " + n + " days");
function nextEvent(d) {
  const list = d.events || [];
  return list.find((e) => e.now) || list.find((e) => e.start) || list[0] || null;
}
function whenText(e) {
  if (!e.start) return e.day === "today" ? "All day" : "Tomorrow, all day";
  const t = e.start + (e.end ? "–" + e.end : "");
  return e.day === "today" ? t : "Tomorrow " + t;
}
function examsOf(d) {
  if (d.exams) return d.exams;
  return d.exam ? [{ title: d.exam.title, inDays: d.exam.inDays, date: null, time: null, place: null }] : [];
}
function lowHigh(x, feels) {
  const p = [];
  if (feels && x.feels !== null && x.feels !== undefined && Math.round(x.feels) !== Math.round(x.temp)) p.push("Feels " + deg(x.feels));
  p.push(deg(x.low) + " / " + deg(x.high));
  if (x.rainPct) p.push("Rain " + x.rainPct + " %");
  return p.join(" · ");
}

// ---- pieces --------------------------------------------------------------------------------------
function text(stack, t, role, size, color, lines) {
  const x = stack.addText(String(t));
  x.font = font(role, size);
  x.textColor = color || C.ink;
  x.lineLimit = lines || 1;
  x.minimumScaleFactor = 0.8;
  return x;
}
function symbol(stack, name, size, color) {
  const s = SFSymbol.named(name) || SFSymbol.named("circle");
  if (!s) return null;
  s.applyFont(Font.systemFont(size));
  if (!s.image) return null;
  const img = stack.addImage(s.image);
  img.imageSize = new Size(size, size);
  img.tintColor = color || C.ink;
  return img;
}
function row(stack, spacing) {
  const r = stack.addStack();
  r.layoutHorizontally();
  r.centerAlignContent();
  r.spacing = spacing === undefined ? 6 : spacing;
  return r;
}
function column(stack, spacing) {
  const c = stack.addStack();
  c.layoutVertically();
  c.spacing = spacing === undefined ? 4 : spacing;
  return c;
}
function label(stack, t, color) {
  return text(stack, caps(t), "sub", 10, color || C.mut);
}

// A column that knows how wide it is and how tall it may get, and adds only what still fits.
function vbox(parent, w, max, sp) {
  const st = parent.addStack();
  st.layoutVertically();
  st.spacing = sp;
  return { st: st, w: w, max: max, h: 0, n: 0, sp: sp };
}
const room = (b) => b.max - b.h - (b.n ? b.sp : 0);
const fits = (b, h) => h <= room(b) + 0.5;
function took(b, h) {
  b.h += h + (b.n ? b.sp : 0);
  b.n += 1;
}
function put(b, t, role, size, color, lines) {
  const k = lh(role, size);
  let n = linesFor(t, role, size, b.w, lines || 1);
  while (n > 1 && !fits(b, n * k)) n -= 1;
  if (!fits(b, n * k)) return false;
  text(b.st, t, role, size, color, n);
  took(b, n * k);
  return true;
}
function hrow(b, h, sp) {
  if (!fits(b, h)) return null;
  const r = row(b.st, sp);
  took(b, h);
  return r;
}
function space(b, h) {
  if (h > 0 && fits(b, h)) {
    b.st.addSpacer(h);
    took(b, h);
  }
}
const LBL = () => lh("sub", 10);
function heading(b, t, note, noteColor) {
  const r = hrow(b, LBL(), 4);
  if (!r) return false;
  label(r, t);
  if (note) {
    r.addSpacer();
    label(r, note, noteColor);
  }
  return true;
}
// Room for a heading and the first thing under it, so a heading never stands alone.
const starts = (b, firstH) => fits(b, LBL() + b.sp + firstH);
function split(b, ratio, sp, gapW) {
  const r = b.st.addStack();
  r.layoutHorizontally();
  r.topAlignContent();
  r.spacing = gapW;
  const max = room(b);
  const lw = Math.floor((b.w - gapW) * ratio);
  const L = vbox(r, lw, max, sp);
  const R = vbox(r, b.w - gapW - lw, max, sp);
  L.st.size = new Size(L.w, 0);
  R.st.size = new Size(R.w, 0);
  return { L: L, R: R, done: () => took(b, Math.max(L.h, R.h)) };
}
// The same drawing into nothing, to measure it first.
function ghost() {
  return {
    addStack: () => ghost(),
    addText: () => ({}),
    addDate: () => ({ applyRelativeStyle() {} }),
    addImage: () => ({}),
    addSpacer: () => ({}),
    layoutHorizontally() {},
    layoutVertically() {},
    topAlignContent() {},
    centerAlignContent() {},
    bottomAlignContent() {},
  };
}
function measure(draw, w, max) {
  const g = vbox(ghost(), w, max, 4);
  draw(g);
  return g.h;
}

// List entries ({ h, draw }) in one column, or half in each of two side by side; a heading stays with
// what follows it.
function flow(b, entries, two) {
  // Two columns only when one isn't enough, or when asked for with cols: "always".
  const one = entries.reduce((a, e) => a + e.h, 0) + b.sp * Math.max(0, entries.length - 1);
  const s = two && (two === "always" || !fits(b, one)) ? split(b, 0.5, b.sp, 12) : null;
  const boxes = s ? [s.L, s.R] : [b];
  let i = 0;
  let shown = 0;
  boxes.forEach((x, c) => {
    const stop = s && c === 0 ? Math.ceil(entries.length / 2) : entries.length;
    while (i < stop) {
      const e = entries[i];
      const next = entries[i + 1];
      if (e.head && i + 1 >= stop) break;
      if (!fits(x, e.head && next ? e.h + x.sp + next.h : e.h)) break;
      e.draw(x);
      if (!e.head) shown += 1;
      i += 1;
    }
  });
  if (s) s.done();
  return shown;
}
const colW = (b, two) => (two ? Math.floor((b.w - 12) / 2) : b.w);
function headEntry(t) {
  return { h: LBL(), head: true, draw: (b) => heading(b, t) };
}
// A row with a coloured bar, a title (one or more lines) and a line under it.
function item(w, title, sub, o) {
  const opt = o || {};
  const n = linesFor(title, "body", 13, w - 12, opt.lines || 1);
  const h = n * lh("body", 13) + (sub ? 1 + lh("body", 11) : 0);
  return {
    h: h,
    draw: (b) => {
      const r = hrow(b, h, 7);
      if (!r) return;
      const bar = r.addStack();
      bar.size = new Size(3, Math.max(8, h - 4));
      bar.cornerRadius = 1.5;
      bar.backgroundColor = opt.hot ? C.alert : C.faint;
      const c = column(r, 1);
      text(c, title, "body", 13, C.ink, n);
      if (sub) text(c, sub, "body", 11, opt.subColor || C.mut);
      r.addSpacer();
    },
  };
}
// The first entry with as many lines as fit under a heading, or null.
function firstFit(b, make, lines) {
  for (let n = lines; n >= 1; n -= 1) {
    const e = make(n);
    if (starts(b, e.h)) return e;
  }
  return null;
}
function lineEntry(t, sym, symColor) {
  const h = lh("body", 13);
  return {
    h: h,
    draw: (b) => {
      const r = hrow(b, h, 6);
      if (!r) return;
      if (sym) symbol(r, sym, 12, symColor || C.mut);
      text(r, t, "body", 13, C.ink);
      r.addSpacer();
    },
  };
}
function empty(b, title, words) {
  if (!starts(b, lh("body", 13))) return;
  heading(b, title);
  put(b, words, "body", 13, C.mut, 2);
}
function header(b, d) {
  const r = hrow(b, Math.max(LBL(), lh("head", 13), 13), 6);
  if (!r) return;
  label(r, d.date);
  r.addSpacer();
  if (d.weather) {
    symbol(r, d.weather.symbol, 13, C.ink);
    text(r, deg(d.weather.temp), "head", 13);
  }
}

// A row of little columns: hours or days, with a symbol and a temperature each.
const stripH = () => LBL() + 2 + 16 + 2 + lh("body", 12);
function strip(b, cells) {
  const n = Math.min(cells.length, Math.floor(b.w / 46));
  if (n < 2) return;
  const r = hrow(b, stripH(), 0);
  if (!r) return;
  const cw = Math.floor(b.w / n);
  for (const c of cells.slice(0, n)) {
    const s = r.addStack();
    s.layoutVertically();
    s.spacing = 2;
    s.size = new Size(cw, 0);
    label(s, c.top);
    symbol(s, c.symbol, 16, C.ink);
    const t = row(s, 3);
    text(t, c.main, "body", 12, C.ink);
    if (c.sub) text(t, c.sub, "body", 12, C.mut);
  }
}
const hourCells = (f, step) => f.hours.filter((h, i) => i % step === 0).map((h) => ({ top: h.hour, symbol: h.symbol, main: deg(h.temp) }));
const dayCells = (f) => f.days.map((x) => ({ top: x.day, symbol: x.symbol, main: deg(x.high), sub: deg(x.low) }));
// Days as rows: name, symbol, chance of rain, low, a bar from low to high on the week's scale, high.
function dayRows(b, days, max) {
  const list = days.slice(0, max);
  const wide = b.w > 250;
  let lo = 99;
  let hi = -99;
  for (const x of list) {
    if (x.low !== null) lo = Math.min(lo, x.low);
    if (x.high !== null) hi = Math.max(hi, x.high);
  }
  const span = Math.max(1, hi - lo);
  const barW = Math.max(40, Math.min(110, b.w - 200));
  for (const x of list) {
    const r = hrow(b, lh("body", 13), 8);
    if (!r) return;
    const a = r.addStack();
    a.size = new Size(34, 0);
    label(a, x.day);
    symbol(r, x.symbol, 14, C.ink);
    if (wide) {
      const p = r.addStack();
      p.size = new Size(34, 0);
      if (x.rainPct) text(p, x.rainPct + " %", "body", 11, C.mut);
    }
    r.addSpacer();
    text(r, deg(x.low), "body", 13, C.mut);
    if (wide && x.low !== null && x.high !== null) {
      const bar = r.addStack();
      bar.layoutHorizontally();
      bar.spacing = 0;
      bar.size = new Size(barW, 4);
      bar.cornerRadius = 2;
      bar.backgroundColor = C.soft;
      const left = Math.round(((x.low - lo) / span) * barW);
      if (left > 0) bar.addSpacer(left);
      const seg = bar.addStack();
      seg.size = new Size(Math.max(4, Math.min(barW - left, Math.round(((x.high - x.low) / span) * barW))), 4);
      seg.cornerRadius = 2;
      seg.backgroundColor = C.ink;
      bar.addSpacer();
    }
    text(r, deg(x.high), "body", 13, C.ink);
  }
}
function bar(b, ratio, hot) {
  const r = hrow(b, 4, 0);
  if (!r) return;
  r.size = new Size(b.w, 4);
  r.cornerRadius = 2;
  r.backgroundColor = C.soft;
  const fill = Math.round(Math.max(0, Math.min(1, ratio)) * b.w);
  if (fill > 0) {
    const s = r.addStack();
    s.size = new Size(fill, 4);
    s.cornerRadius = 2;
    s.backgroundColor = hot ? C.alert : C.ink;
  }
  r.addSpacer();
}
function pairRow(b, left, right, rightColor, size) {
  const r = hrow(b, lh("body", size || 12), 6);
  if (!r) return false;
  text(r, left, "body", size || 12, C.mut);
  r.addSpacer();
  text(r, right, "body", size || 12, rightColor || C.ink);
  return true;
}

// ---- what a widget can show ------------------------------------------------------------------------
// Each draws into a box as much as fits and nothing when it has nothing to say and o.quiet is set.
const BLOCKS = {};

BLOCKS.schedule = (b, d, o) => {
  const list = (d.events || []).slice(0, o.max || 99);
  if (!list.length) {
    if (!o.quiet) empty(b, "Today", "Nothing else planned");
    return;
  }
  const two = b.w > 250 && list.length > 2 && o.cols;
  const w = colW(b, two);
  const entries = [];
  list.forEach((e, i) => {
    if (i > 0 && e.day === "tomorrow" && list[i - 1].day !== "tomorrow") entries.push(headEntry("Tomorrow"));
    const sub = (e.start ? e.start + (e.end ? "–" + e.end : "") : "All day") + (e.place ? " · " + e.place : "");
    entries.push(item(w, e.title, e.now ? "Now · " + sub : sub, { hot: e.now || i === 0, subColor: e.now ? C.alert : C.mut }));
  });
  if (!starts(b, entries[0].h)) return;
  heading(b, list[0].day === "tomorrow" ? "Tomorrow" : "Today");
  flow(b, entries, two);
};

BLOCKS.tasks = (b, d, o) => {
  const t = d.tasks || { list: [], due: 0, overdue: 0, open: 0 };
  if (!t.list.length) {
    if (o.quiet) return;
    if (o.tile && starts(b, lh("body", 13))) heading(b, "Tasks");
    const r = hrow(b, lh("body", 13), 5);
    if (!r) return;
    symbol(r, "checkmark.circle", 12, C.mut);
    text(r, "No tasks due", "body", 13, C.mut);
    return;
  }
  const list = t.list.slice(0, o.max || 99);
  const two = b.w > 250 && list.length > 3 && o.cols;
  const entries = list.map((x) =>
    lineEntry(x.title, x.due === "overdue" ? "exclamationmark.circle" : "circle", x.due === "overdue" ? C.alert : C.mut),
  );
  if (!starts(b, entries[0].h)) return;
  heading(b, "Tasks", t.due ? t.due + " due" + (t.overdue ? " · " + t.overdue + " late" : "") : t.open + " open", t.overdue ? C.alert : C.mut);
  const n = flow(b, entries, two);
  const more = Math.max(t.open || 0, t.list.length) - n;
  if (more > 0) put(b, "+ " + more + " more", "body", 11, C.mut);
};

BLOCKS.weather = (b, d, o) => {
  const x = d.weather;
  const f = d.forecast;
  const wide = b.w > 250;
  if (!x) {
    if (!o.quiet) empty(b, "Weather", "No weather right now");
    return;
  }
  if (o.line) {
    const r = hrow(b, lh("body", 13), 6);
    if (!r) return;
    symbol(r, x.symbol, 13, C.ink);
    text(r, deg(x.temp) + " " + x.text + " · " + lowHigh(x, false), "body", 13, C.ink);
    return;
  }
  if (o.now !== false) {
    const big = wide ? 38 : o.tile ? 30 : 26;
    const bigH = Math.max(lh("head", big), big);
    if (!starts(b, bigH)) return;
    heading(b, x.place || "Weather");
    const r = hrow(b, bigH, 8);
    symbol(r, x.symbol, big - 4, C.ink);
    text(r, deg(x.temp), "head", big);
    if (wide) {
      r.addSpacer(4);
      const c = column(r, 2);
      text(c, x.text, "body", 13, C.ink);
      text(c, lowHigh(x, true), "body", 11, C.mut);
      r.addSpacer();
    } else {
      put(b, x.text, "body", 13, C.ink, 2);
      put(b, lowHigh(x, false), "body", 11, C.mut, 2);
    }
  }
  if (d.wear && o.wear !== false) put(b, "Wear: " + d.wear, "body", 12, C.ink, wide ? 2 : 3);
  if (f && f.hours && f.hours.length && o.hours !== false) strip(b, hourCells(f, wide ? 2 : 3));
  if (f && f.days && f.days.length && o.days !== false) {
    if (b.w > 160) dayRows(b, f.days, o.maxDays || 6);
    else strip(b, dayCells(f));
  }
};

BLOCKS.forecast = (b, d, o) => {
  const f = d.forecast;
  if (!f || (!f.days.length && !f.hours.length) || !starts(b, stripH())) return;
  const hours = o.hours && f.hours.length;
  heading(b, hours ? "Forecast" : "Next days");
  if (hours) strip(b, hourCells(f, b.w > 250 ? 2 : 3));
  if (f.days.length) strip(b, dayCells(f));
};

BLOCKS.money = (b, d, o) => {
  const bu = o.budget === false ? null : d.budget;
  const m = d.money;
  const p = o.portfolio === false ? null : d.portfolio;
  const cats = o.cats === false || !m ? [] : m.top || [];
  const wide = b.w > 250;
  if (!bu && !p && !cats.length) {
    if (!o.quiet) empty(b, "Money", d.budget ? "Nothing more to show" : "No budget set");
    return;
  }
  if (bu) {
    const big = wide ? 30 : 24;
    if (!starts(b, lh("head", big))) return;
    heading(b, "Left this month", m && wide ? m.daysLeft + " days to go" : null);
    const r = hrow(b, lh("head", big), 8);
    text(r, eur(bu.left), "head", big, bu.left < 0 ? C.alert : C.ink);
    const sub = "of " + eur(bu.limit) + (bu.perDay !== null ? " · " + eur(bu.perDay) + " a day" : "");
    if (wide) {
      r.addSpacer();
      text(r, sub, "body", 12, C.mut);
    } else put(b, sub, "body", 11, C.mut, 2);
    bar(b, bu.limit > 0 ? (bu.limit - bu.left) / bu.limit : 0, bu.left < 0);
  } else if (cats.length && starts(b, lh("body", 12))) heading(b, "Spent this month");
  for (const c of cats.slice(0, o.maxCats || 6)) {
    const over = c.limit !== null && c.spent > c.limit;
    if (!pairRow(b, c.name, eur(c.spent) + (c.limit !== null ? " / " + eur(c.limit) : ""), over ? C.alert : C.ink)) break;
  }
  if (p) {
    if (wide || !fits(b, 2 * lh("body", 12) + b.sp)) {
      const r = hrow(b, lh("body", 12), 6);
      if (r) {
        text(r, "Portfolio", "body", 12, C.mut);
        r.addSpacer();
        text(r, eur(p.value), "body", 12, C.ink);
        if (p.dayPct !== null) text(r, pct(p.dayPct), "body", 12, p.dayPct < 0 ? C.alert : C.mut);
      }
    } else {
      put(b, caps("Portfolio"), "sub", 10, C.mut);
      pairRow(b, eur(p.value), p.dayPct !== null ? pct(p.dayPct) : "", p.dayPct !== null && p.dayPct < 0 ? C.alert : C.mut);
    }
  }
  if (m && wide && o.balance !== false && m.balance !== null && m.balance !== undefined) pairRow(b, "On your accounts", eur(m.balance));
  const recent = m && wide && o.recent !== false ? m.recent || [] : [];
  if (recent.length && b.n) space(b, 4);
  if (recent.length && starts(b, lh("body", 12))) {
    heading(b, "Latest");
    for (const x of recent) if (!pairRow(b, x.day + " · " + x.what, (x.income ? "+" : "−") + eur(x.amount), x.income ? C.ink : C.mut)) break;
  }
};

BLOCKS.study = (b, d, o) => {
  const list = examsOf(d).slice(o.skip || 0, (o.skip || 0) + (o.max || 99));
  if (!list.length) {
    if (!o.quiet) empty(b, "Exams", "No exams in the next weeks");
    return;
  }
  if (o.tile) {
    const x = list[0];
    if (!starts(b, lh("head", 24))) return;
    heading(b, "Next exam");
    put(b, inDays(x.inDays), "head", 24, x.inDays <= 1 ? C.alert : C.ink);
    put(b, x.title, "body", 13, C.ink, 2);
    const when = [x.date, x.time, x.place].filter(Boolean).join(" · ");
    if (when) put(b, when, "body", 11, C.mut);
    if (list[1] && o.then !== false) put(b, "Then " + list[1].title + ", " + inDays(list[1].inDays).toLowerCase(), "body", 11, C.mut, 2);
    return;
  }
  const entries = list.map((x) =>
    item(b.w, x.title, [inDays(x.inDays), x.date, x.time, x.place].filter(Boolean).join(" · "), {
      hot: x.inDays <= 3,
      subColor: x.inDays <= 1 ? C.alert : C.mut,
    }),
  );
  if (!starts(b, entries[0].h)) return;
  heading(b, o.skip ? "After that" : "Exams");
  flow(b, entries, false);
};

BLOCKS.kitchen = (b, d, o) => {
  const k = d.kitchen;
  if (!k || (!k.open && !k.meals.length)) {
    if (!o.quiet) empty(b, "Shopping", "Nothing to buy");
    return;
  }
  if (k.meals.length && o.meals !== false) {
    const e = k.meals.map((m) => lineEntry(upper1(m.slot) + " · " + m.title, "fork.knife", C.mut));
    if (starts(b, e[0].h)) {
      heading(b, "Today's meals");
      flow(b, e, false);
    }
  }
  if (!k.open) return;
  const list = k.list.slice(0, o.max || 99);
  const two = b.w > 250 && list.length > 3 && o.cols;
  const e = list.map((t) => lineEntry(t, "circle", C.mut));
  if (b.n) space(b, 4);
  if (!starts(b, e[0].h)) return;
  heading(b, "Shopping", k.open + " to buy");
  const n = flow(b, e, two);
  if (k.open > n) put(b, "+ " + (k.open - n) + " more", "body", 11, C.mut);
};

BLOCKS.notes = (b, d, o) => {
  let list = d.notes || [];
  if (o.pinned) list = list.filter((n) => n.pinned);
  list = list.slice(0, o.max || 99);
  if (!list.length) {
    if (!o.quiet) empty(b, "Notes", "No notes yet");
    return;
  }
  const two = b.w > 250 && list.length > 1 && o.cols;
  const w = colW(b, two);
  const lines = o.lines || (o.tile ? 6 : 4);
  const first = firstFit(b, (n) => item(w, list[0].text, null, { lines: n }), lines);
  if (!first) return;
  heading(b, list.some((n) => n.pinned) ? "Pinned" : "Notes");
  flow(b, [first].concat(list.slice(1).map((n) => item(w, n.text, null, { lines: lines }))), two);
};

BLOCKS.news = (b, d, o) => {
  const list = (d.news || []).slice(0, o.max || 99);
  if (!list.length) {
    if (!o.quiet) empty(b, "News", "No big news right now");
    return;
  }
  const two = b.w > 250 && list.length > 1 && o.cols;
  const w = colW(b, two);
  const lines = o.lines || (o.tile ? 4 : 2);
  const make = (x, n) => item(w, x.title, x.source, { lines: n, hot: x.level >= 5 });
  const first = firstFit(b, (n) => make(list[0], n), lines);
  if (!first) return;
  heading(b, "News");
  flow(b, [first].concat(list.slice(1).map((x) => make(x, lines))), two);
};

BLOCKS.fuel = (b, d, o) => {
  const f = d.fuel;
  if (!f || (f.petrol === null && f.diesel === null)) {
    if (!o.quiet) empty(b, "Fuel", "No fuel prices yet");
    return;
  }
  if (o.prices !== false) {
    const big = b.w > 250 ? 22 : 18;
    if (!starts(b, lh("head", big))) return;
    heading(b, "Fuel today");
    for (const k of [["petrol", "95"], ["diesel", "Diesel"]]) {
      if (f[k[0]] === null) continue;
      const r = hrow(b, lh("head", big), 6);
      if (!r) return;
      text(r, k[1], "body", 13, C.mut);
      r.addSpacer();
      text(r, litre(f[k[0]]), "head", big);
    }
  }
  if (f.near && f.near.length && o.near !== false) {
    const e = f.near.map((s) => item(b.w, (s.kind === "petrol" ? "95 · " : "Diesel · ") + litre(s.price), s.name + " · " + String(s.km).replace(".", ",") + " km"));
    if (b.n) space(b, 4);
    if (starts(b, e[0].h)) {
      heading(b, "Cheapest near home");
      flow(b, e, false);
    }
  }
};

BLOCKS.wear = (b, d, o) => {
  const x = d.weather;
  if (o.line) {
    if (!d.wear) return;
    const r = hrow(b, lh("body", 13), 6);
    if (!r) return;
    symbol(r, "tshirt", 12, C.mut);
    text(r, upper1(d.wear), "body", 13, C.ink);
    return;
  }
  if (!d.wear && o.quiet) return;
  if (!starts(b, lh("body", 13))) return;
  heading(b, "Wear today", x ? deg(x.temp) + " · " + deg(x.low) + " / " + deg(x.high) : null);
  if (!d.wear) {
    put(b, "Add clothes in Wardrobe for tips", "body", 13, C.mut, 2);
    return;
  }
  put(b, upper1(d.wear), "head", o.tile ? 15 : 17, C.ink, o.tile ? 4 : 3);
  if (x && x.text) put(b, x.text + (x.rainPct ? " · rain " + x.rainPct + " %" : ""), "body", 11, C.mut, 2);
};

// One line: what's left of the budget and the next exam.
BLOCKS.facts = (b, d) => {
  const ex = examsOf(d)[0];
  if (!d.budget && !ex) return;
  const r = hrow(b, lh("body", 12), 8);
  if (!r) return;
  const per = 12 * charK("body");
  let free = b.w;
  if (d.budget) {
    const left = "Left " + eur(d.budget.left);
    symbol(r, "eurosign.circle", 12, C.mut);
    text(r, left, "body", 12, d.budget.left < 0 ? C.alert : C.ink);
    free -= 12 + 8 + Math.ceil(left.length * per) + 8;
  }
  if (ex) {
    // The exam gives way, so the budget is never cut: its title is shortened to the room that is left.
    const when = " " + inDays(ex.inDays).toLowerCase();
    const n = Math.floor((free - 12 - 8) / per) - when.length;
    const title = ex.title.length > n ? ex.title.slice(0, Math.max(4, n - 1)).trim() + "…" : ex.title;
    symbol(r, "graduationcap", 12, ex.inDays <= 1 ? C.alert : C.mut);
    text(r, title + when, "body", 12, ex.inDays <= 1 ? C.alert : C.ink);
  }
  r.addSpacer();
};

// Two blocks side by side; when only one has something to show, it gets the whole width.
function drawSpec(b, d, s) {
  if (!s.pair) return BLOCKS[s.id](b, d, s);
  const half = Math.floor((b.w - 12) / 2);
  const has = s.pair.map((id) => measure((g) => BLOCKS[id](g, d, s), half, room(b)) > 0);
  if (has[0] && has[1]) {
    const x = split(b, 0.5, 4, 12);
    BLOCKS[s.pair[0]](x.L, d, s);
    BLOCKS[s.pair[1]](x.R, d, s);
    x.done();
  } else if (has[0] || has[1]) BLOCKS[s.pair[has[0] ? 0 : 1]](b, d, s);
}

// Blocks one under another: each measured first, so only whole blocks are drawn, and the space left
// is shared out between them (up to 16 points each) instead of all piling up at the bottom.
function fill(main, d, specs, spread, gapH) {
  const out = [];
  let used = 0;
  for (const s of specs) {
    const avail = room(main) - used - (out.length ? gapH : 0);
    if (avail < 24) break;
    const h = measure((g) => drawSpec(g, d, s), main.w, avail);
    if (h > 0) {
      used += h + (out.length ? gapH : 0);
      out.push({ s: s, max: avail });
    }
  }
  const extra = spread && out.length > 1 ? Math.min(16, Math.floor(Math.max(0, room(main) - used) / (out.length - 1))) : 0;
  out.forEach((x, i) => {
    if (i) space(main, gapH + extra);
    const box = vbox(main.st, main.w, x.max, 4);
    drawSpec(box, d, x.s);
    took(main, box.h);
  });
  return out.map((x) => x.s);
}

// ---- layouts -------------------------------------------------------------------------------------
const MEDIUM = {
  today: {
    header: true,
    ratio: 0.56,
    cols: [
      [{ id: "schedule", max: 3 }, { id: "notes", pinned: true, quiet: true, max: 1, lines: 2 }, { id: "wear", line: true }, { id: "forecast", quiet: true }],
      [{ id: "tasks", max: 4 }, { id: "study", quiet: true, max: 2 }, { id: "money", quiet: true, cats: false, portfolio: false }],
    ],
  },
  schedule: { header: true, specs: [{ id: "schedule", cols: true }] },
  tasks: { header: true, specs: [{ id: "tasks", cols: true }] },
  weather: { ratio: 0.42, cols: [[{ id: "weather", hours: false, days: false, wear: false }], [{ id: "weather", now: false, hours: false, maxDays: 4, quiet: true }]] },
  money: { ratio: 0.5, cols: [[{ id: "money", cats: false, portfolio: false, balance: false }], [{ id: "money", budget: false, maxCats: 4, quiet: true }]] },
  study: { ratio: 0.5, cols: [[{ id: "study", tile: true, then: false }], [{ id: "study", skip: 1, quiet: true }, { id: "schedule", quiet: true, max: 2 }]] },
  kitchen: { header: true, specs: [{ id: "kitchen", cols: true }] },
  notes: { header: true, specs: [{ id: "notes", cols: true, lines: 4 }] },
  news: { header: true, specs: [{ id: "news", cols: true, lines: 3 }] },
  fuel: { ratio: 0.45, cols: [[{ id: "fuel", near: false }], [{ id: "fuel", prices: false, quiet: true }, { id: "weather", line: true, quiet: true }]] },
  wear: { ratio: 0.58, cols: [[{ id: "wear", tile: true }], [{ id: "weather", now: false, wear: false, hours: false, maxDays: 3, quiet: true }]] },
};
const TODAY_LARGE = [
  { id: "schedule", max: 3 },
  { id: "tasks", max: 3 },
  { id: "facts" },
  { id: "forecast", quiet: true },
  { id: "wear", line: true },
  { id: "notes", pinned: true, quiet: true, max: 2, lines: 2 },
  { id: "kitchen", quiet: true, meals: false, max: 4, cols: true },
  { id: "news", quiet: true, max: 2 },
];
const TODAY_XL = [
  { id: "schedule", max: 7 },
  { id: "tasks", max: 6, cols: "always" },
  { id: "facts" },
  { id: "forecast", quiet: true, hours: true },
  { id: "wear", line: true },
  { id: "notes", pinned: true, quiet: true, max: 2, cols: "always", lines: 3 },
  { id: "kitchen", quiet: true, max: 8, cols: "always" },
  { id: "news", quiet: true, max: 3 },
  { pair: ["money", "study"], quiet: true, budget: false, maxCats: 3, skip: 1, max: 2 },
];
const LARGE = {
  today: TODAY_LARGE,
  schedule: [{ id: "schedule" }, { id: "study", quiet: true, max: 3 }],
  tasks: [{ id: "tasks" }, { id: "schedule", quiet: true, max: 3 }],
  weather: [{ id: "weather" }],
  money: [{ id: "money" }],
  study: [{ id: "study" }, { id: "schedule", quiet: true }, { id: "tasks", quiet: true }],
  kitchen: [{ id: "kitchen", cols: true }],
  notes: [{ id: "notes", lines: 5 }],
  news: [{ id: "news", lines: 3 }],
  fuel: [{ id: "fuel" }, { id: "weather", wear: false, hours: false, maxDays: 3, quiet: true }],
  wear: [{ id: "wear" }, { id: "weather", wear: false }],
};
function idsOf(specs) {
  const out = [];
  for (const s of specs) for (const id of s.pair || [s.id]) out.push(id);
  return out;
}
// The extra large widget is half as tall again as the large one: below the chosen content, more of the day.
const XL_MORE = [{ id: "facts" }, { id: "schedule", quiet: true, max: 3 }, { id: "tasks", quiet: true, max: 4 }, { id: "forecast", quiet: true }];
function withMore(specs) {
  const have = idsOf(specs);
  const has = (id) => have.indexOf(id) >= 0;
  return specs.concat(
    XL_MORE.filter((s) => !has(s.id) && !(s.id === "facts" && (has("money") || has("study"))) && !(s.id === "forecast" && has("weather"))),
  );
}
const swap = (id) => (id === "today" ? "schedule" : id);

function drawMedium(main, d, m) {
  if (m.header) {
    header(main, d);
    space(main, 8);
  }
  if (!m.cols) {
    fill(main, d, m.specs, false, 8);
    return;
  }
  const s = split(main, m.ratio || 0.5, 0, 14);
  fill(s.L, d, m.cols[0], false, 8);
  fill(s.R, d, m.cols[1], false, 8);
  s.done();
}
function drawLarge(main, d, specs, k) {
  header(main, d);
  space(main, 10);
  if (k !== "extraLarge") {
    fill(main, d, specs, true, 12);
    return;
  }
  // iPad's extra large widget is twice as wide: two columns.
  const s = split(main, 0.5, 0, 20);
  const used = fill(s.L, d, specs, true, 12);
  fill(s.R, d, specs.filter((x) => used.indexOf(x) < 0), true, 12);
  s.done();
}
// What a widget of this kind draws for these choices: its blocks, and how.
function layoutFor(k, ids) {
  const one = ids.length === 1;
  const id = ids[0];
  if (k === "small") {
    if (one && id === "today") return { specs: [], draw: null };
    const spec = { id: swap(id), tile: true, cats: false };
    return { specs: [spec], draw: (main, d) => fill(main, d, [spec], false, 8) };
  }
  if (k === "medium") {
    const m = one ? MEDIUM[id] : { header: true, ratio: 0.5, cols: [[{ id: swap(ids[0]) }], ids.slice(1).map((x) => ({ id: swap(x) }))] };
    return { specs: m.cols ? m.cols[0].concat(m.cols[1]) : m.specs, draw: (main, d) => drawMedium(main, d, m) };
  }
  let specs = one ? LARGE[id] : ids.map((x) => ({ id: swap(x), cols: true }));
  if (k !== "large") specs = one && id === "today" ? TODAY_XL : withMore(specs);
  return { specs: specs, draw: (main, d) => drawLarge(main, d, specs, k) };
}
// What to ask the site for, beyond the basics, for these blocks.
function partsOf(specs) {
  const out = [];
  const add = (p) => {
    if (out.indexOf(p) < 0) out.push(p);
  };
  for (const s of specs) {
    for (const id of s.pair || [s.id]) {
      if (id === "money") {
        if (s.cats !== false) add("money");
        if (s.portfolio !== false) add("portfolio");
      } else if (id === "weather") {
        if (s.line) continue;
        if (s.hours !== false || s.days !== false) add("forecast");
        if (s.wear !== false) add("wear");
      } else for (const p of PARTS[id] || []) add(p);
    }
  }
  return out.sort();
}

// The small "today" widget: the next thing on, big. It leaves out the "in 2 hours" line and then the
// title's second line when they don't fit (small phones, tall fonts, a note at the bottom).
function smallToday(w, d, foot) {
  const e = nextEvent(d);
  const H = Math.floor((boxSize("small").h - 28) * 0.97) - 8 - foot;
  const rel = Boolean(e && e.at && !e.now && e.day === "today");
  const base = Math.max(LBL(), lh("head", 13), 13) + LBL() + lh("head", 22) + lh("body", 12);
  const lines = e && base + 2 * lh("body", 13) <= H ? 2 : 1;
  const showRel = rel && base + lines * lh("body", 13) + lh("body", 11) <= H;
  const h = row(w);
  label(h, d.date);
  h.addSpacer();
  if (d.weather) {
    symbol(h, d.weather.symbol, 13, C.ink);
    text(h, deg(d.weather.temp), "head", 13);
  }
  w.addSpacer();
  if (e) {
    label(w, e.now ? "Now" : e.day === "tomorrow" ? "Tomorrow" : "Next", e.now ? C.alert : C.mut);
    text(w, e.start || "All day", "head", 22);
    text(w, e.title, "body", 13, C.ink, lines);
    if (showRel) {
      const r = row(w, 0);
      text(r, "in ", "body", 11, C.mut);
      const t = r.addDate(new Date(e.at));
      t.applyRelativeStyle();
      t.font = font("body", 11);
      t.textColor = C.mut;
    }
  } else text(w, "Nothing planned", "head", 15);
  w.addSpacer();
  const t = d.tasks || { due: 0, overdue: 0 };
  const r = row(w, 5);
  symbol(r, "checklist", 12, t.overdue ? C.alert : C.mut);
  text(r, t.due ? t.due + " due" + (t.overdue ? " · " + t.overdue + " late" : "") : "No tasks due", "body", 12, t.overdue ? C.alert : C.mut);
}

// ---- lock screen ---------------------------------------------------------------------------------
function inline(w, d, id) {
  const x = d.weather;
  const e = nextEvent(d);
  const ex = examsOf(d)[0];
  const t = d.tasks || { due: 0 };
  let s;
  if (id === "weather" && x) s = deg(x.temp) + " " + x.text + " · " + deg(x.low) + " / " + deg(x.high);
  else if (id === "money" && d.budget) s = "Left " + eur(d.budget.left) + (d.budget.perDay !== null ? " · " + eur(d.budget.perDay) + " a day" : "");
  else if (id === "study") s = ex ? ex.title + " · " + inDays(ex.inDays).toLowerCase() : "No exams soon";
  else if (id === "tasks") s = t.due ? t.due + " tasks due" : "No tasks due";
  else s = (e ? (e.start ? e.start + " " : "") + e.short : "Nothing planned") + (x ? " · " + deg(x.temp) : "");
  text(w, s, "body", 12);
}
function circular(w, d, id) {
  w.addAccessoryWidgetBackground = true;
  const c = column(w, 0);
  c.centerAlignContent();
  const ex = examsOf(d)[0];
  if (id === "weather" && d.weather) {
    symbol(c, d.weather.symbol, 14);
    text(c, deg(d.weather.temp), "head", 16);
  } else if (id === "schedule") {
    const e = nextEvent(d);
    symbol(c, "calendar", 12);
    text(c, e && e.start ? e.start : "–", "head", 13);
  } else if (id === "money" && d.budget) {
    symbol(c, "eurosign.circle", 12);
    text(c, String(Math.round(d.budget.left)), "head", 14);
  } else if (id === "study") {
    symbol(c, "graduationcap", 12);
    text(c, ex ? String(Math.max(0, ex.inDays)) : "–", "head", 16);
  } else {
    symbol(c, "checklist", 13);
    text(c, String((d.tasks && d.tasks.due) || 0), "head", 18);
  }
}
function rectangular(w, d, id) {
  const x = d.weather;
  const t = d.tasks || { due: 0, list: [] };
  if (id === "weather" && x) {
    text(w, deg(x.temp) + " " + x.text, "head", 14);
    text(w, deg(x.low) + " / " + deg(x.high) + (x.rainPct ? " · rain " + x.rainPct + " %" : ""), "body", 12);
    text(w, x.place || "", "body", 12);
  } else if (id === "tasks") {
    text(w, t.due ? t.due + " tasks due" : "No tasks due", "head", 14);
    for (const k of (t.list || []).slice(0, 2)) text(w, k.title, "body", 12);
  } else if (id === "money" && d.budget) {
    text(w, "Left " + eur(d.budget.left), "head", 14);
    text(w, "of " + eur(d.budget.limit), "body", 12);
    if (d.budget.perDay !== null) text(w, eur(d.budget.perDay) + " a day", "body", 12);
  } else if (id === "study") {
    const list = examsOf(d);
    if (!list.length) text(w, "No exams soon", "head", 14);
    else {
      text(w, list[0].title, "head", 14);
      text(w, inDays(list[0].inDays), "body", 12);
    }
  } else {
    const e = nextEvent(d);
    if (e) {
      text(w, (e.now ? "Now " : "") + (e.start ? e.start + " " : "") + e.title, "head", 14);
      text(w, e.place || whenText(e), "body", 12);
    } else text(w, "Nothing planned", "head", 14);
    text(w, (t.due ? t.due + " tasks due" : "No tasks due") + (x ? " · " + deg(x.temp) : ""), "body", 12);
  }
}

// ---- sizes ---------------------------------------------------------------------------------------
// Apple's widget sizes in points: screen width and height, small, medium width and height, large height.
const SIZES = [
  [430, 932, 170, 364, 170, 382],
  [428, 926, 170, 364, 170, 382],
  [414, 896, 169, 360, 169, 379],
  [414, 736, 159, 348, 157, 357],
  [393, 852, 158, 338, 158, 354],
  [390, 844, 158, 338, 158, 354],
  [375, 812, 155, 329, 155, 345],
  [375, 667, 148, 321, 148, 324],
  [360, 780, 155, 329, 155, 345],
  [320, 568, 141, 292, 141, 311],
];
function sizes() {
  let s = null;
  try {
    if (Device.isPhone()) {
      const z = Device.screenSize();
      const a = Math.min(z.width, z.height);
      const b = Math.max(z.width, z.height);
      // A phone that isn't listed gets the sizes of the biggest listed one that is no bigger.
      s = SIZES.find((r) => r[0] === a && r[1] === b) || SIZES.find((r) => r[0] <= a && r[1] <= b) || null;
    }
  } catch (e) {
    s = null;
  }
  const r = s || SIZES[6];
  return { small: r[2], mw: r[3], mh: r[4], large: r[5] };
}
// The kind of widget: Scriptable's name for it, and iOS 27's extra large one (4 × 6 icons) as "xl".
function kindOf(fam) {
  const f = String(fam || "medium");
  if (f === "small" || f === "medium" || f === "large" || f.indexOf("accessory") === 0) return f;
  if (f === "extraLarge") {
    try {
      if (Device.isPad()) return f;
    } catch (e) {
      return f;
    }
  }
  return "xl";
}
function boxSize(k) {
  const s = sizes();
  if (k === "small") return { w: s.small, h: s.small };
  if (k === "large") return { w: s.mw, h: s.large };
  if (k === "xl") return { w: s.mw, h: 2 * s.large - s.mh };
  if (k === "extraLarge") return { w: 2 * s.mw, h: s.large };
  return { w: s.mw, h: s.mh };
}

// ---- what to show --------------------------------------------------------------------------------
const ALIASES = {
  today: "today", danes: "today", overview: "today", pregled: "today",
  schedule: "schedule", calendar: "schedule", koledar: "schedule", urnik: "schedule", events: "schedule",
  tasks: "tasks", task: "tasks", todo: "tasks", opravila: "tasks", naloge: "tasks",
  weather: "weather", vreme: "weather", forecast: "weather", napoved: "weather",
  money: "money", budget: "money", finance: "money", denar: "money", proracun: "money", portfolio: "money",
  study: "study", exams: "study", exam: "study", izpiti: "study", izpit: "study", faks: "study", studij: "study",
  kitchen: "kitchen", shopping: "kitchen", food: "kitchen", meals: "kitchen", kuhinja: "kitchen", nakupi: "kitchen", hrana: "kitchen",
  notes: "notes", note: "notes", zapiski: "notes", belezke: "notes",
  news: "news", novice: "news",
  fuel: "fuel", gorivo: "fuel", bencin: "fuel", car: "fuel", avto: "fuel",
  wear: "wear", outfit: "wear", clothes: "wear", oblacila: "wear", obleka: "wear",
};
const URLS = {
  schedule: "#calendar", tasks: "#tasks", weather: "#outside", money: "#markets/budget", study: "#study",
  kitchen: "#kitchen/list", notes: "#notes", news: "#news", fuel: "#garage", wear: "#wardrobe",
};
const plain = (w) => w.replace(/š/g, "s").replace(/č/g, "c").replace(/ć/g, "c").replace(/ž/g, "z").replace(/đ/g, "d");
function parseParam(raw) {
  const ids = [];
  const unknown = [];
  for (const w of String(raw || "").toLowerCase().split(/[,;+ ]+/)) {
    if (!w) continue;
    const k = plain(w);
    const id = Object.prototype.hasOwnProperty.call(ALIASES, k) ? ALIASES[k] : null;
    if (!id) unknown.push(w);
    else if (ids.indexOf(id) < 0) ids.push(id);
  }
  return { ids: ids.length ? ids : ["today"], unknown: unknown };
}

// ---- build ---------------------------------------------------------------------------------------
function refreshAt(d) {
  // Fresh again when the next event starts or ends, and at least every 15 minutes.
  let next = Date.now() + 15 * 60e3;
  for (const e of d.events || []) {
    for (const t of [e.at, e.until]) if (t && Date.parse(t) > Date.now()) next = Math.min(next, Date.parse(t) + 1000);
  }
  return new Date(next);
}

async function build(fam, param) {
  const k = kindOf(fam);
  const lock = k.indexOf("accessory") === 0;
  const p = parseParam(param);
  const id = p.ids[0];
  const lay = lock ? { specs: [], draw: null } : layoutFor(k, p.ids);
  const d = await load(partsOf(lay.specs));
  const w = new ListWidget();
  w.spacing = 0;
  if (!lock) {
    w.backgroundColor = C.card;
    w.setPadding(14, 14, 14, 14);
  }
  w.url = SITE + "/" + (URLS[id] || "");
  w.refreshAfterDate = refreshAt(d);
  if (d.error) {
    text(w, d.error, "body", lock ? 12 : 13, lock ? undefined : C.ink, 4);
    return w;
  }
  if (k === "accessoryInline") inline(w, d, id);
  else if (k === "accessoryCircular") circular(w, d, id);
  else if (k === "accessoryRectangular") rectangular(w, d, id);
  else if (!lay.draw) smallToday(w, d, d.stale || p.unknown.length ? lh("body", 9) + 4 : 0);
  else {
    const z = boxSize(k);
    const H = Math.floor((z.h - 28) * 0.97) - 8 - (d.stale || p.unknown.length ? lh("body", 9) + 4 : 0);
    lay.draw(vbox(w, z.w - 28, H, 0), d);
    w.addSpacer();
  }
  if (!lock) {
    const foot = [];
    if (d.stale) foot.push("Offline · from " + hhmm(d.at));
    if (p.unknown.length) foot.push("Unknown: " + p.unknown.join(", "));
    if (foot.length) {
      w.addSpacer(4);
      text(w, foot.join(" · "), "body", 9, C.mut);
    }
  }
  return w;
}

// Run in the Scriptable app: pick a widget to preview.
const CHOICES = ["today", "schedule", "tasks", "weather", "money", "study", "kitchen", "notes", "news", "fuel", "wear"];
async function preview() {
  const a = new Alert();
  a.title = "Preview a widget";
  a.message = "Type the same word in a widget's Parameter to show it on the Home Screen.";
  for (const c of CHOICES) a.addAction(c);
  a.addCancelAction("Cancel");
  const i = await a.presentSheet();
  if (i < 0) return;
  const s = new Alert();
  s.title = CHOICES[i];
  for (const t of ["Small", "Medium", "Large"]) s.addAction(t);
  s.addCancelAction("Cancel");
  const j = await s.presentSheet();
  if (j < 0) return;
  const fam = ["small", "medium", "large"][j];
  const w = await build(fam, CHOICES[i]);
  if (fam === "small") await w.presentSmall();
  else if (fam === "large") await w.presentLarge();
  else await w.presentMedium();
}

if (config.runsInWidget) Script.setWidget(await build(config.widgetFamily, args.widgetParameter));
else await preview();
Script.complete();
`;
