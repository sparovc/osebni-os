// Hills: the rules behind the tab. All routes, posts and trips here are made up.
import assert from "node:assert/strict";
import {
  bestDay, cleanExtras, cleanPack, cleanTrack, climbDate, closuresFor, endTime, gearKind, GEAR_STARTER, hillStats, mergePack, mins, packList,
  mapsDrive, mapsPlace, parseDiff, parseGpx, parseKind, parseMinutes, parsePeakList, parsePosition, parseWhen, plainText, readRouteText, sideOf, startBy, sunTimes,
  tripMinutes, tripStart, verdict,
  type PackInput, type Peak, type SummitDay,
} from "../src/lib/hills";
import {
  areaFor, arsoDays, atHeight, camsNear, dirTowards, isHigh, mergeDays, meteoDays, parseCams, parseClosures, parseFrames, parseMountain, parseSnow, snowAt, snowNear,
} from "../src/lib/hillsWx";
import { findPeaks, fromHribiLink, peakAt } from "../src/lib/peaks";
import { startNamed, startsNear } from "../src/lib/starts";
import { hribiNumber, parseHribi } from "../src/lib/hribi";
import { camerasNear, onMountainRoad, parseCameras } from "../src/lib/promet";

let failed = 0;
const t = (name: string, f: () => void) => {
  try {
    f();
    console.log(`ok   ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${name}\n     ${(e as Error).message.split("\n").slice(0, 12).join("\n     ")}`);
  }
};
const TODAY = "2026-12-24";
const NEAR: [number, number] = [46.24, 14.36];

t("times in several spellings", () => {
  for (const [s, m] of [["3 h 50 min", 230], ["3h50", 230], ["2 uri 30 minut", 150], ["2:30", 150], ["45 min", 45], ["1,5 h", 90], ["1 ura", 60], ["4 ure", 240], ["2 h in 15 min", 135], ["tri ure", null], ["", null]] as const)
    assert.equal(parseMinutes(s), m, s);
  assert.equal(mins(230), "3 h 50 min");
  assert.equal(mins(60), "1 h");
});
t("grades", () => {
  for (const [s, d] of [["lahka označena pot", "easy"], ["zahtevna označena pot", "demanding"], ["zelo zahtevna označena pot", "very"], ["delno zahtevna označena pot", "demanding"], ["lahko brezpotje", "easy"], ["zelo zahtevna označena pot, ferata", "very"], ["easy marked way", "easy"], ["extremely difficult marked way", "demanding"], ["", null]] as const)
    assert.equal(parseDiff(s), d, s);
});
t("the kind of path, apart from its grade", () => {
  for (const [s, k] of [["lahka označena pot", "marked"], ["zahtevno brezpotje", "unmarked"], ["lahka neoznačena pot", "unmarked"], ["zelo zahtevna označena pot, ferata", "ferrata"], ["gozdna cesta", "road"], ["turni smuk", "ski"], ["zimski vzpon", "winter"], ["easy unmarked way", "unmarked"], ["easy marked way", "marked"], ["zahtevna", null], ["", null]] as const)
    assert.equal(parseKind(s), k, s);
});
t("trip length, latest start and end", () => {
  assert.equal(tripMinutes({ minutes: 230, km: null, up: 1546 }), 391);
  assert.equal(tripMinutes({ minutes: null, km: 12, up: 600 }), 282); // 192 up and down, and half of the 180 along
  assert.equal(tripMinutes({ minutes: null, km: null, up: null }), null);
  assert.equal(startBy("16:19", 300), "09:30");
  assert.equal(startBy("16:19", 700), null, "doesn't fit into the day");
  assert.equal(startBy(null, 300), null);
  assert.equal(endTime("08:00", 300), "13:45");
  assert.equal(endTime("20:00", 300), null);
});
t("sunrise and sunset within three minutes of the almanac", () => {
  const off = (a: string, b: string) => Math.abs(+a.slice(0, 2) * 60 + +a.slice(3) - (+b.slice(0, 2) * 60 + +b.slice(3)));
  // Ljubljana: 21 Jun 5:11–20:57, 21 Dec 7:41–16:18 (local time).
  const s = sunTimes("2026-06-21", 46.05, 14.51)!, w = sunTimes("2026-12-21", 46.05, 14.51)!;
  assert.ok(off(s.sunrise, "05:11") <= 3 && off(s.sunset, "20:57") <= 3, JSON.stringify(s));
  assert.ok(off(w.sunrise, "07:41") <= 3 && off(w.sunset, "16:18") <= 3, JSON.stringify(w));
});

