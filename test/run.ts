import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LOOKS, LOOK_BOOT, fontHref, isLook, isMode } from "../src/lib/looks";
import { KIND_META } from "../src/lib/kinds";
import { parseCommand } from "../src/lib/command";
import {
  calendarZone,
  deadlineTitle,
  detectKind,
  WORK_RE,
  isHidden,
  looksLikeMoodleFile,
  seriesKey,
  eventsFromIcs,
  looksLikeDeadlines,
  zonedToUtc,
} from "../src/lib/calendars";
import { normalizeCalendarUrl, privateAddress } from "../src/lib/safeFetch";
import {
  cleanBriefTraffic,
  nextDay,
  ruleBrief,
  trafficNote,
} from "../src/lib/brief";
import { feelsLike } from "../src/lib/arso";
import { workMonth } from "../src/lib/work";
import {
  buildStories,
  cleanPrefs as cleanNewsPrefs,
  moversFor,
  cleanText,
  judge,
  parseFeed,
  personal,
  sameStory,
  signature,
  skipLink,
  tidy,
  DEFAULT_PREFS,
  type NewsRow,
  type Story,
} from "../src/lib/newsRules";
import { cleanTitle, courseName, courseOf, initials, shortTitle } from "../src/lib/titles";
import { findHoldings, valuate } from "../src/lib/portfolio";
import {
  cleanAiPick,
  conditions,
  guessColor,
  guessPattern,
  needs,
  outfitLine,
  parseWardrobeList,
  guessKind,
  rankOutfits,
  ruleOutfit,
  targetWarmth,
  type Conditions,
  type WearItem,
} from "../src/lib/outfit";
import {
  conditionText,
  inPolygon,
  parseCap,
  parseLocation,
  windDir,
} from "../src/lib/arso";
import { radarXY } from "../src/lib/radarShapes";
import { cleanFilters, DEFAULT_FILTERS, inSet, isNew, narrowed, passes, remember, searchWords, type FilterContext } from "../src/lib/newsFilter";
import {
  eventsAlong,
  parseEvent,
  parseTravel,
  relevantEvents,
  roadMatches,
} from "../src/lib/promet";
import { cleanPrefs } from "../src/lib/trafficPrefs";
import { normalizeItems, systemPrompt } from "../src/lib/aiParse";
import { describe as quickSaid, matchCategory, newQuickKey, normalizeQuick, QUICK_KEY_RE, quickKeyFromRequest, quickText, ruleQuick } from "../src/lib/quick";
import { keyFromRequest as widgetKeyFromRequest, newWidgetKey, WIDGET_KEY_RE } from "../src/lib/widget";
import { parseChart, SYMBOL_RE, thin } from "../src/lib/markets";
import { squarify } from "../src/lib/treemap";
import { bestWorst, MAPS, weightedChange } from "../src/lib/heatmaps";
import {
  cleanSheets,
  dateColumns,
  headerRow,
  parseCsv,
  toCell,
} from "../src/lib/plan";
import { readSheets, seal, unseal } from "../src/lib/onedrive";
import {
  cellRef,
  excelSerial,
  formulaCells,
  patchXlsx,
  validationLists,
} from "../src/lib/xlsx";
import { applyToRows, cleanOps } from "../src/lib/planEdit";
import { strToU8, zipSync, unzipSync, strFromU8 } from "fflate";
import { csvSeparator, toCsv, typedCell } from "../src/lib/plan";
import { dayOf, findBalances, findLimits, findMonthLimits, findSpending, isMonthCell, summarize } from "../src/lib/budget";
import { ljTime, nearSpin, parseIncidents, parseMajor } from "../src/lib/spin";
import { placeFromReverse } from "../src/lib/geo";
import { aisleOf, avoidedIn, fillWeek, isDay, isoMinutes, itemKey, mealCost, mondayOf, parseRecipeHtml, parseRecipeText, perServing, scaleLine, servingsOf, splitItems, splitQty, weekCost, weekIngredients, weekOf, type PlannedMeal } from "../src/lib/kitchen";
import { dishName, eur, fmtKm, isHoliday, niceName, openState, parseDetails, parseHours, parseMenu, parsePlaces, parseRanges } from "../src/lib/meals";
import { average, classWhen, countdown, courseFromEvent, courseKeyOf, daysUntil, examKind, examLabel, findCourse, localDayTime, matchCourse, parseCourseList, reminderToday, sameName, shortDate, unshout, urgency } from "../src/lib/study";
import { studyFrom } from "../src/lib/studyDb";
import { cleanStudyPrefs } from "../src/lib/studyDb";
import {
  ago,
  albumKey,
  bestAlbum,
  caaCover,
  cleanPicks,
  lbError,
  mbQuery,
  parseDiscogsMaster,
  parseDiscogsRelease,
  parseDiscogsSearch,
  parseDiscogsStats,
  parseDiscogsUrl,
  parseListens,
  parseMbReleaseGroups,
  parsePlayingNow,
  parseTopAlbums,
  parseTopArtists,
  parseTopTracks,
  priceState,
  sameAlbum,
  splitArtistTitle,
  vinylAlert,
} from "../src/lib/music";
import { cleanPlan, parseLines, parsePrice, projectSums, totals, type DiyItem, type DiyProject } from "../src/lib/diy";
import { cleanMusicPrefs } from "../src/lib/musicDb";
import { cheapestNear, cleanStations, fuelSummary, km, mergeStations, stationName } from "../src/lib/fuel";
import { cleanDca, dcaStatus, dcaSummary, isMonth, nextMonth, reminderStage, sharesFor } from "../src/lib/dca";
import { cleanLink, cleanPrice, cleanWish, isJpeg, shopOf, wishTotals, type Wish } from "../src/lib/wishlist";
import { cities, cleanPrefs as cleanMealPrefs, pick } from "../src/lib/mealsDb";
import { APP_VERSION } from "../src/lib/version";
import { amount, typedNumber, findFuel, lastChange, modelStats, ownershipCost, parseAdHtml, parseAdText, roadCharge, serviceDue, trustAi } from "../src/lib/garage";

// Ukazna vrstica
const now = new Date(2026, 11, 15, 23, 0); // torek, 15. 12. 2026
const cases: [string, unknown][] = [
  [
    "jutri 10:00 kolokvij PIS",
    {
      kind: "event",
      title: "Kolokvij PIS",
      date: "2026-12-16",
      start: "10:00",
      end: "11:00",
    },
  ],
  [
    "pet 18:00-19:30 trening",
    {
      kind: "event",
      title: "Trening",
      date: "2026-12-18",
      start: "18:00",
      end: "19:30",
    },
  ],
  [
    "danes ob 15.30 frizer",
    {
      kind: "event",
      title: "Frizer",
      date: "2026-12-15",
      start: "15:30",
      end: "16:30",
    },
  ],
  [
    "23:30 film",
    {
      kind: "event",
      title: "Film",
      date: "2026-12-15",
      start: "23:30",
      end: "23:59",
    },
  ],
  [
    "3.1. izpit",
    { kind: "task", title: "Izpit", date: "2027-01-03", time: null },
  ],
  ["kupi mleko", { kind: "task", title: "Kupi mleko", date: null, time: null }],
  ["z: ideja", { kind: "note", text: "ideja" }],
  ["10:00", { kind: "empty" }],
  [
    "tomorrow at 9:15 dentist",
    {
      kind: "event",
      title: "Dentist",
      date: "2026-12-16",
      start: "09:15",
      end: "10:15",
    },
  ],
  [
    "friday 18:00 to 20:00 dinner",
    {
      kind: "event",
      title: "Dinner",
      date: "2026-12-18",
      start: "18:00",
      end: "20:00",
    },
  ],
  [
    "buy sun cream",
    { kind: "task", title: "Buy sun cream", date: null, time: null },
  ],
  ["n: gift idea", { kind: "note", text: "gift idea" }],
];
for (const [input, want] of cases)
  assert.deepEqual(parseCommand(input, now), want, input);

// Uvoz .ics: ponavljanje, časovni pas, EXDATE, celodnevni dogodek
const ics = readFileSync(new URL("./sample.ics", import.meta.url), "utf8");
const ev = eventsFromIcs(
  ics,
  "FOV",
  new Date("2026-12-14T00:00:00Z"),
  new Date("2027-01-01T00:00:00Z"),
);
assert.equal(ev.length, 3);
assert.ok(
  ev.some((e) => e.start === "2026-12-15T09:00:00.000Z"),
  "10:00 v Ljubljani = 09:00 UTC",
);
assert.ok(!ev.some((e) => e.start.startsWith("2026-12-22")), "EXDATE izvzet");
assert.ok(
  ev.some((e) => e.allDay && e.start === "2026-12-17"),
  "celodnevni",
);

// Lastni dogodki: lokalni čas -> UTC, tudi poleti
assert.equal(
  zonedToUtc("2026-12-16", "10:00").toISOString(),
  "2026-12-16T09:00:00.000Z",
);
assert.equal(
  zonedToUtc("2026-07-01", "10:00").toISOString(),
  "2026-07-01T08:00:00.000Z",
);

// Povezave koledarjev: samo javni https naslovi
assert.equal(
  normalizeCalendarUrl(
    "webcal://p01-caldav.icloud.com/published/2/abc",
  )?.toString(),
  "https://p01-caldav.icloud.com/published/2/abc",
);
assert.equal(
  normalizeCalendarUrl(
    "https://x.si/calendar/export_execute.php?userid=1&amp;authtoken=t&amp;preset_what=all",
  )?.searchParams.get("authtoken"),
  "t",
);
assert.equal(normalizeCalendarUrl("http://example.com/a.ics"), null);
assert.equal(normalizeCalendarUrl("file:///etc/passwd"), null);
assert.equal(normalizeCalendarUrl("https://user:pw@example.com/a.ics"), null);
for (const ip of [
  "::ffff:7f00:1",
  "127.0.0.1",
  "10.1.2.3",
  "192.168.1.1",
  "172.20.0.1",
  "169.254.169.254",
  "::1",
  "fd00::1",
  "::ffff:127.0.0.1",
])
  assert.ok(privateAddress(ip), ip);
for (const ip of ["8.8.8.8", "142.250.0.1", "2a00:1450::1"])
  assert.ok(!privateAddress(ip), ip);

// Briefing brez AI: short, temperature now + feels like, wind and rain only when they matter.
const rb = ruleBrief({
  for: "today",
  name: "Aljaž",
  date: "sreda, 16. december",
  place: "Kranj",
  weather: {
    place: "Kranj",
    wear: null,
    text: "rain",
    now: 3,
    feelsNow: -1,
    low: 2,
    high: 6,
    rain: { chancePct: 80, mm: 8 },
    wind: { kmh: 45, gustsKmh: 70 },
  },
  redAlerts: [{ warning: "Red Wind Warning" }],
  emergencies: [
    { what: "Strong wind", place: "Bohinj", calls: 6 },
    { what: "Floods", place: "Bled", calls: 1 },
  ],
  traffic: trafficNote({
    checked: true,
    events: [
      {
        road: "A2",
        what: "jam",
        title: "Zastoj med Kranjem in Ljubljano",
        delayMin: 15,
      },
      { road: "R2-411", what: "closed", title: "Zapora ceste", delayMin: null },
    ],
    trips: [
      {
        name: "Work",
        km: 31,
        typicalMin: 30,
        delayMin: 15,
        onTheWay: ["Zastoj med Kranjem in Ljubljano"],
      },
    ],
  }),
  portfolio: { dayPct: 0.8, dayEur: 12 },
  topNews: { title: "Big news", source: "BBC" },
  events: [{ time: "10:00–11:30", title: "MIS", place: null }],
  exams: [{ title: "Kolokvij 1 · PIS", inDays: 3, time: "10:00" }, { title: "Oddaja seminarske", inDays: 1, time: null }],
  tasks: [{ title: "Oddaj seminarsko", overdue: true, due: false }],
});
for (const part of [
  "Aljaž",
  "10:00–11:30 MIS",
  "1 overdue task",
  "Kranj: 3 °C, feels like -1 °C; low 2, high 6 °C",
  "windy, up to 45 km/h (gusts 70)",
  "rain likely (80 %), take an umbrella",
  "Red alert: Red Wind Warning.",
  "Traffic: Work +15 min delay (Zastoj med Kranjem in Ljubljano).",
  "Portfolio +0.8 % since yesterday.",
  "Top news: Big news (BBC).",
  "Emergencies nearby: strong wind in Bohinj (6 calls), floods in Bled (1 call).",
  "Coming up: Kolokvij 1 · PIS in 3 days, Oddaja seminarske tomorrow.",
])
  assert.ok(rb.includes(part), `${part} | ${rb}`);
// Only the delay, never the driving time; a closure off the trips is not mentioned.
assert.ok(!/\d+ min\b(?! delay)/.test(rb.replace("+15 min delay", "")), rb);
assert.ok(!rb.includes("Zapora"), rb);
const calm = ruleBrief({
  for: "today",
  name: "A",
  date: "d",
  place: "Duplje",
  weather: {
    place: "Duplje",
    wear: null,
    text: "clear",
    now: 1,
    feelsNow: 1,
    low: -2,
    high: 5,
    rain: null,
    wind: null,
  },
  redAlerts: [],
  emergencies: [],
  events: [],
  exams: [],
  tasks: [],
  portfolio: null,
  topNews: null,
  traffic: trafficNote({
    checked: true,
    events: [],
    trips: [
      { name: "Work", km: 31, typicalMin: 30, delayMin: 0, onTheWay: [] },
    ],
  }),
});
assert.ok(calm.includes("Duplje: 1 °C; low -2, high 5 °C."), calm);
assert.ok(!/wind|rain|feels/i.test(calm), calm);
assert.ok(calm.includes("Traffic: all OK.") && !calm.includes("30 min"), calm);
// promet.si not checked, or no trip set: say nothing about traffic rather than guess.
assert.equal(
  trafficNote({
    checked: false,
    events: [],
    trips: [{ name: "Work", km: 31, typicalMin: 30, delayMin: 0, onTheWay: [] }],
  }),
  null,
);
assert.equal(
  trafficNote({
    checked: true,
    events: [{ road: "R2-411", what: "closed", title: "Zapora ceste", delayMin: null }],
    trips: [],
  }),
  null,
);
// A closure on the way of a trip counts even without a delay; one elsewhere does not.
assert.deepEqual(
  trafficNote({
    checked: true,
    events: [
      { road: "R2-411", what: "closed", title: "Zapora ceste", delayMin: null },
      { road: "G1-4", what: "closed", title: "Drugje zaprto", delayMin: null },
    ],
    trips: [
      { name: "Work", km: 31, typicalMin: 30, delayMin: 0, onTheWay: ["Zapora ceste"] },
    ],
  }),
  {
    allOk: false,
    delays: [{ where: "Work", delayMin: 0, cause: "Zapora ceste" }],
  },
);
// Feels like: wind chill when cold, heat index when hot and humid.
assert.equal(feelsLike(-2, 20, 80), -8);
assert.equal(feelsLike(5, 3, 80), 5);
assert.equal(feelsLike(32, 5, 60), 37);
assert.equal(feelsLike(null, 10, 50), null);
assert.deepEqual(
  cleanBriefTraffic({
    checked: true,
    events: [{ road: "A2", what: "jam", title: "x", delayMin: 4.6 }, 5],
    trips: [
      { name: "W", km: 31.2, typicalMin: 30, delayMin: -3, onTheWay: ["a", 1] },
    ],
  }),
  {
    checked: true,
    events: [{ road: "A2", what: "jam", title: "x", delayMin: 5 }],
    trips: [
      { name: "W", km: 31, typicalMin: 30, delayMin: 0, onTheWay: ["a", ""] },
    ],
  },
);
assert.equal(cleanBriefTraffic("x"), null);
// Večerni briefing za jutri
assert.equal(nextDay("2026-12-31"), "2027-01-01");
assert.equal(nextDay("2027-03-28"), "2027-03-29");
const eve = ruleBrief({
  for: "tomorrow",
  name: "A",
  date: "Thursday 17 December",
  place: "Kranj",
  weather: {
    place: "Kranj",
    wear: "Puffer jacket, Hoodie and umbrella",
    text: "light rain",
    now: null,
    feelsNow: null,
    low: 1,
    high: 5,
    rain: { chancePct: 70, mm: 3 },
    wind: null,
  },
  redAlerts: [],
  emergencies: [],
  portfolio: null,
  topNews: null,
  events: [{ time: "08:00–09:30", title: "MIS", place: "FOV" }],
  exams: [],
  tasks: [
    { title: "Oddaj poročilo", overdue: false, due: true },
    { title: "Staro", overdue: true, due: false },
  ],
  traffic: null,
});
for (const part of [
  "Good evening, A.",
  "Tomorrow: 08:00–09:30 MIS",
  "Due tomorrow: Oddaj poročilo",
  "1 overdue task",
  "Tomorrow in Kranj: low 1, high 5 °C, rain likely (70 %), take an umbrella",
  "Wear: Puffer jacket, Hoodie and umbrella.",
])
  assert.ok(eve.includes(part), `${part} | ${eve}`);
assert.ok(!eve.includes("Traffic") && !eve.includes("30 min"), eve);

// AI vnos: preveri in uredi, kar vrne model
const items = normalizeItems(
  {
    items: [
      {
        type: "event",
        title: "kava z Majo",
        date: "2026-12-17",
        start: "15:00",
        end: null,
        place: "Kranj",
      },
      {
        type: "event",
        title: "rojstni dan",
        date: "2026-12-20",
        start: null,
        end: "10:00",
      },
      {
        type: "event",
        title: "slab",
        date: "2026-12-17",
        start: "14:00",
        end: "13:00",
      },
      { type: "task", title: "oddaj seminarsko", date: "2026-12-18" },
      { type: "task", title: "brez datuma", date: "jutri" },
      { type: "task", title: "", date: null },
      { type: "note", text: "ideja za darilo" },
      { type: "event", title: "daleč", date: "2099-01-01", start: "9:00" },
      { type: "hack", title: "x" },
    ],
  },
  "2026-12-16",
);
assert.deepEqual(items, [
  {
    type: "event",
    title: "Kava z Majo",
    date: "2026-12-17",
    start: "15:00",
    end: "16:00",
    place: "Kranj",
  },
  {
    type: "event",
    title: "Rojstni dan",
    date: "2026-12-20",
    start: null,
    end: null,
    place: null,
  },
  {
    type: "event",
    title: "Slab",
    date: "2026-12-17",
    start: "14:00",
    end: "15:00",
    place: null,
  },
  { type: "task", title: "Oddaj seminarsko", date: "2026-12-18" },
  { type: "task", title: "Brez datuma", date: null },
  { type: "note", text: "ideja za darilo" },
  {
    type: "event",
    title: "Daleč",
    date: "2026-12-16",
    start: "09:00",
    end: "10:00",
    place: null,
  },
]);
assert.deepEqual(normalizeItems("nonsense", "2026-12-16"), []);

