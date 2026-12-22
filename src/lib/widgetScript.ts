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

// The script itself. No backticks or template placeholders inside, so it can live in this string as it is.
const SCRIPT = `// Personal OS widget for Scriptable (scriptable.app). Made in Settings → Widgets on __MADE__.
// Keep it private: it holds your widget key. To stop it, turn the key off in Settings → Widgets.
//
// Widget sizes: small, medium and large on the Home Screen; inline, circular and rectangular on the
// Lock Screen. Optional parameter (long-press the widget → Edit Widget → Parameter):
//   schedule · tasks · weather · budget   (empty: a bit of everything)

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

// ---- data ----------------------------------------------------------------------------------------
async function load() {
  const fm = FileManager.local();
  const file = fm.joinPath(fm.cacheDirectory(), "personal-os-widget.json");
  try {
    const r = new Request(SITE + "/api/widget");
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
function nextEvent(d) {
  const list = d.events || [];
  return list.find((e) => e.now) || list.find((e) => e.start) || list[0] || null;
}
function whenText(e) {
  if (!e.start) return e.day === "today" ? "All day" : "Tomorrow, all day";
  const t = e.start + (e.end ? "–" + e.end : "");
  return e.day === "today" ? t : "Tomorrow " + t;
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

function header(w, d) {
  const h = row(w);
  label(h, d.date);
  h.addSpacer();
  if (d.weather) {
    symbol(h, d.weather.symbol, 13, C.ink);
    text(h, deg(d.weather.temp), "head", 13);
  }
}

function eventRow(stack, e, first) {
  const r = row(stack, 7);
  const bar = r.addStack();
  bar.size = new Size(3, 26);
  bar.cornerRadius = 1.5;
  bar.backgroundColor = e.now || first ? C.alert : C.faint;
  const c = column(r, 1);
  text(c, e.title, "body", 13, C.ink);
  const sub = (e.start ? e.start + (e.end ? "–" + e.end : "") : "All day") + (e.place ? " · " + e.place : "");
  text(c, e.now ? "Now · " + sub : sub, "body", 11, e.now ? C.alert : C.mut);
  r.addSpacer();
}

function schedule(stack, d, max) {
  const list = (d.events || []).slice(0, max);
  if (!list.length) {
    text(stack, "Nothing else planned", "body", 13, C.mut);
    return;
  }
  let shownTomorrow = false;
  list.forEach((e, i) => {
    if (e.day === "tomorrow" && !shownTomorrow) {
      shownTomorrow = true;
      label(stack, "Tomorrow");
    }
    eventRow(stack, e, i === 0);
  });
}

function taskRows(stack, d, max) {
  const t = d.tasks || { list: [], due: 0, overdue: 0 };
  if (!t.list.length) {
    text(stack, "No tasks due", "body", 13, C.mut);
    return;
  }
  for (const x of t.list.slice(0, max)) {
    const r = row(stack, 6);
    symbol(r, x.due === "overdue" ? "exclamationmark.circle" : "circle", 12, x.due === "overdue" ? C.alert : C.mut);
    text(r, x.title, "body", 13, C.ink);
    r.addSpacer();
  }
}

function tasksLine(stack, d) {
  const t = d.tasks || { due: 0, overdue: 0 };
  const r = row(stack, 5);
  symbol(r, "checklist", 12, t.overdue ? C.alert : C.mut);
  const words = t.due ? t.due + " due" + (t.overdue ? " · " + t.overdue + " late" : "") : "No tasks due";
  text(r, words, "body", 12, t.overdue ? C.alert : C.mut);
}

function footer(w, d) {
  if (!d.stale) return;
  w.addSpacer(4);
  text(w, "Offline · from " + hhmm(d.at), "body", 9, C.mut);
}

// ---- home screen ---------------------------------------------------------------------------------
function smallAuto(w, d) {
  header(w, d);
  w.addSpacer();
  const e = nextEvent(d);
  if (e) {
    label(w, e.now ? "Now" : e.day === "tomorrow" ? "Tomorrow" : "Next", e.now ? C.alert : C.mut);
    text(w, e.start || "All day", "head", 22);
    text(w, e.title, "body", 13, C.ink, 2);
    if (e.at && !e.now && e.day === "today") {
      const r = row(w, 0);
      text(r, "in ", "body", 11, C.mut);
      const t = r.addDate(new Date(e.at));
      t.applyRelativeStyle();
      t.font = font("body", 11);
      t.textColor = C.mut;
    }
  } else text(w, "Nothing planned", "head", 15);
  w.addSpacer();
  tasksLine(w, d);
}

function weatherBlock(w, d, big) {
  const x = d.weather;
  if (!x) {
    text(w, "No weather right now", "body", 13, C.mut);
    return;
  }
  label(w, x.place || "Weather");
  const r = row(w, 8);
  symbol(r, x.symbol, big ? 36 : 28, C.ink);
  text(r, deg(x.temp), "head", big ? 38 : 30);
  text(w, x.text, "body", 13, C.ink, 2);
  text(w, "Low " + deg(x.low) + " · high " + deg(x.high) + (x.rainPct ? " · rain " + x.rainPct + " %" : ""), "body", 11, C.mut, 2);
}

function budgetBlock(w, d) {
  const b = d.budget;
  label(w, "Left this month");
  if (!b) {
    text(w, "No budget set", "body", 13, C.mut);
    return;
  }
  text(w, eur(b.left), "head", 26, b.left < 0 ? C.alert : C.ink);
  text(w, "of " + eur(b.limit) + (b.perDay !== null ? " · " + eur(b.perDay) + " a day" : ""), "body", 11, C.mut, 2);
}

function small(w, d, p) {
  if (p === "weather") {
    weatherBlock(w, d, false);
    return;
  }
  if (p === "budget") {
    budgetBlock(w, d);
    w.addSpacer();
    tasksLine(w, d);
    return;
  }
  if (p === "tasks") {
    label(w, "Tasks");
    w.addSpacer(4);
    taskRows(column(w, 5), d, 4);
    w.addSpacer();
    return;
  }
  if (p === "schedule") {
    label(w, d.date);
    w.addSpacer(4);
    schedule(column(w, 5), d, 3);
    w.addSpacer();
    return;
  }
  smallAuto(w, d);
}

function medium(w, d, p) {
  if (p === "weather") {
    const r = row(w, 14);
    const a = column(r, 3);
    weatherBlock(a, d, true);
    r.addSpacer();
    const b = column(r, 3);
    budgetBlock(b, d);
    return;
  }
  header(w, d);
  w.addSpacer(8);
  const r = row(w, 14);
  r.topAlignContent();
  const a = column(r, 5);
  if (p === "tasks") taskRows(a, d, 4);
  else schedule(a, d, p === "schedule" ? 3 : 2);
  if (!p) {
    r.addSpacer();
    const b = column(r, 5);
    b.size = new Size(118, 0);
    label(b, "Tasks");
    taskRows(b, d, 3);
  }
  w.addSpacer();
  if (!p) tasksLine(w, d);
}

function large(w, d, p) {
  header(w, d);
  w.addSpacer(10);
  if (p !== "tasks") {
    label(w, "Schedule");
    w.addSpacer(4);
    schedule(column(w, 5), d, p === "schedule" ? 8 : 4);
    w.addSpacer(10);
  }
  if (p !== "schedule") {
    label(w, "Tasks");
    w.addSpacer(4);
    taskRows(column(w, 5), d, p === "tasks" ? 9 : 4);
  }
  w.addSpacer();
  const f = row(w, 10);
  if (d.budget) {
    text(f, "Left " + eur(d.budget.left), "body", 11, d.budget.left < 0 ? C.alert : C.mut);
  }
  if (d.exam) {
    const when = d.exam.inDays === 0 ? "today" : d.exam.inDays === 1 ? "tomorrow" : "in " + d.exam.inDays + " days";
    text(f, d.exam.title + " " + when, "body", 11, d.exam.inDays <= 1 ? C.alert : C.mut);
  }
}

// ---- lock screen ---------------------------------------------------------------------------------
function inline(w, d) {
  const e = nextEvent(d);
  const t = d.weather ? " · " + deg(d.weather.temp) : "";
  text(w, e ? (e.start ? e.start + " " : "") + e.short + t : "Nothing planned" + t, "body", 12);
}
function circular(w, d, p) {
  w.addAccessoryWidgetBackground = true;
  const c = column(w, 0);
  c.centerAlignContent();
  if (p === "weather" && d.weather) {
    symbol(c, d.weather.symbol, 14);
    text(c, deg(d.weather.temp), "head", 16);
    return;
  }
  if (p === "schedule") {
    const e = nextEvent(d);
    symbol(c, "calendar", 12);
    text(c, e && e.start ? e.start : "–", "head", 13);
    return;
  }
  symbol(c, "checklist", 13);
  text(c, String((d.tasks && d.tasks.due) || 0), "head", 18);
}
function rectangular(w, d) {
  const e = nextEvent(d);
  if (e) {
    text(w, (e.now ? "Now " : "") + (e.start ? e.start + " " : "") + e.title, "head", 14);
    text(w, e.place || whenText(e), "body", 12);
  } else text(w, "Nothing planned", "head", 14);
  const t = d.tasks || { due: 0 };
  text(w, (t.due ? t.due + " tasks due" : "No tasks due") + (d.weather ? " · " + deg(d.weather.temp) : ""), "body", 12);
}

// ---- build ---------------------------------------------------------------------------------------
async function build() {
  const fam = config.widgetFamily || "medium";
  const p = String(args.widgetParameter || "").trim().toLowerCase();
  const d = await load();
  const w = new ListWidget();
  const lock = fam.indexOf("accessory") === 0;
  if (!lock) {
    w.backgroundColor = C.card;
    w.setPadding(14, 14, 14, 14);
  }
  w.url = SITE + "/" + (p === "tasks" ? "#tasks" : p === "budget" ? "#finance/budget" : "");
  if (d.error) {
    text(w, d.error, "body", lock ? 12 : 13, lock ? undefined : C.ink, 4);
    return w;
  }
  if (fam === "small") small(w, d, p);
  else if (fam === "large" || fam === "extraLarge") large(w, d, p);
  else if (fam === "accessoryInline") inline(w, d);
  else if (fam === "accessoryCircular") circular(w, d, p);
  else if (fam === "accessoryRectangular") rectangular(w, d);
  else medium(w, d, p);
  if (!lock) footer(w, d);
  // Fresh again when the next event starts or ends, and at least every 15 minutes.
  let next = Date.now() + 15 * 60e3;
  for (const e of d.events || []) {
    for (const t of [e.at, e.until]) if (t && Date.parse(t) > Date.now()) next = Math.min(next, Date.parse(t) + 1000);
  }
  w.refreshAfterDate = new Date(next);
  return w;
}

const widget = await build();
if (config.runsInWidget) Script.setWidget(widget);
else await widget.presentMedium();
Script.complete();
`;