t("dates as exact as they're known", () => {
  assert.deepEqual(parseWhen("12. 7. 2024", TODAY), { day: "2024-07-12", prec: "day" });
  assert.deepEqual(parseWhen("2024-07-12", TODAY), { day: "2024-07-12", prec: "day" });
  assert.deepEqual(parseWhen("7/2024", TODAY), { day: "2024-07-01", prec: "month" });
  assert.deepEqual(parseWhen("2019", TODAY), { day: "2019-01-01", prec: "year" });
  for (const x of ["31. 2. 2024", "25. 12. 2026", "2027", "lani", "13/2020"]) assert.equal(parseWhen(x, TODAY), null, x);
  assert.equal(climbDate({ day: "2024-07-12", prec: "day" }), "12 Jul 2024");
  assert.equal(climbDate({ day: "2024-07-01", prec: "month" }), "Jul 2024");
  assert.equal(climbDate({ day: "2019-01-01", prec: "year" }), "2019");
});
t("a pasted list of summits", () => {
  const { peaks, bad } = parsePeakList("1. Prvi vrh; 12. 7. 2024, 2022\n- Drugi vrh 5x\nTretji vrh (1.482 m); 2019; 3x\n\n# komentar\nČetrti\n???\nPeti; včeraj", TODAY);
  assert.deepEqual(peaks.map((p) => [p.name, p.ele, p.before, p.climbs.length]), [["Prvi vrh", null, 0, 2], ["Drugi vrh", null, 5, 0], ["Tretji vrh", 1482, 2, 1], ["Četrti", null, 1, 0]]);
  assert.deepEqual(bad, ["???", "Peti; včeraj"]);
});
const peak = (o: Partial<Peak>): Peak => ({ id: "p", name: "Vrh", ele: 1500, lat: null, lon: null, wish: false, before: 0, note: null, hribi: null, created_at: "", routes: [], climbs: [], ...o });
const climb = (day: string, o = {}) => ({ id: day, peak_id: "p", route_id: null, day, prec: "day" as const, km: null, up: null, minutes: null, with_who: null, note: null, ...o });
t("the log's totals", () => {
  const route = { id: "r", peak_id: "p", name: "R", start_name: null, start_ele: null, start_lat: null, start_lon: null, km: 10, km_est: false, up: 800, minutes: 120, difficulty: null, kind: null, gear: null, link: null, note: null, track: null };
  const s = hillStats([
    peak({ id: "a", name: "A", ele: 2000, routes: [route], climbs: [climb("2026-05-01", { route_id: "r" }), climb("2024-05-01", { up: 900 })] }),
    peak({ id: "b", name: "B", ele: 1000, before: 4, climbs: [climb("2026-06-01")] }),
    peak({ id: "c", name: "C", ele: 2800, wish: true }),
  ], 2026);
  assert.deepEqual([s.summits, s.climbs, s.thisYear, s.up, s.upYear, s.km, s.highest?.name, s.most], [2, 7, 2, 1700, 800, 10, "A", { name: "B", n: 5 }]);
});