// Hiter vnos: ločen ključ samo za dodajanje, besedilo, AI in pravila za stroške in nakupe
{
  const qk = newQuickKey();
  assert.ok(QUICK_KEY_RE.test(qk) && !WIDGET_KEY_RE.test(qk), qk);
  assert.ok(!QUICK_KEY_RE.test(newWidgetKey()));
  const withKey = (k: string, url = "https://x.test/api/quick") => new Request(url, { method: "POST", headers: { Authorization: `Bearer ${k}` } });
  assert.equal(quickKeyFromRequest(withKey(qk)), qk);
  assert.equal(quickKeyFromRequest(withKey(newWidgetKey())), null, "a widget key can't add");
  assert.equal(widgetKeyFromRequest(withKey(qk)), null, "an add key can't read the widget data");
  assert.equal(quickKeyFromRequest(new Request(`https://x.test/api/quick?key=${qk}`, { method: "POST" })), null);
}
const qreq = (body: string, type = "application/json") => new Request("https://x.test/api/quick", { method: "POST", headers: { "Content-Type": type }, body });
void (async () => {
  assert.equal(await quickText(qreq(JSON.stringify({ text: "  kava   2,50 € " }))), "kava 2,50 €");
  assert.equal(await quickText(qreq("kupi mleko", "text/plain")), "kupi mleko");
  assert.equal(await quickText(qreq(JSON.stringify({ text: ["mleko", "jajca", 3] }))), "mleko, jajca");
  assert.equal(await quickText(qreq(JSON.stringify({ nope: 1 }))), "");
  assert.equal((await quickText(qreq("x".repeat(900), "text/plain"))).length, 500);
  console.log("Hiter vnos (besedilo): OK");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

assert.equal(matchCategory("hrana", ["Hrana", "Prevoz"]), "Hrana");
assert.equal(matchCategory("prevóz", ["Hrana", "Prevoz"]), "Prevoz");
assert.equal(matchCategory("kava", ["Hrana"]), "Kava");
assert.equal(matchCategory("", ["Hrana"]), "");

const cats = ["Hrana", "Prevoz", "Zabava"];
assert.deepEqual(
  normalizeQuick(
    {
      items: [
        { type: "expense", amount: "2,50", category: "hrana", note: "kava z Ano", date: null },
        { type: "expense", amount: 12, category: null, note: "bencin", date: "2026-12-15" },
        { type: "expense", amount: 5, note: "jutri", date: "2026-12-20" },
        { type: "expense", amount: 0, note: "nič" },
        { type: "expense", amount: "abc" },
        { type: "shop", items: ["mleko", " jajca ", "", 4] },
        { type: "shop", items: [] },
        { type: "task", title: "pokliči mamo", date: "2026-12-17" },
        { type: "note", text: "ideja" },
      ],
    },
    "2026-12-16",
    cats,
  ),
  [
    { type: "expense", amount: 2.5, category: "Hrana", note: "kava z Ano", date: "2026-12-16" },
    { type: "expense", amount: 12, category: "", note: "bencin", date: "2026-12-15" },
    { type: "expense", amount: 5, category: "", note: "jutri", date: "2026-12-16" },
    { type: "shop", items: ["mleko", "jajca"] },
    { type: "task", title: "Pokliči mamo", date: "2026-12-17" },
    { type: "note", text: "ideja" },
  ],
);
assert.deepEqual(normalizeQuick({ items: [{ type: "expense", amount: 9, date: "2026-09-01" }] }, "2026-12-16"), [
  { type: "expense", amount: 9, category: "", note: "", date: "2026-12-16" },
]);
assert.deepEqual(normalizeQuick("nonsense", "2026-12-16"), []);

const qnow = new Date(2026, 11, 16, 10, 0);
assert.deepEqual(ruleQuick("kava 2,50 €", qnow, "2026-12-16", cats), [{ type: "expense", amount: 2.5, category: "", note: "kava", date: "2026-12-16" }]);
assert.deepEqual(ruleQuick("strošek 12 eur bencin včeraj", qnow, "2026-12-16", cats), [
  { type: "expense", amount: 12, category: "", note: "bencin", date: "2026-12-15" },
]);
assert.deepEqual(ruleQuick("hrana kosilo 8€", qnow, "2026-12-16", cats), [{ type: "expense", amount: 8, category: "Hrana", note: "hrana kosilo", date: "2026-12-16" }]);
assert.deepEqual(ruleQuick("spent €4.20 on coffee", qnow, "2026-12-16"), [{ type: "expense", amount: 4.2, category: "", note: "coffee", date: "2026-12-16" }]);
assert.deepEqual(ruleQuick("na seznam: mleko, jajca in kruh", qnow, "2026-12-16"), [{ type: "shop", items: ["mleko", "jajca", "kruh"] }]);
assert.deepEqual(ruleQuick("shopping list milk and eggs", qnow, "2026-12-16"), [{ type: "shop", items: ["milk", "eggs"] }]);
assert.ok(ruleQuick("jutri ob 15 zobozdravnik", qnow, "2026-12-16").every((i) => i.type !== "expense" && i.type !== "shop"));
assert.ok(ruleQuick("z: ideja za darilo", qnow, "2026-12-16")[0].type === "note");

assert.equal(
  quickSaid(
    [
      { type: "task", title: "Pokliči mamo", date: "2026-12-17" },
      { type: "expense", amount: 2.5, category: "Hrana", note: "kava", date: "2026-12-16" },
      { type: "shop", items: ["mleko", "jajca"], added: 2 },
    ],
    "2026-12-16",
  ),
  "Added the task “Pokliči mamo” for tomorrow, an expense of 2,50 € for kava (Hrana) and mleko and jajca to the shopping list.",
);
assert.equal(
  quickSaid(
    [
      { type: "event", title: "Večerja z Nikom", date: "2026-12-18", start: "19:00", end: "20:00", place: null },
      { type: "note", text: "x" },
      { type: "expense", amount: 12, category: "", note: "bencin", date: "2026-12-15" },
    ],
    "2026-12-16",
  ),
  "Added “Večerja z Nikom” on Fri 18 Dec at 19:00 to the calendar, a note and an expense of 12 € for bencin, yesterday.",
);
assert.equal(quickSaid([{ type: "shop", items: ["mleko"], added: 0 }], "2026-12-16"), "mleko is already on the shopping list.");
assert.equal(quickSaid([{ type: "shop", items: ["a", "b", "c", "d"], added: 3 }], "2026-12-16"), "Added 3 things to the shopping list.");
assert.equal(quickSaid([], "2026-12-16"), "Nothing was added.");
assert.ok(systemPrompt("2026-12-16", "10:00", ["Hrana"]).includes('"type":"expense"') && systemPrompt("2026-12-16", "10:00", ["Hrana"]).includes('"Hrana"'));
assert.ok(!systemPrompt("2026-12-16", "10:00").includes("expense"), "the site's own input stays as it was");

// Trgi: odgovor Yahoo -> cena, sprememba, graf brez praznih točk
const q = parseChart({
  chart: {
    result: [
      {
        meta: {
          symbol: "BMW.DE",
          shortName: "BMW",
          currency: "EUR",
          regularMarketPrice: 102,
          chartPreviousClose: 100,
        },
        timestamp: [1, 2, 3],
        indicators: { quote: [{ close: [100, null, 102] }] },
      },
    ],
  },
});
assert.ok(q);
assert.equal(q.name, "BMW");
assert.ok(Math.abs(q.change - 0.02) < 1e-9);
assert.deepEqual(q.points, [
  [1000, 100],
  [3000, 102],
]);
assert.equal(parseChart({ chart: { result: [] } }), null);
assert.equal(parseChart(null), null);
const t = thin(
  Array.from({ length: 1000 }, (_, i) => i),
  120,
);
assert.equal(t.length, 120);
assert.equal(t[0], 0);
assert.equal(t[119], 999);

// Roki iz Moodla (Arnes učilnice)
assert.equal(
  deadlineTitle("Seminarska naloga 2 is due"),
  "Seminarska naloga 2",
);
assert.equal(deadlineTitle("Kviz 1 closes"), "Kviz 1");
assert.equal(deadlineTitle("Predavanje"), "Predavanje");
assert.ok(
  looksLikeDeadlines(
    "https://ucilnice.arnes.si/calendar/export_execute.php?userid=1&authtoken=x",
  ),
);
assert.ok(
  !looksLikeDeadlines("https://calendar.google.com/calendar/ical/x/basic.ics"),
);

assert.equal(detectKind("Predavanje IS"), "lecture");
assert.equal(detectKind("Lecture: Databases"), "lecture");
assert.equal(detectKind("Vaje IS"), "exercise");
assert.equal(
  detectKind(
    "Teorije organizacije · ONLINE",
    undefined,
    undefined,
    "E-učilnica",
  ),
  "electure",
);
assert.equal(
  detectKind("Predavanje IS", undefined, undefined, "MS Teams"),
  "electure",
);
assert.equal(detectKind("E-predavanje: Management"), "electure");
assert.equal(detectKind("Teorije organizacije (e-P-)"), "electure");
assert.equal(
  detectKind("Management kadrovskih virov (P-)", undefined, undefined, "301"),
  "lecture",
);
assert.equal(
  detectKind(
    "Organizacijsko vedenje (e-V-)",
    undefined,
    undefined,
    "E-učilnica",
  ),
  "exercise",
);
assert.equal(
  detectKind(
    "Organizacijsko vedenje - vaje",
    undefined,
    undefined,
    "E-učilnica",
  ),
  "exercise",
);
assert.equal(
  detectKind("Klic s prijatelji", undefined, undefined, "Zoom"),
  undefined,
);
assert.equal(
  detectKind("Predavanje IS", undefined, undefined, "FOV, predavalnica 1"),
  "lecture",
);
assert.equal(detectKind("Seminar iz managementa"), "exercise");
assert.equal(detectKind("Rok za seminarsko"), undefined);
assert.equal(detectKind("Kava z Majo"), undefined);
{
  assert.deepEqual(
    parseCsv(
      'Kategorija;Jan;Feb\r\nNajemnina;350;350\r\n"Hrana; trgovina";"1.234,50";-20\r\n',
    ),
    [
      ["Kategorija", "Jan", "Feb"],
      ["Najemnina", 350, 350],
      ["Hrana; trgovina", 1234.5, -20],
    ],
  );
  assert.deepEqual(parseCsv("a,b\n1,234.5\n"), [
    ["a", "b"],
    [1, 234.5],
  ]);
  assert.equal(toCell("1,234.50"), 1234.5);
  assert.equal(toCell("12 %"), 12);
  assert.equal(toCell("BMW"), "BMW");
  const c = cleanSheets([
    {
      name: "Plan",
      rows: [
        ["A", null, null],
        [1, Infinity, null],
        [null, null, null],
      ],
    },
    { name: "Empty", rows: [[null]] },
    "junk",
  ]);
  assert.deepEqual(c, [{ name: "Plan", rows: [["A"], [1]] }]);
  assert.equal(cleanSheets([]), null);
  assert.equal(
    cleanSheets([{ name: "x", rows: [[{ evil: 1 }]] }])?.[0].rows[0][0],
    "[object Object]",
  );
}

{
  const ev = (title: string, id = "c:1") => ({
    id,
    cal: "FOV",
    color: "#000",
    title,
    start: "2026-12-17T13:15:00Z",
    end: null,
    allDay: false,
  });
  const rules = [
    { id: "1", type: "one" as const, value: "c:9", label: "" },
    {
      id: "2",
      type: "series" as const,
      value: seriesKey(ev("Organizacijsko vedenje-2. skupina")),
      label: "",
    },
    { id: "3", type: "match" as const, value: "konzultacije", label: "" },
  ];
  assert.ok(isHidden(ev("x", "c:9"), rules));
  assert.ok(isHidden(ev("Organizacijsko vedenje-2. skupina"), rules));
  assert.ok(!isHidden(ev("Organizacijsko vedenje-1. skupina"), rules));
  assert.ok(isHidden(ev("Konzultacije-Teorije organizacije"), rules));
  assert.ok(
    !isHidden(
      {
        ...ev("Konzultacije"),
        own: { id: "o", day: "2026-12-17", startTime: null, endTime: null },
      },
      rules,
    ),
  );
  assert.ok(
    looksLikeMoodleFile(
      "BEGIN:VCALENDAR\nPRODID:-//Moodle Pty Ltd//NONSGML Moodle Version 2024100700//EN\n",
    ),
  );
  assert.ok(
    !looksLikeMoodleFile(
      "BEGIN:VCALENDAR\nPRODID:-//Google Inc//Google Calendar 70.9054//EN\n",
    ),
  );
}

{
  const r = squarify([60, 30, 10], 300, 200);
  const area = r.reduce((a, x) => a + x.w * x.h, 0);
  assert.ok(Math.abs(area - 60000) < 1, "treemap fills the box");
  assert.ok(Math.abs(r[0].w * r[0].h - 36000) < 1, "area follows weight");
  for (const x of r)
    assert.ok(
      x.x >= -1e-6 &&
        x.y >= -1e-6 &&
        x.x + x.w <= 300 + 1e-6 &&
        x.y + x.h <= 200 + 1e-6,
      "inside the box",
    );
  assert.deepEqual(squarify([], 100, 100), []);
  assert.equal(
    weightedChange([
      { weight: 3, change: 0.01 },
      { weight: 1, change: -0.03 },
      { weight: 5, change: null },
    ]),
    0,
  );
  const t = (s: string, c: number | null) => ({
    symbol: s,
    name: s,
    weight: 1,
    change: c,
    price: 1,
    currency: "USD",
  });
  const bw = bestWorst(
    [t("A", 0.05), t("B", -0.02), t("C", 0.01), t("D", null), t("E", -0.07)],
    2,
  );
  assert.deepEqual(
    bw.best.map((x) => x.symbol),
    ["A", "C"],
  );
  assert.deepEqual(
    bw.worst.map((x) => x.symbol),
    ["E", "B"],
  );
  const syms = MAPS.flatMap((m) =>
    m.kind === "region"
      ? Object.values(m.sectors)
          .flat()
          .map((x) => x[0])
      : m.holdings.map((x) => x[0]),
  );
  for (const s of syms) assert.ok(SYMBOL_RE.test(s), s);
  for (const m of MAPS)
    if (m.kind === "region")
      assert.equal(
        new Set(
          Object.values(m.sectors)
            .flat()
            .map((x) => x[0]),
        ).size,
        Object.values(m.sectors).flat().length,
        `duplicates in ${m.id}`,
      );
}

{
  // Floating times (no TZID, no Z) are Ljubljana time, not the server's zone.
  const hm = (iso: string) =>
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Ljubljana",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(new Date(iso));
  const cal = (dt: string) =>
    `BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:x\nDTSTART${dt}\nSUMMARY:PIS\nEND:VEVENT\nEND:VCALENDAR\n`;
  const at = (dt: string, local = false) =>
    hm(
      eventsFromIcs(
        cal(dt),
        "c",
        new Date("2026-12-15"),
        new Date("2026-12-18"),
        undefined,
        local,
      )[0].start,
    );
  assert.equal(at(":20261216T080000"), "08:00");
  assert.equal(at(";TZID=Europe/Ljubljana:20261216T080000"), "08:00");
  assert.equal(at(":20261216T070000Z"), "08:00");
  assert.equal(
    at(":20261216T080000Z", true),
    "08:00",
    "local-times option reads Z as local",
  );
  assert.equal(at(";TZID=Europe/Ljubljana:20261216T080000", true), "08:00");
  assert.equal(
    at(";TZID=Europe/London:20261216T080000", true),
    "08:00",
    "local-times option ignores a wrong zone label",
  );
  assert.equal(at(";TZID=Europe/London:20261216T080000"), "09:00");
  assert.equal(calendarZone("X-WR-TIMEZONE:Europe/London\n"), "Europe/London");
  assert.equal(
    calendarZone("X-WR-TIMEZONE:Nowhere/Land\n"),
    "Europe/Ljubljana",
  );
}

{
  // Financial plan view: title rows above the header, date columns.
  const rows = [
    ["Finančni načrt 2027", null, null],
    [null, null, null],
    ["Datum", "Opis", "Znesek"],
    ["2026-12-01", "Plača", 1200],
    ["2026-12-03", "Hrana", -54.2],
  ];
  assert.equal(headerRow(rows), 2);
  assert.equal(
    headerRow([
      ["a", "b"],
      [1, 2],
    ]),
    0,
  );
  assert.equal(
    headerRow([
      [1, 2],
      [3, 4],
    ]),
    0,
  );
  assert.deepEqual([...dateColumns(rows[2], rows.slice(3))], [0]);
  process.env.MS_CLIENT_SECRET = "test-secret";
  const sealed = seal("refresh-token-123");
  assert.ok(!sealed.includes("refresh"));
  assert.equal(unseal(sealed), "refresh-token-123");
  assert.throws(() =>
    unseal(sealed.slice(0, -2) + (sealed.endsWith("A") ? "B" : "A")),
  );
}

{
  // Editing: typed values, CSV round trip, xlsx patching.
  assert.equal(typedCell("16. 12. 2026"), "2026-12-16");
  assert.equal(typedCell("-12,50"), -12.5);
  assert.equal(typedCell("31.13.2026"), "31.13.2026");
  assert.equal(cellRef(0, 0), "A1");
  assert.equal(cellRef(9, 27), "AB10");
  assert.equal(excelSerial("2026-12-16"), 46372);
  assert.equal(csvSeparator("a;b\n1;2"), ";");
  assert.equal(
    toCsv(
      [
        ["Datum", "Znesek"],
        ["2026-12-01", -1234.5],
      ],
      ";",
    ),
    "Datum;Znesek\r\n1.12.2026;-1234,5\r\n",
  );
  assert.deepEqual(applyToRows([["a"]], [{ r: 2, c: 1, v: 5 }]), [
    ["a"],
    [],
    [null, 5],
  ]);
  assert.throws(() => cleanOps([{ r: -1, c: 0, v: 1 }]));
  assert.throws(() => cleanOps([]));
  assert.deepEqual(cleanOps([{ r: 1, c: 2, v: "" }]), [
    { r: 1, c: 2, v: null },
  ]);
  const x = (name: string, body: string) => [name, strToU8(body)] as const;
  const book = zipSync(
    Object.fromEntries([
      x("[Content_Types].xml", "<Types/>"),
      x(
        "xl/workbook.xml",
        '<workbook><sheets><sheet name="A" sheetId="1" r:id="rId1"/></sheets><calcPr calcId="1"/></workbook>',
      ),
      x(
        "xl/_rels/workbook.xml.rels",
        '<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
      ),
      x(
        "xl/styles.xml",
        '<styleSheet><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>',
      ),
      x(
        "xl/worksheets/sheet1.xml",
        '<worksheet><dimension ref="A1:B2"/><sheetData><row r="1" spans="1:2"><c r="A1" t="inlineStr"><is><t>Datum</t></is></c><c r="B1"><f>SUM(1,2)</f><v>3</v></c></row><row r="2"><c r="A2" s="1"><v>46000</v></c></row></sheetData></worksheet>',
      ),
    ]),
  );
  assert.deepEqual(formulaCells(book), [[[0, 1]]]);
  const out = unzipSync(
    patchXlsx(book, 0, [
      { r: 2, c: 0, v: "2026-12-16" },
      { r: 2, c: 2, v: "A&B" },
      { r: 0, c: 0, v: "Day" },
    ]),
  );
  const sx = strFromU8(out["xl/worksheets/sheet1.xml"]);
  assert.ok(
    sx.includes('<c r="A3" s="1"><v>46372</v></c>'),
    "new date takes the date style from above",
  );
  assert.ok(
    sx.includes(
      '<c r="C3" t="inlineStr"><is><t xml:space="preserve">A&amp;B</t></is></c>',
    ),
  );
  assert.ok(
    sx.includes('<t xml:space="preserve">Day</t>') &&
      sx.includes("<f>SUM(1,2)</f>") &&
      !sx.includes("<dimension"),
  );
  assert.ok(sx.indexOf('r="2"') < sx.indexOf('r="3"'));
  assert.ok(strFromU8(out["xl/workbook.xml"]).includes('fullCalcOnLoad="1"'));
  assert.throws(() => patchXlsx(book, 0, [{ r: 0, c: 1, v: 1 }]), /formula/);
  const withLists = zipSync({
    ...unzipSync(book),
    "xl/worksheets/sheet1.xml": strToU8(
      '<worksheet><sheetData/><dataValidations count="1"><dataValidation type="list" sqref="C2:C99 E2"><formula1>"Hrana,Avto"</formula1></dataValidation><dataValidation type="whole" sqref="D2"><formula1>1</formula1></dataValidation></dataValidations><extLst><ext><x14:dataValidations><x14:dataValidation type="list"><x14:formula1><xm:f>\'Moji seznami\'!$A$1:$A$3</xm:f></x14:formula1><xm:sqref>B2:B50</xm:sqref></x14:dataValidation></x14:dataValidations></ext></extLst></worksheet>',
    ),
  });
  assert.deepEqual(validationLists(withLists), [
    [
      { c1: 2, c2: 2, values: ["Hrana", "Avto"] },
      { c1: 4, c2: 4, values: ["Hrana", "Avto"] },
      {
        c1: 1,
        c2: 1,
        ref: { sheet: "Moji seznami", r1: 0, c1: 0, r2: 2, c2: 0 },
      },
    ],
  ]);
}

// Vreme ARSO (pravi odziv API-ja in CAP opozorilo, shranjena 16. 12. 2026)
{
  const loc = JSON.parse(
    readFileSync(
      new URL("./fixtures/arso-location.json", import.meta.url),
      "utf8",
    ),
  );
  const w = parseLocation(loc, "Ljubljana", Date.parse("2026-12-16T09:30:00Z"));
  assert.equal(w.place, "Ljubljana");
  assert.equal(w.now?.temp, -1);
  assert.equal(w.now?.dir, "NE");
  assert.equal(w.now?.text, "Mostly cloudy");
  assert.equal(w.hours[0].time, "2026-12-16T10:00:00+00:00");
  assert.equal(w.days.length, 11);
  assert.deepEqual([w.days[0].min, w.days[0].max], [-2, 2]);
  assert.ok(Math.abs(w.lat - 46.0655) < 0.01);
  assert.equal(conditionText("overcast_modRASN_day"), "Overcast, sleet");
  assert.equal(
    conditionText("partCloudy_lightFG_night"),
    "Partly cloudy, light fog",
  );
  assert.equal(
    conditionText("mostClear_heavyTSRA_day"),
    "Mostly clear, heavy thunderstorms with rain",
  );
  assert.equal(windDir("", "JZ"), "SW");
  const cap = readFileSync(
    new URL("./fixtures/arso-cap-ne.xml", import.meta.url),
    "utf8",
  );
  const mb = parseCap(cap, 46.55, 15.65, Date.parse("2026-12-16T10:00:00Z"));
  assert.ok(mb.covers);
  assert.ok(
    mb.warnings.length >= 1 &&
      mb.warnings.every((x) => x.level >= 2 && x.headline.includes("Slovenia")),
  );
  assert.ok(
    mb.warnings.some(
      (x) => /Wind/.test(x.headline) && x.description.includes("km/h"),
    ),
  );
  assert.ok(
    !parseCap(cap, 46.05, 14.5).covers,
    "Ljubljana is not in the north-east",
  );
  assert.equal(
    parseCap(cap, 46.55, 15.65, Date.parse("2027-01-01T00:00:00Z")).warnings
      .length,
    0,
    "expired",
  );
  assert.ok(
    inPolygon(1, 1, "0,0 0,2 2,2 2,0") && !inPolygon(3, 1, "0,0 0,2 2,2 2,0"),
  );
  const [x, y] = radarXY(46.05, 14.5);
  assert.ok(x > 330 && x < 390 && y > 280 && y < 330, `${x},${y}`);
}

// Promet (oblika podatkov kot v promet.si agg.*.v2)
{
  const ev = parseEvent({
    geometry: { type: "Point", coordinates: [14.36, 46.24] },
    properties: {
      Id: "e1",
      Title: "Zastoj",
      Description: "<p>Med Kranjem in <b>Ljubljano</b></p>",
      Cesta: "A2-E61",
      IsZastoj: true,
      QueueLength: 2500,
      DelaySeconds: 900,
      PrioritetaVal: 2,
      VeljavnostDo: "2026-12-16T18:00:00+01:00",
    },
  });
  assert.deepEqual(
    [ev.road, ev.severity, ev.queueKm, ev.delayMin, ev.description],
    ["A2", "jam", 2.5, 15, "Med Kranjem in Ljubljano"],
  );
  const far = parseEvent({
    geometry: { coordinates: [15.65, 46.55] },
    properties: {
      Id: "e2",
      Title: "Zapora",
      Cesta: "A1-E57",
      IsRoadClosed: "true",
    },
  });
  const old = parseEvent({
    geometry: { coordinates: [14.5, 46.05] },
    properties: {
      Id: "e3",
      Title: "Staro",
      Cesta: "H3",
      VeljavnostDo: "2026-12-01T00:00:00Z",
    },
  });
  const now = Date.parse("2026-12-16T09:00:00Z");
  const near = relevantEvents(
    [ev, far, old],
    [46.05, 14.5],
    { roads: [], radiusKm: 30, routes: [], cameras: [], trips: [] },
    now,
  );
  assert.deepEqual(
    near.map((e) => e.id),
    ["e1"],
  );
  const mine = relevantEvents(
    [ev, far, old],
    [46.05, 14.5],
    { roads: ["a1"], radiusKm: 0, routes: [], cameras: [], trips: [] },
    now,
  );
  assert.deepEqual(
    mine.map((e) => e.id),
    ["e2"],
  );
  const tt = parseTravel({
    properties: {
      Id: "t1",
      Title: "LJ - Karavanke",
      Actual: 2400000,
      ActualDescription: "40 min",
      Delay: 720000,
      DelayDescription: "12 min",
    },
  });
  assert.deepEqual([tt.minutes, tt.delayMin, tt.status], [40, 12, "slow"]);
  const p = cleanPrefs(
    {
      roads: ["a2-e61", "H3", "DROP TABLE", "a2"],
      radiusKm: 500,
      routes: ["t1"],
    },
    { roads: ["A1"], radiusKm: 10, routes: [], cameras: ["c"], trips: [] },
  );
  assert.deepEqual(p, {
    roads: ["A2", "H3"],
    radiusKm: 100,
    routes: ["t1"],
    cameras: ["c"],
    trips: [],
  });
  // Road numbers alone and saved trips.
  const p2 = cleanPrefs(
    {
      roads: ["411", "r2-412"],
      trips: [
        { name: " Work ", lat: 46.2512345, lon: 14.3, x: 1 },
        { name: "", lat: 1, lon: 1 },
        { name: "Bad", lat: 99, lon: 0 },
      ],
    },
    p,
  );
  assert.deepEqual(
    [p2.roads, p2.trips],
    [["411", "R2-412"], [{ name: "Work", lat: 46.25123, lon: 14.3 }]],
  );
  assert.ok(
    roadMatches("R2-411", "411") &&
      roadMatches("R2-412", "r2-412") &&
      !roadMatches("R2-4110", "411") &&
      roadMatches("A2", "a2-e61"),
  );
  const r411 = parseEvent({
    geometry: { coordinates: [14.3, 46.3] },
    properties: { Id: "e4", Title: "Dela", Cesta: "R2-411", IsDelo: true },
  });
  assert.deepEqual(
    relevantEvents(
      [r411, far],
      [46.05, 14.5],
      { roads: ["411"], radiusKm: 0, routes: [], cameras: [], trips: [] },
      now,
    ).map((e) => e.id),
    ["e4"],
  );
  // Events along a route line: only the one next to it.
  const line: [number, number][] = [
    [46.2, 14.3],
    [46.24, 14.36],
    [46.3, 14.4],
  ];
  assert.deepEqual(
    eventsAlong([ev, far, r411], line, now).map((e) => e.id),
    ["e1"],
  );
}

readSheets(
  "t.csv",
  Buffer.from("\uFEFFDatum;Znesek\n1.12.2026;-1.234,50\n"),
).then((csv) => {
  assert.deepEqual(csv?.[0].rows[1], ["2026-12-01", -1234.5]);
  // The version at the bottom of Settings matches package.json and looks like 1.2.3.
  assert.match(APP_VERSION, /^\d+\.\d+\.\d+$/);
  assert.equal(JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version, APP_VERSION);
  console.log("Vsi testi so uspešni.");
});

// Kaj obleči
{
  const day = "2026-12-17";
  const hours = [7, 9, 12, 15, 18, 21].map((h, i) => ({
    time: new Date(
      Date.parse(`${day}T${String(h).padStart(2, "0")}:00:00+01:00`),
    ).toISOString(),
    temp: [0, 1, 4, 5, 2, 0][i],
    text: "",
    icon: "",
    rain: 0,
    wind: 10,
    dir: "",
  }));
  const w = {
    days: [
      {
        date: day,
        min: -4,
        max: 5,
        text: "Light rain",
        icon: "",
        rain: 3,
        rainChance: 70,
        wind: 15,
        gusts: 30,
      },
    ],
    hours,
  };
  const c = conditions(w, day)!;
  assert.equal(c.low, 0); // daytime low, not the night's -4
  assert.equal(c.high, 5);
  assert.ok(c.wet);
  const n = needs(c);
  assert.deepEqual(
    n.need.map((x) => x.kind),
    ["outer", "layer", "top", "bottom", "shoes"],
  );
  assert.ok(
    n.need[0].rain &&
      n.extras.includes("umbrella") &&
      n.extras.includes("beanie"),
  );
  const items: WearItem[] = [
    { id: "a", name: "Puffer jacket", kind: "outer", warmth: 3, rain: false },
    { id: "b", name: "Rain shell", kind: "outer", warmth: 1, rain: true },
    { id: "c", name: "Grey hoodie", kind: "layer", warmth: 2, rain: false },
    { id: "d", name: "Band tee", kind: "top", warmth: 1, rain: false },
    { id: "e", name: "Baggy jeans", kind: "bottom", warmth: 2, rain: false },
    { id: "f", name: "Boots", kind: "shoes", warmth: 3, rain: true },
    { id: "g", name: "Black beanie", kind: "extra", warmth: 3, rain: false },
  ];
  const o = ruleOutfit(c, items);
  assert.deepEqual(
    o.pieces.map((p) => p.name),
    ["Puffer jacket", "Grey hoodie", "Band tee", "Baggy jeans", "Boots"],
  );
  assert.deepEqual(o.extras, ["umbrella", "Black beanie"]);
  assert.equal(
    outfitLine(o),
    "Puffer jacket, Grey hoodie, umbrella and Black beanie",
  );
  // Empty wardrobe: generic advice
  assert.equal(ruleOutfit(c, []).pieces[0].name, "warm waterproof jacket");
  // Hot and dry: no jacket, shorts, cap
  const hot = needs({
    ...c,
    low: 24,
    high: 31,
    feels: 27,
    wet: false,
    rainChance: 0,
    rainMm: 0,
  });
  assert.ok(!hot.need.some((x) => x.kind === "outer" || x.kind === "layer"));
  assert.equal(hot.need.find((x) => x.kind === "bottom")!.generic, "shorts");
  // The AI only picks among the rule's options (1-based) and adds the note.
  const other = ruleOutfit(c, items, 0, {}, 1);
  const ai = cleanAiPick({ pick: 2, note: "  Cosy   and dry. " }, [o, other])!;
  assert.equal(ai.ai, true);
  assert.equal(ai.note, "Cosy and dry.");
  assert.deepEqual(ai.pieces, other.pieces);
  assert.equal(cleanAiPick({ pick: 3 }, [o, other]), null);
  assert.equal(cleanAiPick({ pick: "x" }, [o, other]), null);
  assert.equal(cleanAiPick("x", [o, other]), null);
}
{
  // Whole outfits: warmth adds up over the layers, colours and patterns go together, variety day to day.
  const at = (feels: number, wet = false): Conditions => ({
    day: "2026-12-17",
    text: "",
    low: feels - 2,
    high: feels + 2,
    feels,
    rainChance: wet ? 80 : 0,
    rainMm: wet ? 4 : 0,
    wind: 10,
    wet,
  });
  const it = (id: string, name: string, kind: WearItem["kind"], warmth: 1 | 2 | 3, more: Partial<WearItem> = {}): WearItem => ({
    id,
    name,
    kind,
    warmth,
    rain: false,
    ...more,
  });
  const names = (x: { pieces: { name: string }[] }) => x.pieces.map((p) => p.name);
  assert.equal(guessColor("Črne kavbojke"), "black");
  assert.equal(guessColor("Baggy jeans"), "denim");
  assert.equal(guessColor("Temno modra jakna"), "navy");
  assert.equal(guessColor("Bež hlače"), "beige");
  assert.equal(guessColor("Olive cargo pants"), "olive");
  assert.equal(guessColor("Hoodie"), null);
  assert.ok(guessPattern("Flannel shirt") && guessPattern("Vintage band tee") && !guessPattern("Black hoodie"));
  assert.equal(targetWarmth(-3), 7);
  assert.equal(targetWarmth(25), 1);

  const base = [
    it("jeans", "Baggy jeans", "bottom", 2),
    it("cargo", "Black cargo pants", "bottom", 2),
    it("sneak", "White sneakers", "shoes", 1),
  ];
  // Cold: the layers add up (a puffer needs less underneath), and a jacket is a must.
  const cold = [
    ...base,
    it("puff", "Black puffer jacket", "outer", 3),
    it("denimj", "Denim jacket", "outer", 2),
    it("knit", "Grey knit sweater", "layer", 3),
    it("hood", "Black hoodie", "layer", 2),
    it("tee", "White tee", "top", 1),
    it("ls", "Grey long sleeve", "top", 2),
  ];
  const byId = new Map(cold.map((i) => [i.id, i]));
  const warmth = (x: { pieces: { id: string | null }[] }) =>
    x.pieces.filter((p) => p.id && byId.get(p.id)!.kind !== "bottom" && byId.get(p.id)!.kind !== "shoes").reduce((n, p) => n + byId.get(p.id!)!.warmth, 0);
  const minus3 = ruleOutfit(at(-3), cold);
  assert.equal(minus3.pieces[0].name, "Black puffer jacket");
  assert.equal(warmth(minus3), 7);
  // Mild: no puffer, a lighter combination.
  const ten = ruleOutfit(at(10), cold);
  assert.ok(!names(ten).includes("Black puffer jacket"), names(ten).join());
  assert.equal(warmth(ten), 4);
  // Warm and dry: just a top.
  const warm = ruleOutfit(at(23), cold);
  assert.ok(!warm.pieces.some((p) => p.kind === "outer" || p.kind === "layer"), names(warm).join());

  // One accent colour: a red hoodie goes with the black tee, not the green one.
  const colours = [
    ...base,
    it("red", "Red hoodie", "layer", 2),
    it("green", "Green tee", "top", 1),
    it("black", "Black tee", "top", 1),
  ];
  assert.deepEqual(names(ruleOutfit(at(15), colours)).slice(0, 2), ["Red hoodie", "Black tee"]);
  // One pattern: flannel over a plain tee, not over the band tee.
  const patterns = [...base, it("fl", "Flannel shirt", "layer", 1), it("band", "Band tee", "top", 1), it("plain", "White tee", "top", 1, { fav: false })];
  assert.deepEqual(names(ruleOutfit(at(19), patterns)).slice(0, 2), ["Flannel shirt", "White tee"]);

  // Variety: the top worn yesterday waits; a swapped-out or washed piece isn't picked.
  const two = [...base, it("t1", "Black tee", "top", 1), it("t2", "Grey tee", "top", 1)];
  const first = ruleOutfit(at(25), two, 7).pieces.find((p) => p.kind === "top")!.id!;
  const next = ruleOutfit(at(25), two, 7, { recent: { [first]: 1 } }).pieces.find((p) => p.kind === "top")!.id;
  assert.notEqual(next, first);
  assert.ok(!ruleOutfit(at(25), two, 7, { skip: ["jeans"] }).pieces.some((p) => p.id === "jeans"));
  const washed = two.map((i) => (i.id === "cargo" ? { ...i, away: true } : i));
  assert.ok(!ruleOutfit(at(25), washed, 3).pieces.some((p) => p.id === "cargo"));
  // An exam: jeans rather than joggers.
  const joggers = [it("jog", "Grey joggers", "bottom", 2, { fav: true }), it("j2", "Dark jeans", "bottom", 2), it("t", "White tee", "top", 1), it("s", "Sneakers", "shoes", 1)];
  assert.equal(ruleOutfit(at(20), joggers).pieces.find((p) => p.kind === "bottom")!.name, "Grey joggers");
  assert.equal(ruleOutfit(at(20), joggers, 0, { plans: ["Izpit Statistika"] }).pieces.find((p) => p.kind === "bottom")!.name, "Dark jeans");
  // Rain: a waterproof jacket and shoes when there are some.
  const wet = [...cold, it("shell", "Rain jacket", "outer", 1, { rain: true }), it("boots", "Boots", "shoes", 3, { rain: true })];
  const rainy = ruleOutfit(at(12, true), wet);
  assert.ok(names(rainy).includes("Rain jacket") && names(rainy).includes("Boots"), names(rainy).join());
  // "Another idea" options differ from each other in at least two pieces.
  const ranked = rankOutfits(at(10), cold, 1);
  assert.ok(ranked.length >= 3);
  const key = (x: (typeof ranked)[number]) => x.slots.map((s) => s.item?.id ?? "-");
  assert.ok(key(ranked[1]).filter((id, i) => id !== key(ranked[0])[i]).length >= 2);
  // A colour in a pasted list.
  assert.equal(parseWardrobeList("Hoodie; layer; 2; črna").items[0].color, "black");
}
{
  // Pasted list: "Name; kind; warmth; waterproof", only the name is required.
  const r = parseWardrobeList(
    [
      "# my wardrobe",
      "Puffer jacket; jacket; 3; rain",
      "- Black cargo pants",
      "Hoodie, layer, 2",
      "Kratke hlače",
      "Zimska bunda | Jakna | toplo",
      "Nike Dunk Low; shoes; light",
      "Nike Dunk Low",
      "Gore-tex boots",
      "Vintage band tee; top; warmth 1; no",
      "Thing; spaceship",
      "",
    ].join("\n"),
  );
  assert.deepEqual(
    r.items.map((i) => [i.name, i.kind, i.warmth, i.rain]),
    [
      ["Puffer jacket", "outer", 3, true],
      ["Black cargo pants", "bottom", 2, false],
      ["Hoodie", "layer", 2, false],
      ["Kratke hlače", "bottom", 1, false],
      ["Zimska bunda", "outer", 3, false],
      ["Nike Dunk Low", "shoes", 1, false],
      ["Gore-tex boots", "shoes", 3, true],
      ["Vintage band tee", "top", 1, false],
    ],
  );
  assert.deepEqual(
    r.bad.map((b) => b.line),
    [8, 11],
  );
  // A comma inside the name: the whole line is the name.
  assert.deepEqual(
    parseWardrobeList("Hoodie, black oversized").items.map((i) => [i.name, i.kind]),
    [["Hoodie, black oversized", "layer"]],
  );

  // Wishlist.
  assert.equal(guessKind("Carhartt double knee pants"), "bottom");
  assert.equal(guessKind("Vans Old Skool superge"), "shoes");
  assert.equal(guessKind("Something nice"), null);
  assert.equal(cleanLink("https://www.zalando.si/carhartt-x?size=32"), "https://www.zalando.si/carhartt-x?size=32");
  assert.equal(cleanLink(""), null);
  assert.equal(cleanLink("javascript:alert(1)"), undefined);
  assert.equal(cleanLink("https://user:pw@shop.si/x"), undefined);
  assert.equal(cleanLink("zalando.si/x"), undefined);
  assert.equal(cleanPrice("39,90 €"), 39.9);
  assert.equal(cleanPrice(" 120 "), 120);
  assert.equal(cleanPrice(""), null);
  assert.equal(cleanPrice("cheap"), undefined);
  assert.equal(cleanPrice(-5), undefined);
  assert.deepEqual(cleanWish({ name: "  Baggy   jeans ", price: "59,99", priority: 1, link: "", kind: "bottom" }), {
    name: "Baggy jeans", kind: "bottom", link: null, price: 59.99, priority: 1,
  });
  assert.equal(typeof cleanWish({ name: "" }), "string");
  assert.equal(typeof cleanWish({ name: "X", kind: "hat" }), "string");
  assert.equal(typeof cleanWish({ name: "X", priority: 5 }), "string");
  assert.deepEqual(cleanWish({ note: "wait for sale" }, true), { note: "wait for sale" });
  assert.equal(shopOf("https://www.zalando.si/a/b"), "zalando.si");
  assert.equal(shopOf("https://eu.carhartt-wip.com/x"), "carhartt-wip.com");
  assert.equal(shopOf(null), null);
  const wish = (o: Partial<Wish>): Wish => ({
    id: "w", name: "x", kind: null, link: null, price: null, firstPrice: null, size: null, priority: 2, note: "", photo: null,
    boughtAt: null, boughtPrice: null, createdAt: "2026-01-01T00:00:00Z", ...o,
  });
  assert.deepEqual(
    wishTotals(
      [
        wish({ price: 40, priority: 1 }),
        wish({ price: 25.5 }),
        wish({}),
        wish({ price: 80, boughtAt: "2026-03-02", boughtPrice: 65 }),
        wish({ price: 30, boughtAt: "2026-05-01" }),
        wish({ price: 99, boughtAt: "2025-12-01", boughtPrice: 99 }),
      ],
      2026,
    ),
    { open: 3, openSum: 65.5, unpriced: 1, need: 40, boughtCount: 2, boughtSum: 95 },
  );
  assert.ok(isJpeg(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0])));
  assert.ok(!isJpeg(new Uint8Array([0x89, 0x50, 0x4e, 0x47])));
}
console.log("Kaj obleči: OK");

