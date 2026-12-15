import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseCommand } from "../src/lib/command";
import { eventsFromIcs, calendarSources } from "../src/lib/calendars";

const now = new Date(2026, 11, 15, 23, 0); // torek, 15. 12. 2026
const cases: [string, unknown][] = [
  ["jutri 10:00 kolokvij PIS", { kind: "task", title: "Kolokvij PIS", date: "2026-12-16", time: "10:00" }],
  ["pet 18:00 trening", { kind: "task", title: "Trening", date: "2026-12-18", time: "18:00" }],
  ["3.1. izpit", { kind: "task", title: "Izpit", date: "2027-01-03", time: null }],
  ["danes ob 15.30 frizer", { kind: "task", title: "Frizer", date: "2026-12-15", time: "15:30" }],
  ["kupi mleko", { kind: "task", title: "Kupi mleko", date: null, time: null }],
  ["z: ideja", { kind: "note", text: "ideja" }],
];
for (const [input, want] of cases) assert.deepEqual(parseCommand(input, now), want, input);

const ics = readFileSync(new URL("./sample.ics", import.meta.url), "utf8");
const ev = eventsFromIcs(ics, "FOV", new Date("2026-12-14T00:00:00Z"), new Date("2027-01-01T00:00:00Z"));
assert.equal(ev.length, 3);
assert.ok(!ev.some((e) => e.start.startsWith("2026-12-22")), "EXDATE");
assert.ok(ev.some((e) => e.start === "2026-12-15T09:00:00.000Z"), "časovni pas");
assert.ok(ev.some((e) => e.allDay && e.start === "2026-12-17"), "celodnevni");

assert.deepEqual(
  calendarSources({ CAL_GOOGLE: "https://x", CAL_APPLE: "webcal://p.icloud.com/a", CAL_FOV: "https://f", OTHER: "y" }),
  [
    { name: "Apple", url: "https://p.icloud.com/a" },
    { name: "FOV", url: "https://f" },
    { name: "Google", url: "https://x" },
  ],
);
console.log("Vsi testi so uspešni.");