const PAGE = `Naslov strani\nIzhodišče: Spodnja vas (586 m)\nŠirina/Dolžina: 46,31310°N 14,41870°E  \nIme poti: čez Sončni rob\nČas hoje: 3 h 50 min\nZahtevnost: zahtevna označena pot\nVišinska razlika: 1546 m\nVišinska razlika po poti: 1.610 m\nZemljevid: Neka karta 1:50.000\nPriporočena oprema (poletje): čelada\nPriporočena oprema (zima): cepin, dereze\nOgledov: 123.456\nDostop do izhodišča: dolg opis, ki ga ne beremo.`;
t("a route from copied page text, facts only", () => {
  const r = readRouteText(`Cilj: Izmišljeni vrh (2132 m)\n${PAGE}`);
  assert.deepEqual(r, {
    peak: "Izmišljeni vrh", peak_ele: 2132, name: "čez Sončni rob", start_name: "Spodnja vas", start_ele: 586, start_lat: 46.3131, start_lon: 14.4187,
    km: null, up: 1610, minutes: 230, difficulty: "demanding", kind: "marked", gear: "Summer: čelada · Winter: cepin, dereze",
  });
  assert.ok(!JSON.stringify(r).includes("dolg opis"));
  const en = readRouteText("Starting point: Lower village (586 m)\nWalking time: 3 h 50 min\nDifficulty: easy marked way\nElevation gain: 746 m\nLength: 12,4 km");
  assert.deepEqual([en.start_name, en.minutes, en.difficulty, en.up, en.km], ["Lower village", 230, "easy", 746, 12.4]);
  assert.equal(readRouteText("Danes je bil lep dan.").start_name, null);
});
t("HTML to text, with Slovenian letters", () => {
  assert.equal(plainText("<p>Kri&scaron;ki &Ccaron;udni&nbsp;vrh</p><script>x()</script><b>&#269;as</b>"), "Kriški Čudni vrh\nčas");
});
t("GPX: length, climb, time, top", () => {
  const pt = (i: number) => `<trkpt lat="${(46.3 + i * 0.001).toFixed(4)}" lon="14.4"><ele>${1000 + (i <= 20 ? i * 25 : (40 - i) * 25)}</ele><time>2026-05-01T0${6 + Math.floor(i / 12)}:${String((i % 12) * 5).padStart(2, "0")}:00Z</time></trkpt>`;
  const g = parseGpx(`<gpx><trk><trkseg>${Array.from({ length: 41 }, (_, i) => pt(i)).join("")}</trkseg></trk></gpx>`)!;
  assert.equal(g.km, 4.4);
  assert.ok(g.up! >= 490 && g.up! <= 505, String(g.up));
  assert.deepEqual([g.minutes, g.day, g.top?.ele], [200, "2026-05-01", 1500]);
  // A recording: a point every 8 m with heights that jump 2 m up and down on flat ground.
  const flat = parseGpx(`<gpx>${Array.from({ length: 400 }, (_, i) => `<trkpt lat="${(46.3 + i * 0.00007).toFixed(5)}" lon="14.4"><ele>${800 + (i % 2) * 2}</ele></trkpt>`).join("")}</gpx>`)!;
  assert.equal(flat.up, 0);
  assert.equal(parseGpx("<gpx></gpx>"), null);
  assert.equal(cleanTrack([[46, 14], ["x", 2]]), null);
  assert.equal(cleanTrack(Array.from({ length: 900 }, (_, i) => [46 + i / 1e4, 14]))!.length, 300);
});

const day = (o: Partial<SummitDay> = {}): SummitDay => ({ date: "2026-12-26", src: "ARSO", tMin: 0, tMax: 4, feels: -3, wind: 15, gusts: null, rain: 0, snow: 0, chance: 0, icon: "", text: "Clear", freezing: null, sunrise: null, sunset: null, ...o });
t("the weather's verdict and the best day", () => {
  assert.deepEqual(verdict(day()), { level: "good", why: [] });
  assert.equal(verdict(day({ wind: 70 })).level, "poor");
  assert.equal(verdict(day({ wind: 45 })).level, "ok");
  assert.equal(verdict(day({ text: "Thunderstorms" })).level, "poor");
  assert.equal(verdict(day({ rain: 6 })).why[0], "rain");
  assert.equal(verdict(day({ feels: -22 })).level, "poor");
  const days = [day({ date: "2026-12-25", wind: 45 }), day({ date: "2026-12-26" }), day({ date: "2026-12-28" })].map((d) => ({ ...d, v: verdict(d) }));
  assert.equal(bestDay(days)?.date, "2026-12-26");
  assert.equal(bestDay([{ ...day(), v: { level: "poor" as const, why: [] } }]), null);
});