// Krajši naslovi predavanj
{
  assert.equal(
    cleanTitle("Teorije organizacije (e-P-) UNI-redni"),
    "Teorije organizacije (e-P-)",
  );
  assert.equal(
    cleanTitle("Management kadrovskih virov (P-), UNI-redni"),
    "Management kadrovskih virov (P-)",
  );
  assert.equal(cleanTitle("Kava z Majo"), "Kava z Majo");
  assert.equal(shortTitle("Teorije organizacije (e-P-) UNI-redni"), "TO");
  assert.equal(
    shortTitle("Management informacijskih sistemov (P-) UNI-redni"),
    "MIS",
  );
  assert.equal(shortTitle("Organizacijsko vedenje (V-2) UNI-redni"), "OV");
  assert.equal(shortTitle("Organizacijsko vedenje (e-V-)"), "OV");
  assert.equal(shortTitle("Uvod v programiranje - vaje"), "UP");
  assert.equal(shortTitle("Statistika (P-)"), "Statistika");
  assert.equal(shortTitle("Razvoj IS (P-)"), "RIS");
  assert.equal(shortTitle("Organizacijsko vedenje-1. skupina", "exercise"), "OV");
  assert.equal(shortTitle("Teorije organizacije in managementa", "lecture"), "TOM");
  assert.equal(shortTitle("Teorije organizacije in managementa", "electure"), "TOM");
  assert.equal(shortTitle("Vaje: Organizacijsko vedenje-1. skupina", "exercise"), "OV");
  // Groups of students (2.b, 3.a …) are one course too; "Matematika 2" stays its own course.
  for (const t of ["Organizacijsko vedenje-2.b skupina", "Organizacijsko vedenje 3.a skupina", "Organizacijsko vedenje (V-) 2.b skupina UNI-redni", "Organizacijsko vedenje - skupina 3.A", "Organizacijsko vedenje, 2b skup.", "Organizacijsko vedenje skupina B", "Organizacijsko vedenje gr. 2", "Organizacijsko vedenje 2.b skupina, VS-redni"])
    assert.equal(courseName(t), "Organizacijsko vedenje", t);
  assert.equal(courseName("Matematika 2"), "Matematika 2");
  assert.equal(courseName("Skupinska dinamika"), "Skupinska dinamika");
  assert.equal(courseName("Integr. 2 sistemi"), "Integr. 2 sistemi");
  assert.equal(shortTitle("Kava z Majo", "personal"), "Kava z Majo");
  assert.equal(shortTitle("Kava z Majo"), "Kava z Majo");
  assert.equal(initials("Matematika 2"), "M2");
  // A series hidden with the old title (with UNI-redni) stays hidden.
  const ev = {
    id: "x",
    cal: "FOV",
    color: "",
    title: "Teorije organizacije (e-P-)",
    start: "2026-12-17T07:00:00Z",
    end: null,
    allDay: false,
  };
  assert.ok(
    isHidden(ev, [
      {
        id: "r",
        type: "series",
        value: seriesKey({
          cal: "FOV",
          title: "Teorije organizacije (e-P-) UNI-redni",
        }),
        label: "",
      },
    ]),
  );
  assert.ok(
    !isHidden(ev, [
      {
        id: "r",
        type: "series",
        value: seriesKey({
          cal: "Other",
          title: "Teorije organizacije (e-P-) UNI-redni",
        }),
        label: "",
      },
    ]),
  );
}
console.log("Naslovi: OK");

// Portfelj
{
  const sheets = [
    {
      name: "Proračun",
      rows: [
        ["Mesec", "Prihodki", "Odhodki"],
        ["2026-12", 800, 650],
      ],
    },
    {
      name: "Naložbe",
      rows: [
        ["Moj portfelj", null, null, null, null],
        ["Ticker", "Naziv", "Količina", "Povprečna cena", "Vloženo"],
        ["VWCE.DE", "FTSE All-World", 10, 100, null],
        ["AAPL", "Apple", 2, 150, null],
        ["", "Varčevalni račun", null, null, null],
        ["Skupaj", null, null, null, null],
      ],
    },
  ];
  const hs = findHoldings(sheets);
  assert.deepEqual(
    hs.map((h) => [h.symbol, h.quantity, h.cost]),
    [
      ["VWCE.DE", 10, 100],
      ["AAPL", 2, 150],
    ],
  );
  assert.equal(hs[0].sheet, "Naložbe");
  const byValue = findHoldings([
    {
      name: "S",
      rows: [
        ["Naložba", "Vrednost (EUR)", "Vloženo"],
        ["Delnice", 1200, 1000],
        ["Kripto", 300, 400],
        [null, null, null],
        ["x", 1, 1],
      ],
    },
  ]);
  assert.deepEqual(
    byValue.map((h) => [h.symbol, h.name, h.value, h.invested]),
    [
      [null, "Delnice", 1200, 1000],
      [null, "Kripto", 300, 400],
    ],
  );
  assert.deepEqual(
    findHoldings([
      {
        name: "S",
        rows: [
          ["a", "b"],
          [1, 2],
        ],
      },
    ]),
    [],
  );

  const v = valuate(
    [
      ...hs,
      {
        id: "m",
        source: "manual",
        symbol: null,
        name: "Savings",
        quantity: null,
        cost: null,
        invested: null,
        value: 500,
      },
    ],
    {
      "VWCE.DE": { price: 120, currency: "EUR", change: 0.01, name: "VWCE" },
      AAPL: { price: 216, currency: "USD", change: -0.02, name: "Apple" },
    },
    { USD: 1.08 },
  );
  const by = Object.fromEntries(
    v.positions.map((p) => [p.symbol ?? p.name, p]),
  );
  assert.equal(by["VWCE.DE"].valueEur, 1200);
  assert.equal(Math.round(by.AAPL.valueEur! * 100) / 100, 400); // 2 × 216 USD / 1.08
  assert.equal(Math.round(by["VWCE.DE"].plEur!), 200);
  assert.equal(Math.round(by.AAPL.plEur!), Math.round(400 - 300 / 1.08));
  assert.equal(v.totalEur, 2100);
  assert.equal(v.positions[0].symbol, "VWCE.DE"); // biggest first
  assert.ok(Math.abs(by["VWCE.DE"].weight - 1200 / 2100) < 1e-9);
  assert.equal(
    Math.round(by["VWCE.DE"].dayEur! * 100) / 100,
    Math.round((1200 - 1200 / 1.01) * 100) / 100,
  );
  // GBp in pence, unknown price
  const g = valuate(
    [
      {
        id: "g",
        source: "manual",
        symbol: "VUSA.L",
        name: "",
        quantity: 10,
        cost: null,
        invested: null,
        value: null,
      },
      {
        id: "x",
        source: "manual",
        symbol: "ZZZ",
        name: "Z",
        quantity: 1,
        cost: null,
        invested: null,
        value: null,
      },
    ],
    {
      "VUSA.L": { price: 9000, currency: "GBp", change: 0, name: "VUSA" },
      ZZZ: null,
    },
    { GBP: 0.85 },
  );
  assert.equal(Math.round(g.positions[0].valueEur!), Math.round(900 / 0.85));
  assert.equal(g.positions[1].valueEur, null);
}
console.log("Portfelj: OK");
// Proračun: poraba iz načrta (Excel) in ročni vnos
{
  const sheets = [
    {
      name: "Naložbe",
      rows: [
        ["Naziv", "Vrednost"],
        ["Varčevalni račun", 500],
      ],
    },
    {
      name: "Transakcije",
      rows: [
        ["Finančni načrt"],
        [null, null, null, null],
        ["Datum", "Opis", "Kategorija", "Znesek"],
        ["2026-12-01", "Plača", "Prihodek", 1200],
        ["2026-12-03", "Spar", "Hrana", -54.2],
        ["5.12.2026", "Bon", "Hrana", -3.6],
        ["2026-12-10", "Vlak", "Prevoz", -12],
        ["2026-11-28", "Kino", "Zabava", -8],
        [null, "Skupaj", null, -77.8],
      ],
    },
    {
      name: "Proračun",
      rows: [
        ["Kategorija", "Proračun", "Porabljeno"],
        ["Hrana", 200, 57.8],
        ["Prevoz", 60, 12],
        ["Skupaj", 260, 69.8],
      ],
    },
  ];
  const sp = findSpending(sheets as never)!;
  assert.equal(sp.sheet, "Transakcije");
  assert.deepEqual(
    sp.items.filter((x) => x.kind === "income").map((x) => [x.day, x.amount]),
    [["2026-12-01", 1200]],
  );
  assert.deepEqual(
    sp.items.filter((x) => x.kind === "expense").map((x) => [x.day, x.amount, x.category]),
    [
      ["2026-12-03", 54.2, "Hrana"],
      ["2026-12-05", 3.6, "Hrana"],
      ["2026-12-10", 12, "Prevoz"],
      ["2026-11-28", 8, "Zabava"],
    ],
  );
  const lim = findLimits(sheets as never)!;
  assert.deepEqual(lim, { sheet: "Proračun", limits: { Hrana: 200, Prevoz: 60 } });
  const v = summarize(
    [
      ...sp.items,
      { id: "m", source: "manual", day: "2026-12-16", amount: 14.5, category: "hrana", note: "Pica" },
    ],
    "2026-12-16",
    { limits: lim.limits },
  );
  assert.equal(v.spent, 84.3);
  assert.equal(v.limit, 260);
  assert.equal(v.left, 175.7);
  assert.equal(v.daysLeft, 16);
  assert.equal(v.perDay, 10.98);
  assert.equal(v.limitSource, "plan");
  assert.deepEqual(v.categories[0], { name: "Hrana", spent: 72.3, limit: 200 });
  assert.equal(v.recent[0].note, "Pica");
  assert.equal(v.income, 1200);
  // Over the limit, a manual limit wins, an earlier month has no days left.
  const o = summarize(sp.items, "2026-12-31", { limit: 50 });
  assert.equal(o.left, -19.8);
  assert.equal(o.perDay, 0);
  assert.equal(o.limitSource, "manual");
  assert.equal(summarize(sp.items, "2026-12-16", { month: "2026-11" }).daysLeft, 0);
  // All positive amounts with no type column: everything is spending except income.
  const pos = findSpending([
    {
      name: "S",
      rows: [
        ["Date", "Category", "Amount"],
        ["2026-12-02", "Food", 10],
        ["2026-12-02", "Salary", 900],
      ],
    },
  ] as never)!;
  assert.deepEqual(pos.items.filter((x) => x.kind === "expense").map((x) => x.amount), [10]);
  // A type column decides.
  const typed = findSpending([
    {
      name: "S",
      rows: [
        ["Datum", "Tip", "Kategorija", "Znesek"],
        ["2026-12-02", "Odhodek", "Hrana", 10],
        ["2026-12-03", "Prihodek", "Plača", 500],
        ["2026-12-04", "Prenos", "Na varčevalni račun", 100],
        ["2026-12-05", "Odhodek", "Varčevanje", 20],
      ],
    },
  ] as never)!;
  assert.deepEqual(
    typed.items.map((x) => [x.kind, x.amount]),
    [
      ["expense", 10],
      ["income", 500],
      ["transfer", 100],
      ["transfer", 20],
    ],
  );
  // No budget set: the month's income less transfers is the budget; transfers are not spending.
  const inc = summarize(typed.items, "2026-12-10");
  assert.equal(inc.spent, 10);
  assert.equal(inc.income, 500);
  assert.equal(inc.transfers, 120);
  assert.equal(inc.limitSource, "income");
  assert.equal(inc.limit, 380);
  assert.equal(inc.left, 370);
  // More moved than earned: no budget from income.
  assert.equal(summarize(typed.items.filter((x) => x.amount !== 500), "2026-12-10").limit, null);
  // The transactions sheet wins over an earlier savings sheet with dates.
  const pick = findSpending([
    { name: "Varčevanje", rows: [["Datum", "Znesek"], ["2026-12-01", 100]] },
    { name: "Transakcije", rows: [["Datum", "Znesek"], ["2026-12-02", -5]] },
  ] as never)!;
  assert.equal(pick.sheet, "Transakcije");
  assert.equal(dayOf("3. 12. 2026"), "2026-12-03");
  assert.equal(dayOf("x"), null);
}
{
  // The category decides, not the description: "Prenos" in a note doesn't make groceries a transfer.
  const t = findSpending([
    {
      name: "Transakcije",
      rows: [
        ["Datum", "Opis", "Kategorija", "Znesek"],
        ["2026-12-02", "Prenos plačila Spar", "Hrana", 20],
        ["2026-12-03", "Mesečno", "Varčevanje", 50],
        ["2026-12-04", "Štipendija", "", 100],
      ],
    },
  ]);
  assert.deepEqual(t?.items.map((i) => [i.category, i.kind]), [["Hrana", "expense"], ["Varčevanje", "transfer"], ["", "income"]]);
}
{
  // Start and current balance from an overview sheet: a table by month, or labels with amounts.
  assert.ok(isMonthCell("December 2026", "2026-12"));
  assert.ok(isMonthCell("dec", "2026-12"));
  assert.ok(isMonthCell("2026-12-01", "2026-12"));
  assert.ok(isMonthCell("12/2026", "2026-12"));
  assert.ok(!isMonthCell("November 2026", "2026-12"));
  assert.ok(!isMonthCell("December 2025", "2026-12"));
  assert.ok(isMonthCell("maj", "2026-05"));
  const tx = { name: "Transakcije", rows: [["Datum", "Opis", "Znesek"], ["2026-12-02", "Začetno stanje", 1]] };
  assert.deepEqual(
    findBalances([tx, { name: "Pregled", rows: [["Mesec", "Začetno stanje", "Prihodki", "Odhodki", "Končno stanje"], ["November", 300, 500, 400, 400], ["December", 400, 600, 250, 750]] }], "2026-12"),
    { sheet: "Pregled", start: 400, current: 750 },
  );
  assert.deepEqual(
    findBalances([{ name: "Pregled", rows: [["Finance"], ["Začetno stanje:", null, 512.3], ["Trenutno stanje", 640.1]] }], "2026-12"),
    { sheet: "Pregled", start: 512.3, current: 640.1 },
  );
  assert.equal(findBalances([{ name: "Plan", rows: [["Kategorija", "Znesek"], ["Hrana", 100]] }], "2026-12"), null);
}
{
  // The user's own layout (made-up amounts): Transakcije with Vrsta + Kategorija + Podkategorija + accounts,
  // and Pregled with key figures, accounts, a "Ta mesec" table and chart data beside it.
  const N = null;
  const tx = {
    name: "Transakcije",
    rows: [
      ["Datum", "Vrsta", "Kategorija", "Znesek (€)", "Račun", "Na račun (le pri prenosu)", "Opis", "Podkategorija", "Opombe"],
      ["2026-12-01", "Prihodek", "Študentsko delo", 400, "Tekoči račun", N, "40 ur", "Firma", N],
      ["2026-12-01", "Odhodek", "Avto in parking", 4, "Tekoči račun", N, N, "parking", N],
      ["2026-12-01", "Prenos", "Prenos", 300, "Tekoči račun", "Varčevalni račun", N, N, N],
      ["2026-12-03", "Odhodek", "Hrana in pijača zunaj", 5.5, "Tekoči račun", N, N, "malca", N],
      ["04.12.2026", "Prihodek", "Drugi prihodki", 10, "Gotovina", N, "darilo", N, N],
      ["2026-12-05", "Odhodek", "Gorivo", 50, "Tekoči račun", N, N, N, N],
      ["2026-12-06", "Odhodek", "Vlaganje", 25, "Tekoči račun", N, "ETF", N, N],
      ["2026-11-28", "Odhodek", "Gorivo", 40, "Tekoči račun", N, N, N, N],
    ],
  };
  const sp = findSpending([tx] as never)!;
  assert.deepEqual(
    sp.items.map((i) => [i.kind, i.category, i.amount]),
    [
      ["income", "Študentsko delo", 400],
      ["expense", "Avto in parking", 4],
      ["transfer", "Prenos", 300],
      ["expense", "Hrana in pijača zunaj", 5.5],
      ["income", "Drugi prihodki", 10],
      ["expense", "Gorivo", 50],
      ["transfer", "Vlaganje", 25],
      ["expense", "Gorivo", 40],
    ],
  );
  assert.equal(sp.items[0].note, "40 ur · Firma");
  assert.equal(sp.items[1].note, "parking");
  assert.equal(sp.items[2].note, "Tekoči račun → Varčevalni račun");
  // A "Vrsta" column of categories (no type words) is still the category.
  const vr = findSpending([{ name: "T", rows: [["Datum", "Vrsta", "Znesek"], ["2026-12-02", "Hrana", 10], ["2026-12-03", "Plača", 500]] }] as never)!;
  assert.deepEqual(vr.items.map((i) => [i.category, i.kind]), [["Hrana", "expense"], ["Plača", "income"]]);

  const chart = (m: number) => [`2027-${String(m).padStart(2, "0")}-01`, 1000 + m, N, 1000 + m, 9000, 9500];
  const pregled = {
    name: "Pregled",
    rows: [
      ["OSEBNI FINANČNI PREGLED", N, N, N, N, N, N, "Podatki za graf", N, N, N, N, N],
      ["Ključne številke", "Znesek", N, N, N, N, N, "Mesec", "Načrt (prvotni)", "Dejansko stanje", "Napoved stanja", "1. cilj: Nakup avtomobila", "Vsi cilji skupaj"],
      ["Začetno stanje (december 2026)", 1000, N, N, N, N, N, "2026-12-01", 1000, 1361, 1350, 9000, 9500],
      ["Trenutno stanje (vsi računi skupaj)", 1361, N, N, N, N, N, ...chart(1)],
      ["Napoved stanja ob koncu tekočega meseca", 1350, N, N, N, N, N, ...chart(2)],
      ["Napoved stanja čez 12 mesecev", 5000, N, N, N, N, N, ...chart(3)],
      [N, N, N, N, N, N, N, ...chart(4)],
      ["Stanje po računih", N, N, N, N, N, N, ...chart(5)],
      ["Račun", "Začetno stanje", "Trenutno stanje", N, N, N, N, ...chart(6)],
      ["Tekoči račun", 400, 441.5, N, N, N, N, ...chart(7)],
      ["Varčevalni račun", 500, 800, N, N, N, N, ...chart(8)],
      ["Gotovina", 100, 110, N, N, N, N, ...chart(9)],
      ["Skupaj", 1000, 1351.5, N, N, N, N, ...chart(10)],
      [N, N, N, N, N, N, N, ...chart(11)],
      ["Ta mesec", "december 2026", N, N, N, N, N, ...chart(12)],
      ["Kategorija", "Načrt", "Porabljeno", "Še na voljo", "Porabljeno (% načrta)", "Projekcija do konca meseca", N, "2028-01-01", 1, N, 1, 9000, 9500],
      ["Gorivo", 90, 50, 40, 0.56, 80, N, "2028-02-01", 1, N, 1, 9000, 9500],
      ["Hrana in pijača zunaj", 20, 5.5, 14.5, 0.28, 9, N, N, N, N, N, N, N],
      ["Izobraževanje", "–", "–", "–", "–", "–", N, N, N, N, N, N, N],
      ["Avto in parking", 77, 4, 73, 0.05, 6, N, N, N, N, N, N, N],
      ["Vlaganje", 25, N, N, N, N, N, N, N, N, N, N, N],
      [N, N, N, N, N, N, N, N, N, N, N, N, N],
      ["Skupaj odhodki", 212, 59.5, 152.5, 0.28, 95, N, N, N, N, N, N, N],
      ["Prihodki", 600, 410, N, N, N, N, N, N, N, N, N, N],
      [N],
      ["Poraba po kategorijah"],
      ["Kategorija", "Načrtovano (naslednjih 12 mes.)", "Dejansko (zadnjih 12 mes.)", "Delež prihodkov – načrt"],
      ["Gorivo", 1080, 90, 0.11],
    ],
  };
  const sheets = [pregled, tx];
  // This month's plan per category from the "Ta mesec" table, not the 12-month one; savings left out.
  assert.deepEqual(findMonthLimits(sheets as never, "2026-12"), { sheet: "Pregled", limits: { Gorivo: 90, "Hrana in pijača zunaj": 20, "Avto in parking": 77 } });
  // A stale table (another month named above it) doesn't count.
  assert.equal(findMonthLimits(sheets as never, "2027-01"), null);
  assert.deepEqual(findBalances(sheets as never, "2026-12"), {
    sheet: "Pregled",
    start: 1000,
    current: 1361,
    forecast: 1350,
    accounts: [
      { name: "Tekoči račun", start: 400, current: 441.5 },
      { name: "Varčevalni račun", start: 500, current: 800 },
      { name: "Gotovina", start: 100, current: 110 },
    ],
  });
  // Another month: the "december 2026" start doesn't count, nor the chart rows beside the accounts.
  assert.equal(findBalances(sheets as never, "2026-11", false), null);
  assert.equal(findBalances(sheets as never, "2027-06", false), null);
  // Viewing December after it ended: only the start is the plan's, "now" figures belong to the running month.
  assert.deepEqual(findBalances(sheets as never, "2026-12", false), { sheet: "Pregled", start: 1000, current: null });
  // Total: start + income − spending (transfers only move money between accounts).
  const v = summarize(sp.items, "2026-12-20", { limits: findMonthLimits(sheets as never, "2026-12")!.limits });
  assert.equal(v.spent, 59.5);
  assert.equal(v.income, 410);
  assert.equal(v.transfers, 325);
  assert.equal(v.limit, 187);
  assert.equal(1000 + v.income - v.spent, 1350.5);
}
console.log("Proračun: OK");