const inp = (o: Partial<PackInput> = {}): PackInput => ({ ele: 1500, day: "2026-07-10", difficulty: "easy", kind: null, total: 300, weather: { tMin: 10, tMax: 18, feels: 8, wind: 10, rain: 0, snow: 0, text: "Clear" }, snowCm: 0, gear: [], ...o });
const texts = (p: PackInput) => packList(p).map((i) => i.text).join(" | ");
t("packing by season, grade and snow", () => {
  const summer = texts(inp());
  assert.match(summer, /Sunscreen/);
  assert.doesNotMatch(summer, /Crampons|Helmet|Gloves\b.*Ice axe/);
  const winter = texts(inp({ day: "2026-12-26", ele: 2100, difficulty: "very", snowCm: 40, weather: { tMin: -8, tMax: -4, feels: -15, wind: 40, rain: 0, snow: 0, text: "Clear" } }));
  for (const x of ["Crampons", "Ice axe", "Avalanche", "Helmet", "ferrata", "Gaiters", "Thermos", "Headlamp", "Gloves"]) assert.ok(winter.includes(x), x);
  assert.match(texts(inp({ day: "2026-12-26", ele: 900, snowCm: null })), /Microspikes/);
});
t("packing by the kind of path", () => {
  const cold = { day: "2026-12-26", ele: 900, difficulty: null, snowCm: null, weather: null } as const;
  assert.match(texts(inp({ kind: "ferrata" })), /Helmet.*via ferrata set/);
  assert.match(texts(inp({ ...cold, kind: "road" })), /Microspikes/);
  assert.doesNotMatch(texts(inp({ ...cold, ele: 1700, kind: "road" })), /Crampons|Avalanche|Helmet/);
  const ski = texts(inp({ ...cold, kind: "ski" }));
  assert.match(ski, /Ski touring boots.*Touring skis.*Avalanche.*Trekking poles/);
  assert.doesNotMatch(ski, /Hiking boots|Microspikes|ferrata/);
  assert.match(texts(inp({ ...cold, kind: "winter" })), /Helmet.*Crampons.*Ice axe/);
  assert.equal(packList(inp({ kind: "unmarked" })).find((i) => i.text === "Map or offline map")?.why, "no waymarks on this path");
});
t("where a trip starts, and Google Maps", () => {
  const r = { start_name: "Spodnja vas", start_lat: 46.3131, start_lon: 14.4187 } as never;
  const none = { start_name: null, start_lat: null, start_lon: null };
  assert.deepEqual(tripStart(none, r), { name: "Spodnja vas", lat: 46.3131, lon: 14.4187 });
  assert.deepEqual(tripStart({ start_name: "Drugje", start_lat: null, start_lon: null }, r), { name: "Drugje", lat: null, lon: null });
  assert.equal(tripStart(none, null), null);
  assert.equal(mapsPlace({ name: "x", lat: 46.3131, lon: 14.4187 }), "https://www.google.com/maps/search/?api=1&query=46.3131%2C14.4187");
  assert.equal(mapsDrive({ name: "Spodnja vas", lat: null, lon: null }), "https://www.google.com/maps/dir/?api=1&destination=Spodnja%20vas");
  assert.deepEqual(parsePosition("46.3131, 14.4187"), [46.3131, 14.4187]);
  assert.deepEqual(parsePosition("46,31310°N 14,41870°E"), [46.3131, 14.4187]);
  assert.equal(parsePosition("Mače 586"), null);
  assert.deepEqual([[46.4, 14.4], [46.3, 14.5], [46.2, 14.4], [46.3, 14.3]].map((p) => sideOf([46.3, 14.4], p as [number, number])), ["north", "east", "south", "west"]);
});
t("car parks around a summit", () => {
  const s = startsNear(46.35, 14.405); // Storžič
  assert.ok(s.length >= 6 && s.length <= 14, String(s.length));
  assert.ok(s.every((x, i) => x.km <= 12 && (!i || x.km >= s[i - 1].km)), "nearest first");
  assert.ok(s.some((x) => x.name.startsWith("Mače")), s.map((x) => x.name).join());
  assert.ok(s.every((x, i) => s.every((y, j) => i === j || x.name !== y.name || Math.abs(x.lat - y.lat) + Math.abs(x.lon - y.lon) > 0.008)), "one name, one place");
  const m = startNamed("mače", [46.35, 14.405]);
  assert.ok(m && Math.abs(m.lat - 46.315) < 0.02, JSON.stringify(m));
  assert.equal(startNamed("Mače", [45.6, 13.9]), null, "not near that summit");
  assert.equal(startsNear(48.2, 16.4).length, 0);
});
t("hribi.net's number for a summit", () => {
  assert.equal(hribiNumber("Stol", 2236), 53);
  assert.equal(hribiNumber("Stol", 1673), 750);
  assert.equal(hribiNumber("Prisojnik", 2547), 18);
  assert.equal(hribiNumber("Stol", null), null);
  assert.equal(hribiNumber("Izmišljeni vrh", 2132), null);
  for (const x of [
    "https://www.hribi.net/gora/stol/11/53", "https://www.hribi.net/vreme_gora/stol/11/53", "https://www.hike.uno/mountain/stol/11/53", "53",
    "https://www.hribi.net/izlet/valvasorjev_dom_pod_stolom_stol_zirovniska_pot/11/53/139",
    '<script type="text/javascript" src="https://www.hribi.net/vreme_hribi_net/000000/250/53/5/3"></script>',
    '<span id="vreme_hribi_net_53"><a href="https://www.hribi.net/vreme_gora/stol/11/53">Stol</a></span>',
  ]) assert.equal(parseHribi(x), 53, x);
  for (const x of ["https://example.com/gora/stol/11/53", "Stol", "", "0"]) assert.equal(parseHribi(x), null, x);
});
t("road cameras near a summit, mountain roads first", () => {
  const f = (Title: string, Description: string, lat: number, lon: number, Image = "https://kamere.dars.si/x.jpg") => ({ properties: { Id: Title, Title, Description, Region: "Gorenjska", Image }, geometry: { type: "Point", coordinates: [lon, lat] } });
  const cams = parseCameras([
    f("Podtabor", "A2/E61, Karavanke - Ljubljana, priključek Podtabor II, pogled proti Kranju", 46.31, 14.3),
    f("Ljubelj", "G2-101, Ljubelj - Tržič, pred prehodom Ljubelj", 46.4295, 14.2691),
    f("Pavličevo sedlo", "R2-428, Pavličevo sedlo - Sestre Logar, Pavličevo sedlo, pogled proti Avstriji\r\nVir: ARSO", 46.4255, 14.5857),
    f("Vučja vas", "R1-230, Radenci - Vučja vas, A5 jug, DRSI", 46.5912, 16.1069),
    f("Tuja", "R1-203, Bovec - Žaga", 46.33, 13.54, "https://www.hribi.net/spletna_kamera/svinjak/312"),
  ] as never);
  assert.deepEqual(cams.map((c) => [c.road, c.view]), [["A2", "pogled proti Kranju"], ["G2-101", ""], ["R2-428", "pogled proti Avstriji"], ["R1-230", ""]]);
  assert.equal(cams[3].about, "R1-230, Radenci - Vučja vas, A5 jug");
  assert.deepEqual(cams.map(onMountainRoad), [false, true, true, false]);
  assert.deepEqual(camerasNear(cams, [46.35, 14.333], { n: 5, within: 25, mountainFirst: true }).map((c) => c.title), ["Ljubelj", "Podtabor", "Pavličevo sedlo"]);
  assert.deepEqual(camerasNear(cams, [46.35, 14.333], { n: 1, within: 25 }).map((c) => c.title), ["Podtabor"]);
});
t("gear is matched in Slovenian, and only once something is ticked", () => {
  for (const [n, k] of [["Dereze Znamka", "crampons"], ["Čelna svetilka", "lamp"], ["Gojzarji", "boots"], ["Pohodne palice", "poles"], ["Nahrbtnik 30 l", "pack"], ["Čelada", "helmet"], ["Kitara", null]] as const) assert.equal(gearKind(n), k, n);
  for (const g of GEAR_STARTER) assert.ok(gearKind(g), g);
  assert.ok(packList(inp({ gear: [{ id: "1", name: "Čelna svetilka", own: false }] })).every((i) => i.have === null));
  const l = packList(inp({ gear: [{ id: "1", name: "Čelna svetilka", own: true }] }));
  assert.equal(l.find((i) => i.text === "Headlamp")?.have, true);
  assert.equal(l.find((i) => i.text === "Hiking boots")?.have, false);
});
t("the AI's additions: new, allowed, at most six", () => {
  const x = cleanExtras({ extras: [{ item: "Apple slices", why: "fresh", group: "food" }, { item: "Ice axe", why: "x", group: "technical" }, { item: "Hand warmers", why: "cold", group: "nonsense" }, { item: 5 }, ...Array.from({ length: 9 }, (_, i) => ({ item: `Thing${i} number${i}`, why: "" }))], tip: "Bring apples." }, ["Ice axe", "Gloves"], "apples, red wine");
  assert.equal(x.items.length, 6);
  assert.deepEqual([x.items[0].text, x.items[0].group, x.items[0].ai], ["Hand warmers", "other", true]);
  assert.equal(x.tip, null);
  assert.deepEqual(cleanExtras("nonsense", [], ""), { items: [], tip: null });
});
t("a refreshed list keeps ticks, own items and ideas", () => {
  const item = (text: string, o = {}) => ({ text, why: "x", group: "other" as const, have: null, done: false, ai: false, ...o });
  const old = [item("Boots", { done: true }), item("Water, 1 l", { done: true }), item("My flag", { why: "" }), item("Idea", { ai: true }), item("Gaiters")];
  const next = mergePack(old, [item("Boots"), item("Water, 2 l"), item("Helmet")]);
  assert.deepEqual(next.map((i) => [i.text, i.done]), [["Boots", true], ["Water, 2 l", true], ["Helmet", false], ["My flag", false], ["Idea", false]]);
  assert.ok(!mergePack(old, [item("New idea", { ai: true })]).some((i) => i.text === "Idea"));
  assert.equal(cleanPack("x"), null);
  assert.equal(cleanPack([{ text: "A", group: "hack", done: "yes" }, { text: "" }])!.length, 1);
});