// News: feeds, rules, merging the same story, the reader's words.
{
  const rss = `<?xml version="1.0" encoding="UTF-8"?><rss><channel><title>BBC</title>
    <item><title><![CDATA[Quake &amp; tsunami warning in Japan]]></title><link>https://www.bbc.co.uk/news/a1</link>
    <description>&lt;p&gt;Thousands evacuated &amp;amp; trains stopped.&lt;/p&gt;</description><pubDate>Wed, 16 Dec 2026 10:00:00 GMT</pubDate></item>
    <item><title>No link here</title></item></channel></rss>`;
  const a = parseFeed(rss);
  assert.equal(a.length, 1);
  assert.equal(a[0].title, "Quake & tsunami warning in Japan");
  assert.equal(a[0].summary, "Thousands evacuated & trains stopped.");
  assert.equal(a[0].published, Date.parse("2026-12-16T10:00:00Z"));
  const rdf = `<rdf:RDF><item rdf:about="https://www.dw.com/en/x"><title>EU leaders agree on budget</title>
    <link>https://www.dw.com/en/x</link><dc:date>2026-12-16T09:30:00Z</dc:date></item></rdf:RDF>`;
  assert.equal(parseFeed(rdf)[0].link, "https://www.dw.com/en/x");
  assert.equal(parseFeed(rdf)[0].published, Date.parse("2026-12-16T09:30:00Z"));
  const atom = `<feed><entry><title type="html">Nvidia&#8217;s new chip</title><link rel="alternate" href="https://www.theverge.com/a?b=1&amp;c=2"/>
    <updated>2026-12-16T08:00:00-05:00</updated><summary>Short.</summary></entry></feed>`;
  assert.equal(parseFeed(atom)[0].title, "Nvidia’s new chip");
  assert.equal(parseFeed(atom)[0].link, "https://www.theverge.com/a?b=1&c=2");
  assert.equal(cleanText("<b>Vlada</b>&nbsp;sprejela"), "Vlada sprejela");
  assert.equal(parseFeed("not xml").length, 0);

  const g = tidy("reuters", { title: "ECB cuts rates again - Reuters", link: "https://news.google.com/x", summary: "ECB cuts rates again Reuters", published: 1 });
  assert.equal(g.title, "ECB cuts rates again");
  assert.equal(g.summary, "");
  assert.equal(tidy("bbc", { title: "A", link: "https://x", summary: "A more", published: 1 }).summary, "more");
  assert.ok(skipLink("24ur", "https://www.24ur.com/popin/zvezde/x.html"));
  assert.ok(!skipLink("24ur", "https://www.24ur.com/novice/slovenija/x.html"));

  const war = judge("bbc", "Russian missile strike kills 12 in Kyiv", "");
  assert.equal(war.topic, "war");
  assert.equal(war.level, 4);
  assert.ok(!war.soft);
  const ecb = judge("reuters", "ECB cuts interest rates for the third time", "");
  assert.equal(ecb.topic, "economy");
  assert.equal(ecb.region, "europe");
  assert.ok(ecb.level >= 3);
  // Whole words: "deadline" is not "dead", "natovor" is not NATO, "trade deal" is not a shopping deal.
  const deal = judge("bbc", "Deadline looms for EU trade deal with US", "");
  assert.ok(!deal.soft);
  assert.ok(!deal.reasons.some((r) => r.startsWith("severe")));
  const tovor = judge("24ur", "Natovor tovornjaka na Karavankah povzročil zastoje", "");
  assert.notEqual(tovor.topic, "war");
  assert.equal(tovor.region, "slovenia");
  assert.ok(judge("verge", "The best Black Friday deals on iPhone 17", "").soft);
  assert.ok(judge("24ur", "Zvezdnica pokazala nosečniški trebušček", "").soft);
  assert.ok(!judge("nyt", "San Francisco coupon fraud ring busted", "").soft);
  assert.equal(judge("rtv", "Potres magnitude 5,1 stresel Hrvaško", "").level, 4);
  assert.equal(judge("rtv", "Vlada sprejela proračun", "", "https://www.rtvslo.si/feeds/01.xml").region, "slovenia");
  const sport = judge("bbc", "Lakers beat Celtics in NBA thriller", "");
  assert.equal(sport.topic, "sport");
  assert.equal(sport.level, 1);

  assert.ok(sameStory(signature("Russia launches massive missile attack on Kyiv overnight"), signature("Massive Russian missile attack on Kyiv overnight, officials say")));
  assert.ok(!sameStory(signature("ECB cuts rates"), signature("Fed cuts rates")));

  const prefs = cleanNewsPrefs({ boost: "BMW, ECB", hide: ["Trump"], minLevel: 9, alert: 5, sourcesOff: ["bbc", "nope"], topicsOff: ["sport"] });
  assert.deepEqual(prefs.boost, ["BMW", "ECB"]);
  assert.equal(prefs.minLevel, DEFAULT_PREFS.minLevel);
  assert.equal(prefs.alert, 5);
  assert.deepEqual(prefs.sourcesOff, ["bbc"]);
  assert.equal(cleanNewsPrefs({ alert: 3 }).alert, 0);
  assert.deepEqual(personal(2, "BMW recalls 100,000 cars", prefs), { level: 3, hidden: false, boosted: true });
  assert.equal(personal(4, "ECB raises rates", prefs).level, 4);
  assert.ok(personal(3, "Trump speaks", prefs).hidden);

  const row = (id: string, source: NewsRow["source"], title: string, level: number, extra: Partial<NewsRow> = {}): NewsRow => ({
    id, source, title, summary: "", link: `https://x/${id}`, published: 1000 + Number(id.slice(1)), seen: 1000,
    topic: "war", region: "world", level, soft: false, reasons: ["rule"], aiLevel: null, aiTopic: null, aiSoft: null, aiWhy: null, ...extra,
  });
  const rows = [
    row("a1", "reuters", "Massive Russian missile attack hits Kyiv overnight", 3),
    row("a2", "ap", "Massive Russian missile attack hits Kyiv overnight, officials say", 3),
    row("a3", "dw", "Russian missile attack hits Kyiv overnight", 2),
    row("a4", "bbc", "Celebrity wedding", 1, { aiSoft: true }),
    row("a5", "verge", "Phone review", 1, { soft: true }),
    row("a6", "nyt", "Trump meets Xi", 3, { topic: "politics", aiLevel: 4, aiWhy: "Trade talks" }),
    row("a7", "rtv", "Liga prvakov: Olimpija izgubila", 2, { topic: "sport" }),
  ];
  const all = buildStories(rows, DEFAULT_PREFS);
  assert.equal(all.length, 3);
  const kyiv = all.find((s) => /Kyiv/.test(s.title))!;
  assert.equal(kyiv.level, 4); // three outlets lift it a level
  assert.deepEqual([kyiv.source, ...kyiv.also.map((x) => x.source)].sort(), ["ap", "dw", "reuters"]);
  assert.ok(kyiv.reasons.includes("3 outlets +1"));
  const trump = all.find((s) => s.id === "a6")!;
  assert.equal(trump.level, 4);
  assert.ok(trump.ai);
  assert.equal(trump.why, "Trade talks");
  assert.equal(trump.ruleLevel, 3);
  assert.equal(trump.aiLevel, 4);
  // "May move": by keyword, at most three, none for minor stories.
  assert.deepEqual(moversFor("ECB raises rates as oil jumps; gold steady, Nvidia and Tesla fall"), ["BZ=F", "GC=F", "EURUSD=X"]);
  assert.deepEqual(moversFor("BMW recalls 100,000 cars"), ["BMW.DE"]);
  assert.deepEqual(moversFor("Olimpija wins the derby"), []);
  assert.deepEqual(moversFor("Evropska komisija predlagala nova pravila"), []);
  assert.deepEqual(moversFor("Tečaj evra je padel"), ["EURUSD=X"]);
  assert.deepEqual(all.find((s) => /Olimpija/.test(s.title))?.movers ?? [], []);
  const mine = buildStories(rows, prefs); // no BBC, no sport, no Trump
  assert.deepEqual(mine.map((s) => s.title.includes("Kyiv")), [true]);
  const noDw = buildStories(rows, cleanNewsPrefs({ sourcesOff: ["dw"] }));
  assert.equal(noDw.find((s) => /Kyiv/.test(s.title))!.level, 3); // two outlets: no lift

  // News tab filters.
  const known = { topics: ["war", "politics", "economy", "sport"], regions: ["slovenia", "europe", "world"], sources: ["rtv", "bbc", "dw"] };
  assert.deepEqual(cleanFilters(null, known), DEFAULT_FILTERS);
  assert.deepEqual(
    cleanFilters({ min: 3, topic: "war", region: "mars", source: "dw", hours: 72, sort: "new", tidy: false, view: "saved" }, known),
    { min: 3, topic: "war", region: "all", source: "dw", hours: 72, sort: "new", tidy: false, view: "all" },
  );
  assert.equal(cleanFilters({ min: 9, hours: 5 }, known).min, null);
  assert.equal(cleanFilters({ min: 9, hours: 5 }, known).hours, 24);
  assert.equal(narrowed(DEFAULT_FILTERS, 2), false);
  assert.equal(narrowed({ ...DEFAULT_FILTERS, min: 2 }, 2), false); // the settings' level is the default
  assert.equal(narrowed({ ...DEFAULT_FILTERS, min: 3 }, 2), true);
  assert.equal(narrowed({ ...DEFAULT_FILTERS, region: "europe" }, 2), true);
  assert.deepEqual(searchWords("  Kyiv  ŠKODA "), ["kyiv", "skoda"]);
  assert.deepEqual(remember(["a", "b", "c"], ["b", "d"], 3), ["c", "b", "d"]);
  const nowT = Date.parse("2026-01-10T12:00:00Z");
  const st = (over: Partial<Story>): Story => ({
    id: "x", title: "Storm hits coast", summary: "", link: "https://e.x/1", source: "rtv", published: nowT - 3600e3, seen: nowT - 3600e3,
    topic: "climate", region: "slovenia", level: 3, why: null, reasons: [], ai: false, ruleLevel: 3, aiLevel: null, boosted: false, also: [], movers: [], ...over,
  });
  const c0: FilterContext = { now: nowT, since: nowT - 2 * 3600e3, hidden: new Set(), words: [], sourceName: (id) => (id === "dw" ? "Deutsche Welle" : id) };
  const f0 = DEFAULT_FILTERS;
  assert.ok(passes(st({}), f0, 2, c0));
  assert.ok(!passes(st({ published: nowT - 30 * 3600e3 }), f0, 2, c0)); // older than 24 h
  assert.ok(!passes(st({ level: 2 }), f0, 3, c0));
  assert.ok(passes(st({ level: 2 }), f0, 3, c0, "level")); // the level chips count without the level
  assert.ok(!passes(st({ level: 1 }), f0, 1, c0)); // "Hide irrelevant" drops level 1
  assert.ok(passes(st({ level: 1 }), { ...f0, tidy: false }, 1, c0));
  assert.ok(!passes(st({ reasons: ["irrelevant −2"] }), f0, 2, c0));
  assert.ok(!passes(st({}), { ...f0, region: "europe" }, 2, c0));
  assert.ok(passes(st({}), { ...f0, region: "europe" }, 2, c0, "region"));
  // An outlet filter matches any outlet that carried the story; search also looks at outlet names.
  const merged = st({ also: [{ source: "dw", link: "https://e.x/2", id: "y" }] });
  assert.ok(passes(merged, { ...f0, source: "dw" }, 2, c0));
  assert.ok(passes(merged, f0, 2, { ...c0, words: ["storm", "welle"] }));
  assert.ok(!passes(merged, f0, 2, { ...c0, words: ["storm", "flood"] }));
  // Hidden by any outlet's id; "New" = first read after the last visit.
  assert.ok(!passes(merged, f0, 2, { ...c0, hidden: new Set(["y"]) }));
  assert.ok(inSet(new Set(["y"]), merged));
  assert.ok(isNew(st({}), c0.since));
  assert.ok(!isNew(st({ seen: nowT - 3 * 3600e3 }), c0.since));
  assert.ok(!isNew(st({}), null)); // first visit: nothing is marked
  assert.ok(!passes(st({ seen: nowT - 3 * 3600e3 }), { ...f0, view: "new" }, 2, c0));
}
console.log("Novice: OK");
{
  // Work month: each day with a "work" event counts as 8 h (or the user's day length), days can be changed.
  const ev = (start: string, end: string | null, kind = "work", allDay = false) => ({ start, end, allDay, kind: kind as never });
  const now = new Date("2026-12-20T12:00:00Z");
  const events = [
    ev("2026-12-02T15:00:00Z", "2026-12-02T20:00:00Z"), // 16–21 local
    ev("2026-12-02T18:00:00Z", "2026-12-02T21:00:00Z"), // same day: still one day
    ev("2026-12-10T07:00:00Z", "2026-12-10T15:00:00Z"),
    ev("2026-12-20T10:00:00Z", "2026-12-20T14:00:00Z"), // started before now: done
    ev("2026-12-28T08:00:00Z", "2026-12-28T12:00:00Z"), // planned
    ev("2026-12-31T23:30:00Z", "2027-01-01T03:00:00Z"), // starts 1 Jan local: other month
    ev("2026-12-15T08:00:00Z", "2026-12-15T10:00:00Z", "lecture"),
    ev("2026-12-24", "2026-12-25", "work", true), // all-day work day, still to come
  ];
  const w = workMonth(events, "2026-12", now);
  assert.deepEqual(
    w.days.map((d) => [d.day, d.hours, d.planned]),
    [
      ["2026-12-02", 8, false],
      ["2026-12-10", 8, false],
      ["2026-12-20", 8, false],
      ["2026-12-24", 8, true],
      ["2026-12-28", 8, true],
    ],
  );
  assert.equal(w.totalDays, 5);
  assert.equal(w.totalHours, 40);
  assert.equal(w.doneHours, 24);
  assert.equal(w.plannedHours, 16);
  // 6-hour days; the 10th was 4 h, the 28th not worked after all, and the 5th (no event) added.
  const w2 = workMonth(events, "2026-12", now, { dayHours: 6, overrides: { "2026-12-10": 4, "2026-12-28": 0, "2026-12-05": 7.5, "2026-11-30": 3 } });
  assert.deepEqual(
    w2.days.map((d) => [d.day, d.hours, Boolean(d.changed)]),
    [
      ["2026-12-02", 6, false],
      ["2026-12-05", 7.5, true],
      ["2026-12-10", 4, true],
      ["2026-12-20", 6, false],
      ["2026-12-24", 6, false],
    ],
  );
  assert.equal(w2.totalHours, 29.5);
  assert.equal(w2.plannedHours, 6);
  // A work day later today is still planned.
  assert.equal(workMonth([ev("2026-12-20T16:00:00Z", "2026-12-20T20:00:00Z")], "2026-12", now).plannedHours, 8);
  assert.deepEqual(
    ["Delo", "Študentsko delo Mercator", "Služba", "Shift 2", "Seminarsko delo", "Homework", "Delovni sestanek"].map((t) => WORK_RE.test(t)),
    [true, true, true, true, false, false, false],
  );
}
console.log("Delo: OK");
{
  // SPIN: call-outs in English, Ljubljana times, distance filter; major events placed by their municipality.
  const fx = (f: string) => JSON.parse(readFileSync(new URL(`./fixtures/${f}`, import.meta.url), "utf8"));
  assert.equal(new Date(ljTime("2026-12-20T13:46:05")).toISOString(), "2026-12-20T12:46:05.000Z");
  assert.equal(new Date(ljTime("2026-07-01T08:00:00.123")).toISOString(), "2026-07-01T06:00:00.000Z");
  const inc = parseIncidents(fx("spin-lokacija.json"));
  assert.equal(inc.length, 5); // the one without a position is skipped
  assert.deepEqual(
    inc.map((i) => [i.place, i.type, i.what]),
    [
      ["Kranj", "Fire", "Fire"],
      ["Bled", "Fire", "Building fire"],
      ["Bohinj", "Technical help", "Fallen tree"],
      ["Bohinj", "Technical help", "Flooding"],
      ["Maribor", "Road accident", "Road accident"],
    ],
  );
  assert.equal(inc[0].text, null);
  assert.ok(inc[1].text?.startsWith("Ob 11.38"));
  const major = parseMajor(fx("spin-vecji.json"));
  assert.deepEqual(
    major.map((m) => [m.place, m.what, m.calls]),
    [
      ["Bled", "Strong wind", 1],
      ["Bohinj", "Strong wind", 6],
      ["Bohinj", "Floods", 2],
      ["Piran", "Strong wind", 1],
    ],
  );
  assert.deepEqual(parseIncidents({}), []);
  assert.deepEqual(parseMajor(null), []);
  // Near Kranj, 35 km: Kranj, Bled, Bohinj (x2); not Maribor. Major: Bohinj first (most calls), Bled; not Piran.
  const near = nearSpin({ incidents: inc, major }, [46.24, 14.36], 35, 0);
  assert.deepEqual(near.incidents.map((i) => i.place), ["Kranj", "Bled", "Bohinj", "Bohinj"]);
  assert.ok(near.incidents.every((i) => i.km <= 35));
  assert.equal(nearSpin({ incidents: inc, major }, [46.24, 14.36], 20, 0).incidents.length, 1);
  assert.deepEqual(near.major.map((m) => [m.place, m.what]), [["Bohinj", "Strong wind"], ["Bohinj", "Floods"], ["Bled", "Strong wind"]]);
  // Older than "since" is left out.
  assert.equal(nearSpin({ incidents: inc, major }, [46.24, 14.36], 35, ljTime("2026-12-20T11:00:00")).incidents.length, 2);
}
console.log("SPIN: OK");
{
  // Place names for the briefing: the village or town, not the street or the county.
  assert.equal(placeFromReverse({ name: "Glavna cesta", address: { road: "Glavna cesta", village: "Vas", municipality: "Občina", county: "Regija" } }), "Vas");
  assert.equal(placeFromReverse({ address: { city: "Ljubljana", suburb: "Bežigrad" } }), "Ljubljana");
  assert.equal(placeFromReverse({ address: { hamlet: "Zaselek", municipality: "Občina" } }), "Zaselek");
  assert.equal(placeFromReverse({ name: "Mesto" }), "Mesto");
  assert.equal(placeFromReverse({ error: "Unable to geocode" }), null);
  assert.equal(placeFromReverse(null), null);
}
console.log("Kraj: OK");
{
  // Garage: amounts as written in Slovenian and German ads.
  assert.equal(amount("7.900"), 7900);
  assert.equal(amount("7 900"), 7900);
  assert.equal(amount("12.345,00"), 12345);
  assert.equal(amount("7,900"), 7900);
  assert.equal(amount("150.000"), 150000);
  // Typed in a form: money and km with thousands marks; decimals for consumption and fuel prices.
  assert.equal(typedNumber("8.900"), 8900);
  assert.equal(typedNumber("187 500"), 187500);
  assert.equal(typedNumber("1.995"), 1995);
  assert.equal(typedNumber("7990"), 7990);
  assert.equal(typedNumber(""), null);
  assert.ok(Number.isNaN(typedNumber("abc")));
  assert.equal(typedNumber("6,5", false), 6.5);
  assert.equal(typedNumber("1.523", false), 1.523);
  // Pasted ad text: the price named "Cena", not the monthly rate; km not "/100 km" or "km/h"; kW; fuel from 320d.
  const ad = parseAdText(`BMW serija 3 320d Touring
Letnik: 2011
Prevoženi km: 187.500 km
Moč: 135 kW (184 KM)
Poraba 5,4 l/100 km, max 230 km/h
Financiranje od 149 € / mesec
Cena: 7.990 €
Lokacija: Kranj`);
  assert.deepEqual(
    [ad.title, ad.price, ad.year, ad.km, ad.powerKw, ad.fuel, ad.location],
    ["BMW serija 3 320d Touring", 7990, 2011, 187500, 135, "diesel", "Kranj"],
  );
  // Year and km next to each other are two numbers.
  assert.equal(parseAdText("Mazda MX-5 1.8\n2008 150.000 km\n9 500 EUR").km, 150000);
  assert.equal(parseAdText("Honda Civic Type R, EZ 03/2018, 59.000 km, 235 kW, Benzin, 31.900 €").year, 2018);
  // "Električni pomik stekel" is electric windows, not an electric car.
  assert.equal(findFuel("Oprema: električni pomik stekel, klima\nGorivo: bencinski motor"), "petrol");
  assert.equal(findFuel("Gorivo: Elektro"), "electric");
  // An ad page with schema.org data.
  const page = `<html><head><title>Mercedes C 220 CDI - Avto.net</title><meta property="og:image" content="https://img.example/1.jpg">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"Car","name":"Mercedes-Benz C 220 CDI Avantgarde",
"offers":{"@type":"Offer","price":"8450","priceCurrency":"EUR"},"mileageFromOdometer":{"@type":"QuantitativeValue","value":"210000","unitCode":"KMT"},
"vehicleModelDate":"2010","fuelType":"Diesel","vehicleEngine":{"enginePower":{"value":"125","unitCode":"KWT"}}}</script></head><body>x</body></html>`;
  const pg = parseAdHtml(page);
  assert.deepEqual(
    [pg.title, pg.price, pg.km, pg.year, pg.fuel, pg.powerKw, pg.image],
    ["Mercedes-Benz C 220 CDI Avantgarde", 8450, 210000, 2010, "diesel", 125, "https://img.example/1.jpg"],
  );
  // Without structured data: the title (site name dropped) and the text.
  const bare = parseAdHtml(`<html><head><meta property="og:title" content="Honda Accord 2.2 i-DTEC | mobile.de"></head>
<body><div>Erstzulassung 06/2014</div><div>Kilometerstand 165.000 km</div><div>Preis 9.990 €</div></body></html>`);
  assert.deepEqual([bare.title, bare.price, bare.year, bare.km], ["Honda Accord 2.2 i-DTEC", 9990, 2014, 165000]);
  // AI values are kept only when the number is really in the text.
  assert.deepEqual(trustAi({ price: 7990, km: 999999, year: "2011", fuel: "diesel", powerKw: 135 }, "Cena 7.990 € letnik 2011"), {
    price: 7990,
    year: 2011,
    fuel: "diesel",
    powerKw: 135,
  });
  // Road-use charge by engine size (rate per day × 365).
  assert.equal(roadCharge(1995, "diesel"), 153);
  assert.equal(roadCharge(1300, "petrol"), 62);
  assert.equal(roadCharge(null, "petrol"), null);
  assert.equal(roadCharge(2000, "electric"), null);
  // Cost of owning: 12 000 km × 6 l/100 km × 1.669 € = 1 201.68; + 153 + 117.50 + 600 + 500 + 60 + 10 % of 8 000.
  const cost = ownershipCost({ price: 8000, kmYear: 12000, consumption: 6, fuel: "diesel", fuelPrice: 1.669, cc: 1995, insurance: 600, maintenance: 500, fees: 60, depreciation: 10 });
  assert.equal(cost.year, 3432.18);
  assert.equal(cost.month, 286.02);
  assert.equal(cost.perKm, 0.286);
  assert.equal(cost.missing.length, 0);
  const half = ownershipCost({ price: null, kmYear: 10000, consumption: null, fuel: "petrol", fuelPrice: 1.523, cc: null, insurance: null, maintenance: null, fees: null, depreciation: 10 });
  assert.equal(half.year, 117.5);
  assert.deepEqual(half.missing, ["Fuel", "Road-use charge", "Insurance", "Service, tyres, repairs", "Inspection and registration", "Loss of value"]);
  // Price history: the last change.
  assert.deepEqual(
    lastChange([
      { at: "2026-12-01", price: 8300 },
      { at: "2026-12-10", price: 8300 },
      { at: "2026-12-15", price: 7900 },
    ]),
    { from: 8300, to: 7900, diff: -400, at: "2026-12-15" },
  );
  assert.equal(lastChange([{ at: "2026-12-01", price: 8300 }]), null);
  assert.deepEqual(
    modelStats([{ price: 7000, status: "active" }, { price: 9000, status: "active" }, { price: 5000, status: "sold" }, { price: null, status: "active" }], 8000),
    { count: 2, avg: 8000, min: 7000, underTarget: 1, vsTarget: 0 },
  );
  // Service due: date within 30 days, or within 1 000 km.
  assert.equal(serviceDue({ next_day: "2027-01-10", next_km: null }, "2026-12-20", null), true);
  assert.equal(serviceDue({ next_day: "2027-03-10", next_km: null }, "2026-12-20", null), false);
  assert.equal(serviceDue({ next_day: null, next_km: 200000 }, "2026-12-20", 199200), true);
  assert.equal(serviceDue({ next_day: null, next_km: 200000 }, "2026-12-20", 190000), false);
}
console.log("Garaža: OK");
{
  // Kitchen: a recipe page with schema.org data (HowToSection groups, ISO times, entities).
  const page = `<html><head><meta property="og:image" content="https://img.example/r.jpg"><script type="application/ld+json">
{"@context":"https://schema.org","@graph":[{"@type":"WebPage","name":"x"},{"@type":["Recipe"],"name":"Pi&scaron;&#269;anec s curryjem",
"recipeYield":["4","4 porcije"],"prepTime":"PT15M","cookTime":"PT30M",
"recipeIngredient":["500 g pi&#353;&#269;an&#269;jih prsi","1 &lt;b&gt;&#269;ebula&lt;/b&gt;","2 &#382;lici curryja"],
"recipeInstructions":[{"@type":"HowToSection","name":"Priprava","itemListElement":[{"@type":"HowToStep","text":"Nare&#382;i meso."},{"@type":"HowToStep","text":"Prepra&#382;i &#269;ebulo."}]}]}]}
</script></head></html>`;
  const r = parseRecipeHtml(page);
  assert.equal(r.title, "Piščanec s curryjem");
  assert.deepEqual([r.servings, r.minutes, r.image], [4, 45, "https://img.example/r.jpg"]);
  assert.deepEqual(r.ingredients, ["500 g piščančjih prsi", "1 čebula", "2 žlici curryja"]);
  assert.deepEqual(r.steps, ["Nareži meso.", "Prepraži čebulo."]);
  assert.equal(isoMinutes("PT1H30M"), 90);
  assert.equal(isoMinutes("P0DT0H20M"), 20);
  assert.equal(isoMinutes("20 min"), null);
  assert.equal(servingsOf("Serves 6"), 6);
  // A page without recipe data: just the title.
  assert.deepEqual(parseRecipeHtml("<title>Moja juha</title>").title, "Moja juha");
  // Pasted text with headings.
  const t = parseRecipeText(`Palačinke

Za 4 osebe, 20 min
Sestavine:
- 2 jajci
- 250 ml mleka
- 120 g moke
- ščepec soli
Postopek:
1. Zmešaj vse sestavine.
2. Peci na vroči ponvi.`);
  assert.deepEqual([t.title, t.servings, t.minutes], ["Palačinke", 4, 20]);
  assert.deepEqual(t.ingredients, ["2 jajci", "250 ml mleka", "120 g moke", "ščepec soli"]);
  assert.deepEqual(t.steps, ["Zmešaj vse sestavine.", "Peci na vroči ponvi."]);
  // Quantities and scaling.
  assert.deepEqual(splitQty("200 g moke"), { qty: "200 g", name: "moke" });
  assert.deepEqual(splitQty("200g moke"), { qty: "200 g", name: "moke" });
  assert.deepEqual(splitQty("2-3 stroki česna"), { qty: "2-3 stroki", name: "česna" });
  assert.deepEqual(splitQty("1 lb ground beef"), { qty: "1 lb", name: "ground beef" });
  assert.deepEqual(splitQty("sol in poper"), { qty: "", name: "sol in poper" });
  assert.equal(scaleLine("200 g moke", 1.5), "300 g moke");
  assert.equal(scaleLine("1 čebula", 0.5), "½ čebula");
  assert.equal(scaleLine("3 jajca", 1.5), "4½ jajca");
  assert.equal(scaleLine("ščepec soli", 2), "ščepec soli");
  // Aisles.
  assert.equal(aisleOf("500 g piščančjih prsi"), "meat");
  assert.equal(aisleOf("1 l mleka"), "dairy");
  assert.equal(aisleOf("100 g ribanega sira"), "dairy");
  assert.equal(aisleOf("Paradižnik"), "produce");
  assert.equal(aisleOf("a bunch of coriander"), "produce");
  assert.equal(aisleOf("spaghetti"), "pantry");
  assert.equal(aisleOf("kisla smetana"), "dairy");
  assert.equal(aisleOf("toaletni papir"), "household");
  assert.equal(aisleOf("pivo"), "drinks");
  assert.equal(aisleOf("baterije"), "other");
  // Recipes name things in the genitive: "300 g moke", "2 stroka česna", "50 g masla".
  assert.deepEqual(["300 g moke", "2 stroka česna", "50 g masla", "ščepec popra", "1 dl vode", "100 g skute"].map(aisleOf), ["pantry", "produce", "dairy", "pantry", "drinks", "dairy"]);
  // Same item on a list; several items in one line.
  assert.equal(itemKey("200 g Moke"), itemKey("moka"));
  assert.notEqual(itemKey("mleko"), itemKey("moka"));
  assert.equal(itemKey("6 jajc"), itemKey("3 jajci"));
  assert.equal(itemKey("375 ml mleka"), itemKey("mleko"));
  assert.equal(itemKey("2 eggs"), itemKey("egg"));
  assert.equal(itemKey("tomatoes"), itemKey("Tomato"));
  assert.equal(itemKey("banane"), itemKey("banana"));
  assert.deepEqual(splitItems("milk, 6 eggs; bread\n- butter"), ["milk", "6 eggs", "bread", "butter"]);
  // Foods the user doesn't eat, with Slovenian endings.
  assert.deepEqual(
    avoidedIn(["2 jabolki", "1 dl rdečega vina", "sol"], "apples, jabolka, rdeče vino, red wine").map((a) => a.food),
    ["apples", "jabolka", "rdeče vino", "red wine"],
  );
  assert.deepEqual(avoidedIn(["2 apples, peeled", "a splash of red wine"], "apple, red wine").map((a) => a.food), ["apple", "red wine"]);
  assert.deepEqual(avoidedIn(["shredded cheese", "white wine"], "red wine"), []);
}
{
  // Week plan: days, cost per serving and per week, the week's ingredients added up, filling free dinners.
  assert.equal(mondayOf("2026-12-20"), "2026-12-14"); // a Sunday
  assert.equal(mondayOf("2026-12-21"), "2026-12-21");
  assert.deepEqual(weekOf("2026-12-28"), ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]);
  assert.ok(isDay("2026-02-28") && !isDay("2026-02-30") && !isDay("2026-13-01") && !isDay("x"));
  assert.deepEqual(splitQty("1½ dl mleka"), { qty: "1½ dl", name: "mleka" });
  assert.equal(scaleLine("1½ dl mleka", 2), "3 dl mleka");
  assert.equal(perServing({ cost: 6.4, servings: 4 }), 1.6);
  assert.equal(perServing({ cost: null, servings: 4 }), null);
  const recipes = new Map([
    ["a", { cost: 6.4, servings: 4 }],
    ["b", { cost: null, servings: 2 }],
  ]);
  const m = (o: Partial<PlannedMeal>): PlannedMeal => ({ id: "x", day: "2026-12-21", slot: "dinner", kind: "recipe", recipe_id: null, title: "T", servings: null, price: null, ...o });
  const plan = [
    m({ recipe_id: "a", servings: 2 }),
    m({ day: "2026-12-22", slot: "lunch", kind: "leftovers", recipe_id: "a" }),
    m({ day: "2026-12-22", kind: "student", price: 2.5 }),
    m({ day: "2026-12-23", recipe_id: "b", servings: 2 }),
    m({ day: "2026-12-24", kind: "out" }),
  ];
  assert.deepEqual(plan.map((x) => mealCost(x, recipes)), [3.2, 0, 2.5, null, null]);
  assert.deepEqual(weekCost(plan, recipes), { total: 5.7, meals: 5, priced: 3, unknown: 2, perMeal: 1.9 });
  // The same thing from two recipes is added up; grams and kilos, decilitres and litres too; salt starts unticked.
  const ing = weekIngredients([
    { lines: ["200 g moke", "2 jajci", "1 dl mleka", "sol", "2 stroka česna, sesekljana"], factor: 1.5, recipe: "Palačinke" },
    { lines: ["300 g moke", "1 jajce", "1 l mleka", "ščepec soli", "1 kg moke", "1–2 papriki"], factor: 1, recipe: "Kruh" },
  ]);
  assert.deepEqual(
    ing.map((x) => [x.text, x.basic, x.recipes.length]),
    [
      ["1.6 kg moke", false, 2],
      ["4 jajci", false, 2],
      ["1.15 l mleka", false, 2],
      ["sol", true, 2],
      ["3 stroka česna, sesekljana", false, 1],
      ["1–2 papriki", false, 1],
    ],
  );
  // Filling free dinners: favourites and new ones in turn, nothing already planned, nothing avoided,
  // leftovers into the next day's free lunch, only from the given day on.
  const R = (id: string, status: "try" | "tried", rating: number | null, ingredients: string[] = ["pasta"], created_at = "2026-12-01") =>
    ({ id, title: id.toUpperCase(), servings: 2, status, rating, ingredients, created_at });
  const days = weekOf("2026-12-21");
  const filled = fillWeek(
    days,
    "2026-12-23",
    [m({ day: "2026-12-24", recipe_id: "fav2" }), m({ day: "2026-12-26", slot: "lunch", kind: "student" })],
    [R("fav", "tried", 5), R("fav2", "tried", 4), R("new1", "try", null), R("new2", "try", null, ["pasta"], "2026-12-05"), R("meh", "tried", 2), R("apple", "try", null, ["2 jabolki"], "2026-11-01")],
    "apples",
  );
  assert.deepEqual(
    filled.map((x) => [x.day, x.slot, x.kind, x.recipe_id, x.servings]),
    [
      ["2026-12-23", "dinner", "recipe", "fav", 2],
      ["2026-12-24", "lunch", "leftovers", "fav", 1],
      ["2026-12-25", "dinner", "recipe", "new1", 1],
      ["2026-12-26", "dinner", "recipe", "new2", 2],
      ["2026-12-27", "lunch", "leftovers", "new2", 1],
    ],
  );
}
console.log("Kuhinja: OK");

// Student meals: the restaurant list, hours, menus and "open now", in the site's own markup.
{
  const row = (svc: string, attrs: string, heading: string, addr: string) => `
    <div class="row restaurant-row ${svc}"
         data-lat="${attrs.split("|")[0]}" data-lon="${attrs.split("|")[1]}"
         data-naslov="${attrs.split("|")[2]}"
         data-cena="${attrs.split("|")[3]}" data-doplacilo="${attrs.split("|")[4]}"
         data-posid="${attrs.split("|")[5]}"
         data-detailslink="/sl/restaurant/Details/${attrs.split("|")[5]}"
         data-lokal="${attrs.split("|")[6]}"
         data-city="${attrs.split("|")[7]}"
         data-sort-group="65">
        <div class="col-md-12"  data-distance="" ><h2 class="no-margin color-blue">
          <a href="/sl/restaurant/Details/${attrs.split("|")[5]}">
              ${heading}
          </a></h2>
          <small>
              <i>${addr}</i>
          </small></div></div>`;
  const list =
    row("service-1 service-20 service-21", "46.05244723|14.51096893|Trubarjeva cesta 40|9,00|3,81|1478|ABI FALAFEL|LJUBLJANA", "ABI FALAFEL", "Trubarjeva cesta 40, 1000 Ljubljana") +
    row("service-1 service-8 service-20", "46.23230400|14.36941200|Cesta Bo&#353;tjana Hladnika 7|7,80|2,61|2866|MCDONALD&#39;S RESTAVRACIJA - KRANJ|KRANJ", "McDonald&#39;s restavracija - Kranj", "Cesta Boštjana Hladnika 7, 4000 Kranj") +
    row("service-20", "46.2|14.3|Glavni trg 1|5,19|0,00|77|MENZA|KOPER/CAPODISTRIA", "MENZA PRI ŠTUDENTIH", "") +
    row("service-20", "|14.3|Brez|5,00|1,00|78|BREZ LOKACIJE|KRANJ", "X", "");
  const places = parsePlaces(list);
  assert.equal(places.length, 3, "a row without a position is skipped");
  assert.deepEqual(places[0], {
    id: 1478,
    name: "Abi Falafel",
    address: "Trubarjeva cesta 40, 1000 Ljubljana",
    city: "Ljubljana",
    lat: 46.05244723,
    lon: 14.51096893,
    price: 9,
    supplement: 3.81,
    services: [1, 20, 21],
  });
  assert.equal(places[1].name, "McDonald's restavracija - Kranj");
  assert.equal(places[1].city, "Kranj");
  assert.equal(places[2].name, "Menza pri Študentih");
  assert.equal(places[2].address, "Glavni trg 1", "no <small> line: the street from data-naslov");
  assert.equal(places[2].city, "Koper/Capodistria");
  assert.equal(places[2].supplement, 0);
  assert.equal(niceName("KITAJSKA RESTAVRACIJA AZIJA"), "Kitajska Restavracija Azija");
  assert.equal(niceName("Klubar Gastropub"), "Klubar Gastropub");
  assert.equal(dishName("ČEVAPČIČI, LEPINJA"), "Čevapčiči, lepinja");

  // Distance order, a town, favourites always; towns by size.
  const at: [number, number] = [46.24, 14.36];
  const near = pick(places, { at, city: null, favs: [1478] });
  assert.deepEqual(near.map((p) => p.id), [1478, 2866, 77], "favourite first, then by distance within 30 km (Ljubljana is ~25 km)");
  assert.ok(near[1].km! < 2 && near[0].km! > 20);
  assert.deepEqual(pick(places, { at: null, city: "kranj", favs: [] }).map((p) => p.id), [2866]);
  assert.deepEqual(pick(places, { at: null, city: null, favs: [] }), []);
  assert.deepEqual(cities(places).map((c) => c.name), ["Koper/Capodistria", "Kranj", "Ljubljana"]);
  assert.deepEqual(cleanMealPrefs({ favs: [3, "3", -1, 2.5, 9], card: "yes", city: "  " }), { favs: [3, 9], card: false, city: null });

  // Hours: every day listed, "Med tednom" with "Zaprto", the lower box only, past midnight.
  assert.deepEqual(parseRanges("10:00 - 14:00, 17:00 - 22:00"), [[600, 840], [1020, 1320]]);
  assert.deepEqual(parseRanges("18.00 - 02.00"), [[1080, 1560]]);
  assert.deepEqual(parseRanges("Zaprto"), []);
  assert.equal(parseRanges("po dogovoru"), null);
  const daily = `<h4>Delovni čas</h4></div><div class="row"><div class="col-md-12 text-bold">
      Ponedeljek : <br />  11:00 - 22:00
       <br /> Torek :<br />  11:00 - 22:00
      <br />Sreda : <br />  11:00 - 22:00
      <br />Četrtek : <br />  11:00 - 22:00
      <br />Petek : <br /> 11:00 - 23:00
      <br /><br />Sobota : <br />  11:00 - 01:00
      <br /><br />Nedelja : <br /> Zaprto
    </div></div><div class="col col-md-8" id="menu-list">`;
  const week = parseHours(daily)!;
  assert.deepEqual(week, [[[660, 1320]], [[660, 1320]], [[660, 1320]], [[660, 1320]], [[660, 1380]], [[660, 1500]], []]);
  assert.deepEqual(
    parseHours(`<h4>Delovni čas</h4><div>Med tednom : <br /> 10:00 - 18:00 <br />Sobota : <br /> 10:00 - 18:00<br />Nedelja : <br /> Zaprto</div><div id="menu-list">`),
    [[[600, 1080]], [[600, 1080]], [[600, 1080]], [[600, 1080]], [[600, 1080]], [[600, 1080]], []],
  );
  const box = `<div class="headline"> <h2>Delovni čas</h2> </div> <div class="row">
    <div class="col-md-3 text-right text-bold"> <p>Med tednom :</p> <p>Sobota :</p> <p>Nedelja and Prazniki :</p> </div>
    <div class="col-md-9"> <p> 10:00 - 19:00 </p> <p> 15:00 - 19:00 </p> <p> Zaprto </p> </div> </div>`;
  assert.deepEqual(parseHours(box), [[[600, 1140]], [[600, 1140]], [[600, 1140]], [[600, 1140]], [[600, 1140]], [[900, 1140]], []]);
  assert.equal(parseHours("<p>nothing</p>"), null);

  // Open now, in Slovenian time (CET = UTC+1 in winter, CEST = UTC+2 in summer).
  const t = (iso: string) => openState(week, new Date(iso)).text;
  assert.equal(t("2026-12-21T10:30:00Z"), "Open · until 22:00", "Monday 11:30");
  assert.equal(t("2026-12-21T08:00:00Z"), "Closed · opens 11:00", "Monday 09:00");
  assert.equal(t("2026-12-21T20:30:00Z"), "Closes soon · 22:00", "Monday 21:30");
  assert.equal(t("2026-12-20T09:00:00Z"), "Closed · opens tomorrow 11:00", "closed on Sunday");
  assert.equal(t("2026-12-19T23:30:00Z"), "Open · until 01:00", "Saturday night runs past midnight into Sunday");
  assert.equal(t("2026-12-25T11:00:00Z"), "Closed · opens Mon 11:00", "Christmas and 26 Dec keep Sunday hours (closed), Sunday too");
  assert.equal(t("2026-06-25T10:00:00Z"), "Closed · opens tomorrow 11:00", "Statehood Day (summer time)");
  assert.deepEqual(openState(null, new Date()), { open: null, text: "Hours unknown" });
  assert.ok(isHoliday(2026, 4, 6), "Easter Monday 2026");
  assert.ok(isHoliday(2027, 3, 29), "Easter Monday 2027");
  assert.ok(isHoliday(2026, 2, 8) && !isHoliday(2026, 2, 9));

  // Menu: dish, then soup, salad and dessert; empty lines and stray numbers left out.
  const dish = (n: number, name: string, li: string[], icon: string) => `
    <div class="shadow-wrapper"><div class="bg-light rounded box-shadow shadow-effect-2"><div class="row"><div class="col col-md-8 margin-left-10">
      <p class="text-bold color-blue"><h5><strong class=" color-blue">${n} &nbsp;  ${name}</strong></h5></p>
      <ul class="list-unstyled">${li.map((x, i) => `<li><i class="text-bold color-dark${i ? "" : " icon-food-090"}">${x}</i> &nbsp;&nbsp;</li>`).join("")}</ul>
    </div><div class="col-md-3 pull-right"><img class="pull-right" src="/Images/${icon}" alt="x" title="x" /></div></div></div></div>`;
  const page = `<p>Trubarjeva cesta 40, 1000 Ljubljana (041 640 166)</p><p>Doplačilo : 3,81 EUR</p>${daily}
    ${dish(1, "FALAFEL SENDVI&#268;", ["", "mešana", "jabolko"], "icnvegetarian.png")}
    ${dish(2, "PIŠČANČJI ŠIŠKEBAB, PRILOGA", ["tarhana juha", "solata", "1"], "icnmeat.png")}
    ${dish(3, "PIZZA", ["juha", "solata"], "icnspoon.png")}
    </div><div class="tab-pane" id="information">`;
  const d = parseDetails(page);
  assert.equal(d.phone, "041 640 166");
  assert.deepEqual(d.hours, week);
  assert.deepEqual(d.menu, [
    { name: "Falafel sendvič", soup: null, salad: "mešana", dessert: "jabolko", extra: [], tags: ["Vegetarian"] },
    { name: "Piščančji šiškebab, priloga", soup: "tarhana juha", salad: "solata", dessert: null, extra: [], tags: ["Meat"] },
    { name: "Pizza", soup: null, salad: null, dessert: null, extra: ["juha", "solata"], tags: [] },
  ]);
  assert.equal(d.noMenu, false);
  assert.deepEqual(
    parseMenu(`<div id="menu-list"><div class="shadow-wrapper"><div> Lokal nima vpisanih menijev. </div></div></div><div id="information">`),
    { menu: [], noMenu: true },
  );

  // Foods the user doesn't eat are found in Slovenian menus too.
  assert.deepEqual(avoidedIn(["Falafel sendvič", "Dessert: jabolko"], "apples").map((a) => a.line), ["Dessert: jabolko"]);
  assert.deepEqual(avoidedIn(["kozarec rdečega vina"], "red wine").map((a) => a.food), ["red wine"]);
  assert.deepEqual(avoidedIn(["belo vino"], "red wine"), []);
  assert.deepEqual(avoidedIn(["češnje", "sirup"], "garlic, cheese"), []);
  assert.deepEqual(avoidedIn(["2 stroka česna"], "garlic").length, 1);
  assert.deepEqual(avoidedIn(["ribana skuta"], "fish"), []);
  assert.deepEqual(avoidedIn(["Ribji file na žaru"], "fish").length, 1);
  assert.deepEqual(avoidedIn(["Rižota z gobami"], "mushrooms").length, 1);

  assert.equal(fmtKm(0.34), "350 m");
  assert.equal(fmtKm(0.01), "50 m");
  assert.equal(fmtKm(0.98), "1.0 km");
  assert.equal(fmtKm(2.345), "2.3 km");
  assert.equal(fmtKm(14.6), "15 km");
  assert.equal(eur(3.81), "3.81 €");
  assert.equal(eur(0), "Free");
}
console.log("Študentski boni: OK");