const slot = (utc: string, icon: string, t2000: number, wind: number) =>
  `<metData><valid_UTC>${utc} UTC</valid_UTC><t_level_1500_m>${t2000 + 3}</t_level_1500_m><t_level_2000_m>${t2000}</t_level_2000_m><ffVal_level_1500_m>5</ffVal_level_1500_m><ffVal_level_2000_m>${wind}</ffVal_level_2000_m><nn_icon-wwsyn_icon>${icon}</nn_icon-wwsyn_icon><nn_icon_domain_top-wwsyn_icon>${icon}</nn_icon_domain_top-wwsyn_icon><nn_icon_domain_bottom-wwsyn_icon>${icon}</nn_icon_domain_bottom-wwsyn_icon><domain_top>2500</domain_top><domain_bottom>1000</domain_bottom><zero_alt>1800</zero_alt></metData>`;
t("ARSO's mountain forecast at a summit's height", () => {
  assert.equal(areaFor(46.35, 14.4, 2132)?.id, "KAMNIK-SAVINJA-ALPS");
  assert.equal(areaFor(46.43, 14.17, 2236)?.id, "KARAVANKE-ALPS");
  assert.equal(areaFor(46.378, 13.837, 2864)?.id, "JULIAN-ALPS");
  assert.equal(areaFor(48.2, 16.3, 500), null);
  assert.equal(atHeight([[1500, 3], [2000, 0]], 1750), 1.5);
  assert.equal(atHeight([[1500, 3], [2000, 0]], 2600), 0);
  const xml = `<data>${["09", "12", "15"].map((h) => slot(`25.12.2026 ${h}:00`, h === "12" ? "overcast_lightSN" : "clear", -2, 10)).join("")}${slot("26.12.2026 09:00", "clear", 0, 5)}</data>`;
  const days = arsoDays(parseMountain(xml), 1750);
  assert.equal(days.length, 1, "a day with one slot isn't shown");
  assert.deepEqual([days[0].date, days[0].tMin, days[0].wind, days[0].freezing, days[0].icon], ["2026-12-25", 0, 27, 1800, "overcast_lightSN_day"]);
});
t("Open-Meteo's days, and both together", () => {
  const time = ["2026-12-25", "2026-12-26"].flatMap((d) => Array.from({ length: 24 }, (_, h) => `${d}T${String(h).padStart(2, "0")}:00`));
  const all = (v: number) => time.map(() => v);
  const om = meteoDays({ hourly: { time, temperature_2m: all(-1), relative_humidity_2m: all(60), precipitation: all(0.1), precipitation_probability: all(20), snowfall: all(0), weather_code: all(1), wind_speed_10m: all(10), wind_gusts_10m: all(30), wind_speed_925hPa: all(12), wind_speed_850hPa: all(20), wind_speed_700hPa: all(60), freezing_level_height: all(1900) }, daily: { time: ["2026-12-25", "2026-12-26"] } }, 2132);
  assert.equal(om.length, 2);
  assert.equal(om[0].rain, 1.1); // 11 hours, 7 to 17
  assert.ok(om[0].wind! > 30 && om[0].wind! < 45, `wind between the levels: ${om[0].wind}`);
  const arso = arsoDays(parseMountain(["09", "12", "15"].map((h) => slot(`25.12.2026 ${h}:00`, "clear", -2, 10)).join("")), 2132);
  const m = mergeDays(arso, om, "2026-12-25", { lat: 46.35, lon: 14.4 });
  assert.deepEqual(m.map((d) => [d.date, d.src, d.rain, !!d.sunset]), [["2026-12-25", "ARSO", 1.1, true], ["2026-12-26", "Open-Meteo", 1.1, true]]);
  assert.equal(mergeDays(arso, [], "2026-12-26", { lat: 46, lon: 14 }).length, 0);
  assert.deepEqual(meteoDays({}, 1000), []);
});
t("snow: noise is no snow, height counts more than distance", () => {
  const s = parseSnow([{ title: "Low", altitude: 400, lat: 46.35, lon: 14.4, snow: 0.4 }, { title: "High", altitude: 1900, lat: 46.4, lon: 14.6, snow: 41.6, snow_new: 5.2 }, { title: "None", altitude: 900, lat: 46.3, lon: 14.4, snow: null }]);
  assert.deepEqual(s.map((x) => [x.name, x.cm, x.fresh]), [["Low", 0, null], ["High", 42, 5]]);
  const near = snowNear(s, 46.35, 14.4, 2100);
  assert.equal(near[0].name, "High");
  assert.equal(snowAt(near, 2100), 42);
  assert.equal(snowAt(near, 1100), null);
});
t("cameras: places, the way they look, only ARSO's pictures", () => {
  const f = (id: string, title: string, lon: number, lat: number, directions: string[]) => ({ geometry: { coordinates: [lon, lat] }, properties: { id, title, directions } });
  const cams = parseCams({ links: [], webcam_list: { type: "FeatureCollection", features: [f("METEO-1_", "Krvavec", 14.53, 46.3, ["n", "w"]), f("METEO-2_", "Ljubljana", 14.5, 46.05, ["n"]), f("../x", "Bad", 14, 46, ["n"])] } });
  assert.deepEqual(cams.map((c) => [c.name, c.ele, isHigh(c)]), [["Krvavec", 1740, true], ["Ljubljana", 299, false]]);
  assert.equal(dirTowards(cams[0], 46.3, 14.2), "W");
  assert.equal(camsNear(cams, 46.35, 14.4, 2132)[0].name, "Krvavec");
  const ok = "/uploads/probase/www/observ/webcam/METEO-1_dir/siwc_20261224-2050_METEO-1_w.jpg";
  assert.equal(parseFrames([{ path: ok, valid: "2026-12-24T20:50:00Z" }, { path: "https://evil.test/a.jpg", valid: "x" }, {}]).length, 1);
});
t("closed paths: regions by column, only the ones that name the summit", () => {
  const a = (n: number, name: string) => `<li><a href="https://mapzs.pzs.si/path/${n}?lang=en"><span>${name}</span></a></li>`;
  const c = parseClosures(`<table><tr><td>&nbsp; WEST ALPS<br />(Zahodne Alpe)</td><td>&nbsp; EAST ALPS AND HILLS</td></tr><tr><td><ul>${a(1, "Vas-Kri&scaron;ki vrh")}</ul></td><td><ul>${a(2, "Dolina-Sedlo (Vrh)")}</ul></td></tr><tr><td>&nbsp;</td><td></td></tr></table><a href="https://mapzs.pzs.si/">map</a>`);
  assert.deepEqual(c, [{ region: "West Alps", name: "Vas-Kriški vrh", url: "https://mapzs.pzs.si/path/1" }, { region: "East Alps and Hills", name: "Dolina-Sedlo (Vrh)", url: "https://mapzs.pzs.si/path/2" }]);
  assert.deepEqual(closuresFor(c, ["Kriški vrh"]).map((x) => x.url), ["https://mapzs.pzs.si/path/1"]);
  assert.equal(closuresFor(c, ["Dol", null]).length, 0);
});