// Študij: courses from the timetable, exams from the calendar, countdowns, the average and reminders.
{
  assert.equal(courseFromEvent("Teorije organizacije (e-P-) UNI-redni"), "Teorije organizacije");
  assert.equal(courseFromEvent("Organizacijsko vedenje - vaje"), "Organizacijsko vedenje");
  assert.equal(courseFromEvent("Management informacijskih sistemov (V-2)"), "Management informacijskih sistemov");
  assert.equal(courseFromEvent("Statistika", "lecture"), "Statistika");
  assert.equal(courseFromEvent("Kava z Majo", "personal"), null);
  assert.equal(courseFromEvent("Kolokvij (P-)"), null, "an exam slot is not a course");

  assert.equal(examKind("1. kolokvij PIS"), "midterm");
  assert.equal(examKind("Vmesno preverjanje znanja"), "midterm");
  assert.equal(examKind("Izpit - Teorije organizacije"), "exam");
  assert.equal(examKind("Ustni izpit"), "exam");
  assert.equal(examKind("Zagovor seminarske naloge"), "handin");
  assert.equal(examKind("Oddaja poročila"), "handin");
  assert.equal(examKind("Teorije organizacije (P-)"), null);
  assert.equal(examKind("Testiranje aplikacije"), null);

  const cs = [
    { id: "pis", name: "Projektiranje informacijskih sistemov", short: "PIS" },
    { id: "to", name: "Teorije organizacije", short: null },
    { id: "st", name: "Statistika", short: null },
  ];
  assert.equal(matchCourse("1. kolokvij PIS", cs), "pis");
  assert.equal(matchCourse("Izpit Teorije organizacije", cs), "to");
  assert.equal(matchCourse("Izpit iz teorij organizacije", cs), "to", "Slovenian endings");
  assert.equal(matchCourse("Kolokvij TO", cs), "to", "initials of a course without a short code");
  assert.equal(matchCourse("Kolokvij iz statistike", cs), "st");
  assert.equal(matchCourse("Kolokvij APIS", cs), null, "a code inside another word doesn't count");
  assert.equal(matchCourse("Izpit", cs), null);

  assert.equal(daysUntil("2027-01-08", "2026-12-20"), 19);
  assert.equal(daysUntil("2026-03-30", "2026-03-28"), 2, "across the summer-time change");
  assert.equal(shortDate("2027-01-08"), "Fri 8 Jan");
  assert.equal(countdown("2026-12-20", "2026-12-20", "10:00"), "Today 10:00");
  assert.equal(countdown("2026-12-21", "2026-12-20"), "Tomorrow");
  assert.equal(countdown("2026-12-25", "2026-12-20"), "In 5 days");
  assert.equal(countdown("2027-02-01", "2026-12-20"), "In 6 weeks");
  assert.equal(countdown("2026-12-18", "2026-12-20"), "2 days ago");
  assert.equal(urgency("2026-12-21", "2026-12-20"), "now");
  assert.equal(urgency("2026-12-26", "2026-12-20"), "soon");
  assert.equal(urgency("2027-01-26", "2026-12-20"), "later");

  assert.equal(average([{ status: "active", grade: null, ects: 6 }]), null);
  assert.deepEqual(
    average([
      { status: "passed", grade: 10, ects: 6 },
      { status: "passed", grade: 8, ects: 3 },
      { status: "passed", grade: 5, ects: 6 },
      { status: "active", grade: 9, ects: 6 },
    ]),
    { count: 2, plain: 9, weighted: 9.33, ects: 9, missingEcts: 0 },
  );
  assert.deepEqual(average([{ status: "passed", grade: 9, ects: null }, { status: "passed", grade: 7, ects: 6 }]), {
    count: 2,
    plain: 8,
    weighted: null,
    ects: 6,
    missingEcts: 1,
  });

  assert.equal(reminderToday("2026-12-27", "2026-12-20", [7, 1]), 7);
  assert.equal(reminderToday("2026-12-21", "2026-12-20", [7, 1]), 1);
  assert.equal(reminderToday("2026-12-23", "2026-12-20", [7, 1]), null);
  assert.equal(reminderToday("2026-12-23", "2026-12-20", [3]), 3);
  assert.deepEqual(cleanStudyPrefs(null), { remind: [7, 1], ignored: [] });
  assert.deepEqual(cleanStudyPrefs({ remind: [1, 99, "7"], ignored: ["cal:x", 5] }), { remind: [7, 1], ignored: ["cal:x"] });
  assert.deepEqual(cleanStudyPrefs({ remind: [] }).remind, [], "reminders can be turned off");

  assert.equal(examLabel({ title: "Kolokvij 1" }, { name: "Projektiranje informacijskih sistemov", short: "PIS" }), "Kolokvij 1 · PIS");
  assert.equal(examLabel({ title: "Kolokvij PIS" }, { name: "x", short: "PIS" }), "Kolokvij PIS");
  assert.equal(examLabel({ title: "Izpit" }, { name: "Teorije organizacije", short: null }), "Izpit · TO");
  assert.equal(examLabel({ title: "Izpit" }, null), "Izpit");
  assert.equal(examLabel({ title: "Izpit - Teorije organizacije" }, { name: "Teorije organizacije", short: "TO" }), "Izpit - Teorije organizacije");
}
{
  // P-, eP-, V- and eV- are forms of one course, however the timetable spells them.
  const forms = [
    "Teorije organizacije (e-P-) UNI-redni",
    "Teorije organizacije (P-) UNI-redni, VS-redni",
    "Teorije organizacije (eV-)",
    "Teorije organizacije (e-V-2)",
    "Teorije organizacije (eP)",
    "Teorije organizacije (RV-1)",
    "Teorije organizacije - e-vaje",
    "eP - Teorije organizacije",
    // Prefixes and loose spellings, anywhere in the title: all ignored.
    "e-P- Teorije organizacije",
    "e-P-Teorije organizacije",
    "P-1 Teorije organizacije",
    "Teorije organizacije e-V-",
    "Teorije organizacije eV-2 UNI-redni",
    "Teorije organizacije - P",
    "Teorije organizacije [V-1]",
    "eP Teorije organizacije",
    "Teorije organizacije (P-) skupina 2",
  ];
  for (const t of forms) assert.equal(courseFromEvent(t), "Teorije organizacije", t);
  assert.deepEqual(forms.slice(0, 4).map((t) => courseOf(t)!.code), ["eP", "P", "V", "V"]);
  assert.equal(courseName("Teorije organizacije , VS-redni"), "Teorije organizacije");
  // Lowercase "v" and words that only start like a form stay.
  assert.equal(courseName("Uvod v programiranje (V-)"), "Uvod v programiranje");
  assert.equal(courseName("e-Poslovanje (P-)"), "e-Poslovanje");
  assert.equal(courseName("V-2: Statistika"), "Statistika");
  assert.ok(sameName("e-P- Teorije organizacije", "Teorije organizacije e-V-"));
  assert.equal(courseName("Razvoj IS"), "Razvoj IS");
  assert.equal(courseName("Angleški poslovni jezik (B2)"), "Angleški poslovni jezik (B2)");
  assert.ok(sameName("Teorije organizacije (eV-)", "teorije organizacije"));
  assert.ok(!sameName("Teorije organizacije", "Teorije organizacije in managementa"));
  assert.equal(courseKeyOf("Računalništvo in informatika (P-)"), "racunalnistvo in informatika");
  // The calendar is read from 1 September of last academic year, so finished courses show up.
  assert.equal(studyFrom("2026-12-20"), "2025-09-01");
  assert.equal(studyFrom("2027-03-01"), "2025-09-01");
  assert.equal(studyFrom("2027-09-02"), "2026-09-01");
  // A pasted list of passed courses: "Course; ECTS; grade", or a table copied from the student portal.
  const pl = parseCourseList(
    [
      "Statistika; 6; 9",
      "- Teorije organizacije | 6 ECTS | 8 (prav dobro)",
      "Pravo v organizaciji\t12.06.2026\todlično (10)\t5",
      "1234\tRačunalništvo in informatika\t7\t10\tdr. Novak",
      "Organizacijsko vedenje (V-2)",
      "1. letnik; Uvod v poslovodenje in računovodstvo; 6; 7",
      "Kvantitativne metode I; 6; 12",
      "# a comment",
      "Ekonomika 6 8",
      "nonsense 1 2 3 4",
    ].join("\n"),
  );
  assert.deepEqual(
    pl.items.map((i) => [i.name, i.ects, i.grade, i.year]),
    [
      ["Statistika", 6, 9, null],
      ["Teorije organizacije", 6, 8, null],
      ["Pravo v organizaciji", 5, 10, null],
      ["Računalništvo in informatika", 7, 10, null],
      ["Organizacijsko vedenje", null, null, null],
      ["Uvod v poslovodenje in računovodstvo", 6, 7, 1],
      ["Ekonomika", 6, 8, null],
    ],
  );
  assert.deepEqual(pl.bad.map((b) => b.line), [7, 10]);
  // The course list copied from AIPS (made-up courses and grades, same layout).
  const aips = parseCourseList(
    [
      "2",
      "STATISTIKA V POSLOVANJU (7001)",
      "Datum izpita: 14.1.2027",
      "Vrsta UE: Obvezna",
      "ECTS: 6",
      "Status UE: Opravljeno",
      "07",
      "2",
      "UVOD V IKT IN ERP SISTEME II (7002)",
      "Datum izpita:",
      "Vrsta UE: Izbirna",
      "ECTS: 5",
      "Status UE: -",
      "-",
      "Anketa",
      "2",
      "ETIKA V MANAGEMENTU - 2.b skupina (7003)",
      "Datum izpita: 03.02.2027",
      "Vrsta UE: Obvezna",
      "ECTS: 4",
      "Status UE: Odprta prijava",
      "-",
      "Anketa",
      "",
      "2",
      "PODATKOVNE BAZE (7004)",
      "Datum izpita: 10.12.2026",
      "ECTS: 6",
      "Status UE: Ni opravljeno",
      "05",
    ].join("\n"),
  );
  assert.deepEqual(
    aips.items.map((i) => [i.name, i.ects, i.grade, i.year, i.status, i.exam]),
    [
      ["Statistika v poslovanju", 6, 7, 2, "passed", null],
      ["Uvod v IKT in ERP sisteme II", 5, null, 2, "active", null],
      ["Etika v managementu", 4, null, 2, "active", "2027-02-03"],
      ["Podatkovne baze", 6, null, 2, "active", "2026-12-10"],
    ],
  );
  assert.equal(aips.bad.length, 0);
  assert.equal(unshout("PRAVO V ORGANIZACIJI"), "Pravo v organizaciji");
  assert.equal(unshout("Pravo v organizaciji"), "Pravo v organizaciji");
  assert.equal(unshout("ANGLEŠKI POSLOVNI JEZIK"), "Angleški poslovni jezik");
  // The timetable's shorter name and the official one are one course; numbered courses are not.
  const cs = [
    { id: "a", name: "Teorije organizacije" },
    { id: "b", name: "Matematika 1" },
    { id: "c", name: "Etika" },
  ];
  assert.equal(findCourse("Teorije organizacije in managementa", cs)?.id, "a");
  assert.equal(findCourse("TEORIJE ORGANIZACIJE (P-)", cs)?.id, "a");
  assert.equal(findCourse("Matematika 2", cs), undefined);
  assert.equal(findCourse("Matematika 1 in statistika 2", cs), undefined);
  assert.equal(findCourse("Etika v managementu", cs), undefined);
  // The next class says which day it is.
  assert.equal(classWhen("2026-12-21T09:45:00Z", "2026-12-21"), "Mon 21 Dec 10:45 (today)");
  assert.equal(classWhen("2026-12-22T08:00:00Z", "2026-12-21"), "Tue 22 Dec 09:00 (tomorrow)");
  assert.equal(classWhen("2027-01-11T09:45:00Z", "2026-12-21"), "Mon 11 Jan 10:45 (in 3 weeks)");
  assert.equal(localDayTime("2026-07-01T22:30:00Z").day, "2026-07-02");
}
console.log("Študij: OK");


// Glasba
{
  const REL = "a1b2c3d4-0000-4000-8000-000000000001";
  const REC = "a1b2c3d4-0000-4000-8000-000000000002";
  const RG = "a1b2c3d4-0000-4000-8000-000000000003";
  const ART = "a1b2c3d4-0000-4000-8000-000000000004";
  assert.equal(caaCover({ caa_release_mbid: REL, caa_id: 12345 }), `https://coverartarchive.org/release/${REL}/12345-250.jpg`);
  assert.equal(caaCover({ caa_release_mbid: REL, caa_id: null }), null);
  assert.equal(caaCover({ caa_release_mbid: "../../x", caa_id: 1 }), null);
  assert.equal(caaCover(undefined), null);

  assert.equal(lbError(200, {}), null);
  assert.equal(lbError(404, { code: 404, error: "Cannot find user: x" }), "ListenBrainz doesn't know that username.");
  assert.equal(lbError(429, {}), "ListenBrainz says: too many requests. Try again in a minute.");
  assert.equal(lbError(400, { code: 400, error: "Bad range" }), "ListenBrainz: Bad range");
  assert.equal(lbError(503, null), "ListenBrainz is having trouble right now. Try again later.");

  const listens = parseListens({
    payload: {
      count: 3,
      user_id: "x",
      listens: [
        {
          listened_at: 1766256000,
          track_metadata: {
            artist_name: "Deftones",
            track_name: "Digital Bath",
            release_name: "White Pony",
            additional_info: { recording_mbid: REC },
            mbid_mapping: { recording_mbid: REC, release_mbid: REL, caa_id: 99, caa_release_mbid: REL, artist_mbids: [ART] },
          },
        },
        { listened_at: 1766255000, track_metadata: { artist_name: "Unmapped", track_name: "Song", additional_info: {} } },
        { listened_at: 1766254000, track_metadata: { artist_name: "", track_name: "Broken" } },
      ],
    },
  });
  assert.equal(listens.length, 2);
  assert.deepEqual(listens[0], {
    artist: "Deftones",
    name: "Digital Bath",
    album: "White Pony",
    cover: `https://coverartarchive.org/release/${REL}/99-250.jpg`,
    url: `https://musicbrainz.org/recording/${REC}`,
    nowPlaying: false,
    at: "2025-12-20T18:40:00.000Z",
  });
  assert.equal(listens[1].cover, null);
  assert.equal(listens[1].url, null);
  assert.deepEqual(parseListens({ payload: { count: 0, listens: [] } }), []);
  assert.deepEqual(parseListens(null), []);
  const playing = parsePlayingNow({ payload: { count: 1, playing_now: true, listens: [{ playing_now: true, track_metadata: { artist_name: "Nirvana", track_name: "Lithium", release_name: "Nevermind" } }] } });
  assert.equal(playing?.nowPlaying, true);
  assert.equal(playing?.at, null);
  assert.equal(parsePlayingNow({ payload: { count: 0, playing_now: true, listens: [] } }), null);

  assert.deepEqual(parseTopArtists({ payload: { artists: [{ artist_mbid: ART, artist_name: "Deftones", listen_count: 57 }, { artist_mbids: [], artist_name: "Nirvana", listen_count: 44 }], range: "this_week" } }), [
    { name: "Deftones", plays: 57, url: `https://musicbrainz.org/artist/${ART}` },
    { name: "Nirvana", plays: 44, url: null },
  ]);
  assert.deepEqual(parseTopArtists(null), []); // 204: not worked out yet
  assert.deepEqual(
    parseTopAlbums({ payload: { release_groups: [{ artist_name: "Deftones", release_group_name: "White Pony", release_group_mbid: RG, listen_count: 21, caa_id: 7, caa_release_mbid: REL }] } }),
    [{ artist: "Deftones", name: "White Pony", plays: 21, cover: `https://coverartarchive.org/release/${REL}/7-250.jpg`, url: `https://musicbrainz.org/release-group/${RG}` }],
  );
  assert.equal(parseTopTracks({ payload: { recordings: [{ track_name: "Change", artist_name: "Deftones", listen_count: 9, recording_mbid: REC }] } })[0].plays, 9);

  const mb = parseMbReleaseGroups({
    "release-groups": [
      { id: RG, score: 100, title: "Dirt", "primary-type": "Album", "first-release-date": "1992-09-29", "artist-credit": [{ name: "Alice in Chains", joinphrase: "" }] },
      { id: REL, score: 90, title: "Dirt", "primary-type": "Single", "first-release-date": "1993", "artist-credit": [{ name: "Alice in Chains" }] },
      { id: ART, score: 80, title: "Collab", "primary-type": "Album", "artist-credit": [{ name: "Simon", joinphrase: " & " }, { name: "Garfunkel", joinphrase: "" }] },
      { id: "nope", title: "Bad id" },
    ],
  });
  assert.equal(mb.length, 3);
  assert.deepEqual(mb[0], { id: RG, artist: "Alice in Chains", title: "Dirt", year: 1992, type: "Album", score: 100, cover: `https://coverartarchive.org/release-group/${RG}/front-250`, url: `https://musicbrainz.org/release-group/${RG}` });
  assert.equal(mb[2].artist, "Simon & Garfunkel");
  assert.equal(bestAlbum(mb, { artist: "alice in chains", title: "DIRT" })?.type, "Album");
  assert.equal(bestAlbum(mb, { artist: "Alice in Chains", title: "Facelift" }), null);
  assert.equal(bestAlbum(mb, { artist: "Pearl Jam", title: "Dirt" }), null);
  assert.equal(bestAlbum([{ ...mb[0], score: 40 }], { artist: "Alice in Chains", title: "Dirt" }), null);
  assert.equal(mbQuery('AC/DC', 'Back "in" Black'), 'releasegroup:"Back \\"in\\" Black" AND artist:"AC/DC"');

  const now = new Date("2026-12-20T19:00:00Z"); // 20:00 in Ljubljana
  assert.equal(ago(null, now), "");
  assert.equal(ago("2026-12-20T18:59:40Z", now), "Just now");
  assert.equal(ago("2026-12-20T18:35:00Z", now), "25 min ago");
  assert.equal(ago("2026-12-20T15:30:00Z", now), "3 h ago");
  assert.equal(ago("2026-12-20T07:05:00Z", now), "Today 08:05");
  assert.equal(ago("2026-12-19T21:40:00Z", now), "Yesterday 22:40");
  assert.equal(ago("2026-12-16T13:05:00Z", now), "Wed 14:05");
  assert.equal(ago("2026-12-03T10:00:00Z", now), "3 Dec");

  assert.deepEqual(splitArtistTitle("Nirvana - Nevermind"), { artist: "Nirvana", title: "Nevermind" });
  assert.deepEqual(splitArtistTitle("  Bad Religion –  Suffer "), { artist: "Bad Religion", title: "Suffer" });
  assert.deepEqual(splitArtistTitle("Jagged Little Pill by Alanis Morissette"), { artist: "Alanis Morissette", title: "Jagged Little Pill" });
  assert.deepEqual(splitArtistTitle("Blink-182 - Enema of the State"), { artist: "Blink-182", title: "Enema of the State" });
  assert.equal(splitArtistTitle("Nevermind"), null);

  assert.equal(albumKey("Nevermind (Remastered)"), "nevermind");
  assert.equal(albumKey("In Utero - 20th Anniversary Remaster"), "in utero");
  assert.equal(albumKey("The Smashing Pumpkins"), "smashing pumpkins");
  assert.equal(albumKey("Siamese Dream [Deluxe Edition]"), "siamese dream");
  assert.ok(sameAlbum({ artist: "Beyoncé", title: "Lemonade" }, { artist: "Beyonce", title: "LEMONADE" }));
  assert.ok(sameAlbum({ artist: "Simon & Garfunkel", title: "Bookends" }, { artist: "Simon and Garfunkel", title: "Bookends" }));
  assert.ok(!sameAlbum({ artist: "Nirvana", title: "Nevermind" }, { artist: "Nirvana", title: "In Utero" }));

  assert.deepEqual(parseDiscogsUrl("https://www.discogs.com/release/367084-Nirvana-Nevermind"), { kind: "release", id: 367084 });
  assert.deepEqual(parseDiscogsUrl("https://www.discogs.com/de/master/13814-Nirvana-Nevermind"), { kind: "master", id: 13814 });
  assert.deepEqual(parseDiscogsUrl("https://www.discogs.com/sell/release/2312417?ev=rb"), { kind: "release", id: 2312417 });
  assert.deepEqual(parseDiscogsUrl("https://www.discogs.com/Nirvana-Nevermind/release/367084"), { kind: "release", id: 367084 });
  assert.deepEqual(parseDiscogsUrl("https://www.discogs.com/master/view/13814"), { kind: "master", id: 13814 });
  assert.equal(parseDiscogsUrl("https://www.discogs.com/artist/125246-Nirvana"), null);
  assert.equal(parseDiscogsUrl("https://evil.example/release/1"), null);
  assert.equal(parseDiscogsUrl("not a link"), null);

  const rel = parseDiscogsRelease({
    id: 367084,
    title: "Nevermind",
    artists: [{ name: "Nirvana", anv: "", join: "" }],
    year: 1991,
    country: "Europe",
    formats: [{ name: "Vinyl", qty: "1", descriptions: ["LP", "Album"] }],
    images: [{ type: "secondary", uri150: "https://i.discogs.com/b.jpg" }, { type: "primary", uri150: "https://i.discogs.com/a.jpg" }],
    uri: "https://www.discogs.com/release/367084-Nirvana-Nevermind",
    lowest_price: 21.5,
    num_for_sale: 140,
  });
  assert.equal(rel?.artist, "Nirvana");
  assert.equal(rel?.format, "Vinyl, LP, Album");
  assert.equal(rel?.cover, "https://i.discogs.com/a.jpg");
  assert.equal(rel?.lowest, 21.5);
  assert.equal(rel?.forSale, 140);
  const duo = parseDiscogsRelease({
    id: 1,
    title: "Collab",
    artists: [{ name: "Tyler (2)", anv: "", join: "&" }, { name: "Kali*", anv: "", join: "," }],
    formats: [{ name: "Vinyl", qty: "2", descriptions: ["LP"] }],
    year: 0,
    thumb: "",
  });
  assert.equal(duo?.artist, "Tyler & Kali");
  assert.equal(duo?.format, "2×Vinyl, LP");
  assert.equal(duo?.year, null);
  assert.equal(duo?.cover, null);
  assert.equal(duo?.url, "https://www.discogs.com/release/1");
  const master = parseDiscogsMaster({ id: 13814, title: "Nevermind", artists: [{ name: "Nirvana" }], year: 1991, main_release: 367084, images: [{ type: "primary", uri: "https://i.discogs.com/m.jpg" }] });
  assert.equal(master?.mainRelease, 367084);
  assert.equal(master?.cover, "https://i.discogs.com/m.jpg");
  assert.equal(parseDiscogsRelease({ message: "Release not found." }), null);

  assert.deepEqual(parseDiscogsStats({ lowest_price: { value: 19.99, currency: "EUR" }, num_for_sale: 12, blocked_from_sale: false }), {
    lowest: 19.99,
    currency: "EUR",
    forSale: 12,
    blocked: false,
  });
  assert.deepEqual(parseDiscogsStats({ lowest_price: null, num_for_sale: 0, blocked_from_sale: false }), { lowest: null, currency: null, forSale: 0, blocked: false });

  const found = parseDiscogsSearch({
    results: [
      { id: 367084, type: "release", title: "Nirvana (2) - Nevermind", year: "1991", country: "Europe", format: ["Vinyl", "LP", "Album"], thumb: "https://i.discogs.com/t.jpg", uri: "/release/367084-Nirvana-Nevermind" },
      { id: 5, type: "artist", title: "Nirvana" },
    ],
  });
  assert.equal(found.length, 1);
  assert.equal(found[0].artist, "Nirvana");
  assert.equal(found[0].title, "Nevermind");
  assert.equal(found[0].url, "https://www.discogs.com/release/367084-Nirvana-Nevermind");
  assert.equal(found[0].format, "Vinyl, LP, Album");

  assert.equal(priceState({ lowest: 20, max_price: 25, for_sale: 3 }), "under");
  assert.equal(priceState({ lowest: 25, max_price: 25, for_sale: 3 }), "under");
  assert.equal(priceState({ lowest: 30, max_price: 25, for_sale: 3 }), "over");
  assert.equal(priceState({ lowest: null, max_price: 25, for_sale: 0 }), "none");
  assert.equal(priceState({ lowest: 20, max_price: null, for_sale: 3 }), null);

  assert.equal(vinylAlert({ lowest: 20, prev: 30, max: 25 }), true); // newly under
  assert.equal(vinylAlert({ lowest: 20, prev: null, max: 25 }), true); // first read
  assert.equal(vinylAlert({ lowest: 20, prev: 22, max: 25 }), true); // under and cheaper still
  assert.equal(vinylAlert({ lowest: 20, prev: 20, max: 25 }), false); // same as before
  assert.equal(vinylAlert({ lowest: 22, prev: 20, max: 25 }), false); // went up
  assert.equal(vinylAlert({ lowest: 30, prev: 40, max: 25 }), false); // still over
  assert.equal(vinylAlert({ lowest: 20, prev: 30, max: null }), false); // no target

  const picks = cleanPicks(
    {
      picks: [
        { artist: "Alice in Chains", title: "Dirt", year: 1992, why: "If you like Nirvana's heavier side." },
        { artist: "Nirvana", title: "Nevermind (Remastered)", year: 1991, why: "x" },
        { artist: "Hole", title: "Live Through This", year: "1994" },
        { artist: "Alice In Chains", title: "DIRT", year: 1992 },
        { artist: "", title: "Nothing" },
        { title: "No artist" },
      ],
    },
    [{ artist: "Nirvana", title: "Nevermind" }],
  );
  assert.deepEqual(
    picks.map((p) => `${p.artist} - ${p.title} (${p.year})`),
    ["Alice in Chains - Dirt (1992)", "Hole - Live Through This (1994)"],
  );
  assert.deepEqual(cleanPicks("nonsense", []), []);

  assert.deepEqual(cleanMusicPrefs(null), { listenbrainz: null, card: true });
  assert.deepEqual(cleanMusicPrefs({ listenbrainz: " rj_99 ", card: false }), { listenbrainz: "rj_99", card: false });
  assert.equal(cleanMusicPrefs({ listenbrainz: "Ana Novak" }).listenbrainz, "Ana Novak");
  assert.equal(cleanMusicPrefs({ listenbrainz: "a/b" }).listenbrainz, null);
  assert.equal(cleanMusicPrefs({ listenbrainz: "x".repeat(65) }).listenbrainz, null);
  assert.equal(cleanMusicPrefs({ lastfm: "old" }).listenbrainz, null);
}
console.log("Glasba: OK");

// DIY projects: money, progress, pasted lists and the AI plan.
{
  const item = (type: "step" | "part", text: string, more: Partial<DiyItem> = {}): DiyItem => ({
    id: text,
    project_id: "p",
    type,
    text,
    price: null,
    qty: 1,
    link: null,
    done: false,
    done_at: null,
    from_ai: false,
    ...more,
  });
  const p: DiyProject = {
    id: "p",
    title: "LED behind the desk",
    category: "room",
    status: "doing",
    budget: 40,
    note: null,
    link: null,
    due: null,
    started_at: null,
    done_at: null,
    created_at: "2026-12-01T10:00:00Z",
    items: [
      item("step", "Measure", { done: true }),
      item("step", "Stick the strip"),
      item("part", "LED strip 5 m", { price: 19.99, qty: 2, done: true, done_at: "2026-12-10T10:00:00Z" }),
      item("part", "Tape", { price: 4.5 }),
      item("part", "Cable clips"),
    ],
  };
  const s = projectSums(p);
  assert.deepEqual(
    [s.planned, s.spent, s.toBuy, s.unpriced, s.stepsDone, s.steps, s.over, s.next],
    [44.48, 39.98, 4.5, 1, 1, 2, 4.48, "Stick the strip"],
  );
  const done: DiyProject = { ...p, id: "q", status: "done", items: [item("part", "Paint", { price: 12, done: true, done_at: "2026-11-02T10:00:00Z" })] };
  const idea: DiyProject = { ...p, id: "r", status: "idea", items: [item("part", "Wheels", { price: 400 })] };
  assert.deepEqual(totals([p, done, idea], "2026-12"), { spentMonth: 39.98, spentAll: 51.98, toBuy: 4.5 });
  assert.equal(parsePrice("12,50 €"), 12.5);
  assert.equal(parsePrice("1.299,00"), 1299);
  assert.equal(parsePrice("€0,99"), 0.99);
  assert.equal(parsePrice("abc"), null);
  assert.deepEqual(
    parseLines("- LED trak 5 m; 19,99 €; 2\nVijaki M4 x10\nSpray paint matte black 7,90 €\n• Plywood 18 mm | 35 | 1\n# skip", "part").map((x) => [x.text, x.price, x.qty]),
    [
      ["LED trak 5 m", 19.99, 2],
      ["Vijaki M4", null, 10],
      ["Spray paint matte black", 7.9, 1],
      ["Plywood 18 mm", 35, 1],
    ],
  );
  assert.deepEqual(parseLines("1. Measure the wall\n2) Buy parts\n[ ] Mount", "step").map((x) => x.text), ["Measure the wall", "Buy parts", "Mount"]);
  assert.deepEqual(cleanPlan({ steps: ["Measure", "measure", "x", 3, "1. Cut boards"], parts: ["LED strip", "Clips"] }, ["led strip"]), {
    steps: ["Measure", "Cut boards"],
    parts: ["Clips"],
  });
}
console.log("DIY: OK");

// Mesečni nakupi (DCA), izmišljeni zneski
{
  const plan = { day: 5, active: true };
  const none = new Set<string>();
  assert.deepEqual(dcaStatus(plan, "2027-03-02", none), { next: "2027-03-05", due: false, late: 0, doneNow: false });
  assert.deepEqual(dcaStatus(plan, "2027-03-05", none), { next: "2027-03-05", due: true, late: 0, doneNow: false });
  assert.deepEqual(dcaStatus(plan, "2027-03-09", none), { next: "2027-03-05", due: true, late: 4, doneNow: false });
  assert.deepEqual(dcaStatus(plan, "2027-03-09", new Set(["2027-03"])), { next: "2027-04-05", due: false, late: 0, doneNow: true });
  assert.deepEqual(dcaStatus({ day: 28, active: true }, "2027-12-28", new Set(["2027-12"])).next, "2028-01-28");
  assert.equal(dcaStatus({ day: 5, active: false }, "2027-03-09", none).due, false);
  assert.deepEqual(
    ["2027-03-04", "2027-03-05", "2027-03-07", "2027-03-08", "2027-03-10", "2027-03-11"].map((d) => reminderStage(plan, d, none)),
    [0, 1, 1, 2, 2, 0],
  );
  assert.equal(reminderStage(plan, "2027-03-05", new Set(["2027-03"])), 0);
  assert.equal(sharesFor(50, 37.5), 1.3333);
  assert.equal(sharesFor(50, null), null);
  assert.deepEqual(
    dcaSummary([
      { month: "2027-02", amount: 40, price: 20, shares: 2 },
      { month: "2027-01", amount: 40, price: 40, shares: 1 },
      { month: "2026-12", amount: 40, price: null, shares: null },
    ]),
    { months: 3, invested: 120, shares: 3, avgPrice: 26.67 },
  );
  assert.deepEqual(cleanDca({ symbol: " abcd.de ", amount: "25,5", day: 3 }), { symbol: "ABCD.DE", name: "", amount: 25.5, day: 3 });
  assert.equal(typeof cleanDca({ symbol: "ABCD.DE", amount: 25, day: 30 }), "string");
  assert.equal(typeof cleanDca({ symbol: "ABCD.DE", amount: 0, day: 3 }), "string");
  assert.equal(typeof cleanDca({ symbol: "a b", amount: 10, day: 3 }), "string");
  assert.deepEqual(cleanDca({ day: 12 }, true), { day: 12 });
  assert.ok(isMonth("2027-01") && !isMonth("2027-13") && !isMonth("2027-1"));
  assert.equal(nextMonth("2027-12"), "2028-01");
}
console.log("Mesečni nakupi: OK");

// Cene goriva (goriva.si), izmišljene postaje
{
  const raw = {
    count: 7,
    next: null,
    results: [
      { pk: 1, name: "PETROL TEST - SEVER", address: "Cesta 1", lat: 46.3, lng: 14.3, prices: { "95": 1.5, dizel: 1.6, "avtoplin-lpg": null } },
      { pk: 2, name: "BS MOL TEST", address: "Cesta 2", lat: 46.31, lng: 14.31, prices: { "95": 1.45, dizel: "1.62", "avtoplin-lpg": 0.95 } },
      { pk: 3, name: "OMV Daleč", address: "Cesta 3", lat: 45.6, lng: 15.2, prices: { "95": 1.4, dizel: 1.55 } },
      { pk: 4, name: "Napaka", address: "", lat: 46.3, lng: 14.3, prices: { "95": 0.001, dizel: null } },
      { pk: 5, name: "Brez kraja", address: "", lat: 0, lng: 0, prices: { "95": 1.5 } },
      { pk: 6, name: "Četrta", address: "Cesta 6", lat: 46.32, lng: 14.29, prices: { "95": 1.55, dizel: 1.7 } },
      { pk: 7, name: "Peta", address: "Cesta 7", lat: 46.29, lng: 14.32, prices: { "95": 1.45, dizel: 1.64 } },
    ],
  };
  const st = cleanStations(raw);
  assert.deepEqual(st.map((s) => s.id), [1, 2, 3, 6, 7]);
  assert.deepEqual(st[1].prices, { petrol: 1.45, diesel: 1.62, lpg: 0.95 });
  assert.equal(mergeStations(new Map(st.map((s) => [s.id, s])), [{ ...st[0], name: "x" }]).size, 5);
  const sum = fuelSummary(st);
  assert.deepEqual(sum.petrol, { median: 1.45, low: 1.4, count: 5 });
  assert.deepEqual(sum.diesel, { median: 1.62, low: 1.55, count: 5 });
  assert.equal(sum.lpg, undefined); // too few stations to say
  const near = cheapestNear(st, 46.3, 14.3, "petrol", 15, 3);
  assert.deepEqual(near.map((s) => [s.name, s.price]), [["BS MOL TEST", 1.45], ["Peta", 1.45], ["PETROL TEST - SEVER", 1.5]]);
  assert.ok(near[0].km < 2);
  assert.ok(Math.abs(km(46.05, 14.5, 46.24, 14.36) - 23.6) < 1);
  assert.equal(stationName("PETROL TEST - SEVER"), "Petrol Test - Sever");
  assert.equal(stationName("BS MOL TEST"), "BS MOL Test");
  assert.equal(stationName("OMV Daleč"), "OMV Daleč");
  assert.equal(stationName("BS SELNICA OB DRAVI"), "BS Selnica ob Dravi");
  assert.deepEqual(cleanStations(null), []);
}
console.log("Cene goriva: OK");

// Looks
{
  assert.ok(isLook("zine") && isLook("classic"));
  assert.ok(!isLook("neon") && !isLook(undefined));
  assert.ok(isMode("auto") && isMode("dark") && !isMode("dim"));
  assert.equal(new Set(LOOKS.map((l) => l.id)).size, LOOKS.length);
  for (const l of LOOKS) {
    assert.equal(l.light.length, 4);
    assert.ok([...l.light, ...l.dark].every((c) => /^#[0-9a-f]{6}$/.test(c)), l.id);
    // The head script knows every look, and only the classic one needs no extra fonts.
    assert.ok(LOOK_BOOT.includes(`"${l.id}"`), l.id);
    assert.equal(l.fonts === null, l.id === "classic", l.id);
  }
  assert.equal(fontHref("family=Anton"), "https://fonts.googleapis.com/css2?family=Anton&display=swap");
  // The boot script runs as plain JS in old browsers too.
  assert.doesNotThrow(() => new Function(LOOK_BOOT));
  assert.ok(!/=>|`/.test(LOOK_BOOT));
  // Every look in looks.ts has its block in looks.css, and the other way round.
  const css = readFileSync(new URL("../src/app/looks.css", import.meta.url), "utf8");
  const inCss = new Set([...css.matchAll(/:root\[data-look="(\w+)"\]\s*\{/g)].map((m) => m[1]));
  assert.deepEqual([...inCss].sort(), LOOKS.filter((l) => l.id !== "classic").map((l) => l.id).sort());
  // Every look paints every role: event types, status and maps (Classic in globals.css), so no corner keeps another look's colours.
  const roles = ["--k-lecture", "--k-electure", "--k-exercise", "--k-work", "--k-personal", "--k-other", "--up", "--down", "--danger", "--ok", "--now", "--map-land", "--map-si", "--alert"];
  const globals = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");
  const blocks: Record<string, string> = { classic: [...globals.matchAll(/^:root\s*\{([^}]*)\}/gm)].map((m) => m[1]).join("\n") };
  for (const m of css.matchAll(/:root\[data-look="(\w+)"\]\s*\{([^}]*)\}/g)) blocks[m[1]] = m[2];
  for (const [look, body] of Object.entries(blocks)) for (const r of roles) assert.ok(body.includes(`${r}:`), `${look} ${r}`);
  assert.ok(Object.values(KIND_META).every((k) => k.color.startsWith("var(--k-") && k.ink.startsWith("var(--ki-")));
  assert.ok(!/#ff4fa3/i.test(globals), "Classic keeps no pink");
  // Type: every look names its three fonts, and each one it names is loaded (Archivo comes with the page).
  for (const [look, body] of Object.entries(blocks)) {
    const fams = ["--f-head", "--f-sub", "--f-body"].map((t) => {
      const m = body.match(new RegExp(`${t}:\\s*("?)([^",;]+)\\1`));
      assert.ok(m, `${look} ${t}`);
      return m![2].trim();
    });
    const fonts = LOOKS.find((l) => l.id === look)!.fonts ?? "";
    for (const f of fams) assert.ok(f === "Archivo" || f === "Archivo Narrow" || fonts.includes(`family=${f.replace(/ /g, "+")}`), `${look} loads ${f}`);
    assert.ok(new Set(fams).size <= 3);
    // Only fonts checked by eye for a real €, %, ° and č š ž (Michroma drew € as an O and % as 0/0).
    const checked = ["Archivo", "Archivo Narrow", "Inter", "Syncopate", "Archivo Black", "Special Elite", "Inter Tight", "IBM Plex Mono", "Rubik Distressed", "Courier Prime", "Playfair Display", "Oswald", "Newsreader"];
    for (const f of fams) assert.ok(checked.includes(f), `${look}: ${f} not checked for € % ° č š ž`);
  }
  // No rule names a font of its own: everything goes through the three roles.
  for (const [name, text] of [["globals", globals], ["looks", css]] as const) {
    for (const m of text.matchAll(/(?<![-\w])font-family:\s*([^;}]+)/g)) assert.ok(/^(var\(--f-(head|sub|body|tab|card)\)|inherit)/.test(m[1].trim()), `${name}: font-family ${m[1]}`);
    for (const m of text.matchAll(/(?<![-\w])font:\s*([^;}]+)/g)) assert.ok(/(var\(--f-(head|sub|body|tab|card)\)|inherit)( !important)?$/.test(m[1].trim()), `${name}: font ${m[1]}`);
  }
  // No pink in any look, chart or map colour (hue 285°–345°, clearly saturated).
  const pinkish = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
    if (d === 0) return false;
    const sat = d / (1 - Math.abs(2 * l - 1));
    let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
    return sat > 0.35 && l > 0.25 && l < 0.92 && h >= 285 && h <= 345;
  };
  const files = ["../src/app/globals.css", "../src/app/looks.css", "../src/lib/looks.ts", "../src/lib/calendars.ts", "../src/lib/spinColor.ts", "../src/components/Portfolio.tsx", "../src/components/TrafficMap.tsx", "../src/components/SpinMap.tsx"];
  for (const f of files) {
    const text = readFileSync(new URL(f, import.meta.url), "utf8");
    for (const m of text.matchAll(/#([0-9a-f]{6})\b/gi)) assert.ok(!pinkish(`#${m[1].toLowerCase()}`), `${f}: #${m[1]} is pink`);
  }
  assert.ok(pinkish("#ff4fb8") && pinkish("#e24d8b") && !pinkish("#ff6a3d") && !pinkish("#cfc2ff") && !pinkish("#7c86ff"));
}
console.log("Videzi: OK");