t("the summit list: search without accents, namesakes, borders", () => {
  assert.equal(findPeaks("storzic", { near: NEAR })[0].ele, 2132);
  assert.equal(findPeaks("Triglav", { near: NEAR })[0].ele, 2864);
  const stol = findPeaks("stol", { near: NEAR })[0];
  assert.ok(Math.abs(stol.ele - 2236) <= 1 && stol.name === "Stol", JSON.stringify(stol));
  assert.equal(findPeaks("Stol", { near: NEAR, exact: true, ele: 1673 })[0].ele, 1673);
  assert.equal(findPeaks("jof di montasio", { near: NEAR })[0].name, "Montaž");
  assert.deepEqual(findPeaks("xqzw", { near: NEAR }), []);
  assert.equal(peakAt(46.3503, 14.4046)?.name, "Storžič");
  assert.equal(peakAt(46.05, 14.5), null);
});
t("a hribi.net address names the summit and the start", () => {
  const a = fromHribiLink("https://www.hribi.net/izlet/mace_storzic/3/85/992", NEAR)!;
  assert.deepEqual([a.peak.name, a.start, a.name], ["Storžič", "Mace", null]);
  const b = fromHribiLink("https://www.hike.uno/hiking_tour/dom_pod_storzicem_storzic_via_skarjev_rob/3/85/229", NEAR)!;
  assert.deepEqual([b.peak.name, b.start, b.name], ["Storžič", "Dom pod storzicem", "Via skarjev rob"]);
  assert.equal(fromHribiLink("https://example.test/a/3/85/992", NEAR), null);
});

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log("\nhills: all ok");
