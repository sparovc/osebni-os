/**
 * Study: courses (ECTS, grade, e-classroom link), exams and hand-ins with a countdown, and the grade
 * average. Pure helpers (no database), so they can be tested.
 */
import { courseName, courseOf, initials } from "./titles";

export type ExamKind = "midterm" | "exam" | "handin" | "other";
export const EXAM_KINDS: { id: ExamKind; label: string }[] = [
  { id: "midterm", label: "Colloquium / test" },
  { id: "exam", label: "Exam" },
  { id: "handin", label: "Hand-in / defence" },
  { id: "other", label: "Other" },
];

export type Course = {
  id: string;
  name: string;
  short: string | null;
  ects: number | null;
  year: number | null;
  status: "active" | "passed" | "other";
  grade: number | null;
  link: string | null;
  note: string | null;
};

export type Exam = {
  id: string;
  course_id: string | null;
  title: string;
  kind: ExamKind;
  day: string;
  time: string | null;
  place: string | null;
  note: string | null;
  done: boolean;
  result: string | null;
  source: string | null;
};

const plain = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Words that make a calendar entry an exam, colloquium or hand-in (Slovenian and English). */
const EXAM_WORDS: [RegExp, ExamKind][] = [
  [/\b(kolokvij\w*|vmesn\w* (preverjanj|test)\w*|delni izpit\w*|midterm\w*|kviz\w*|quiz\w*|test(i|a|u|om)?)\b/i, "midterm"],
  [/\b(izpit\w*|exam\w*|pisni|ustni)\b/i, "exam"],
  [/\b(zagovor\w*|oddaj[ae]\w*|predstavitev\w*|seminarsk\w* nalog\w*|hand[- ]?in|deadline|presentation|defen[cs]e)\b/i, "handin"],
];

/** "Kolokvij 1 PIS" → "midterm"; null when the title isn't about an exam or hand-in. */
export function examKind(title: string): ExamKind | null {
  for (const [re, k] of EXAM_WORDS) if (re.test(title)) return k;
  return null;
}

/** A course name from a timetable slot ("Teorije organizacije (e-P-)" → "Teorije organizacije"), or null. */
export function courseFromEvent(title: string, kind?: string) {
  const c = courseOf(title, kind);
  if (!c || c.name.length < 3 || examKind(c.name)) return null;
  return c.name;
}

/** A key for "same course": the course's own name (no form, mode or group) without case, diacritics or punctuation. */
export const courseKeyOf = (name: string) => plain(courseName(name) || name);

/** Same course? "Teorije organizacije (eV-)" and "Teorije organizacije" are. */
export const sameName = (a: string, b: string) => courseKeyOf(a) === courseKeyOf(b);

const LINK_WORDS = new Set(["in", "za", "v", "na", "s", "z", "iz", "ter", "o", "pri", "od", "do", "k", "po", "and", "of", "the", "for", "to", "a"]);

/**
 * One name starts with the other and the rest isn't a number: "Teorije organizacije" (timetable) and
 * "Teorije organizacije in managementa" (AIPS) are one course, "Matematika 1" and "Matematika 2" are not.
 * The shorter name needs two real words, so "Matematika" alone matches nothing.
 */
function startsSame(a: string, b: string) {
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  if (s === l || !l.startsWith(`${s} `)) return false;
  if (s.split(" ").filter((w) => !LINK_WORDS.has(w)).length < 2) return false;
  return !l
    .slice(s.length + 1)
    .split(" ")
    .some((w) => /^(\d+|[ivx]+)$/.test(w));
}

/** The course a name means: the same name, or else the only course whose name starts the same way (see startsSame). */
export function findCourse<T extends { name: string }>(name: string, list: T[]): T | undefined {
  const k = courseKeyOf(name);
  const same = list.find((c) => courseKeyOf(c.name) === k);
  if (same) return same;
  const near = list.filter((c) => startsSame(k, courseKeyOf(c.name)));
  return near.length === 1 ? near[0] : undefined;
}

/**
 * The course an exam title is about: the course's short code as a word ("Kolokvij PIS"), or its name
 * ("Izpit Teorije organizacije", also with Slovenian endings on the last word).
 */
export function matchCourse(text: string, courses: Pick<Course, "id" | "name" | "short">[]): string | null {
  const t = ` ${plain(text)} `;
  let best: { id: string; score: number } | null = null;
  for (const c of courses) {
    const code = (c.short || initials(c.name)).trim();
    let score = 0;
    if (code.length >= 2 && new RegExp(`(^|[^\\p{L}])${code.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\p{L}])`, "u").test(text)) score = 2;
    const words = plain(c.name).split(" ").filter((w) => w.length >= 3);
    if (words.length) {
      // Each word of the name at the start of a word in the text (so "organizacije" finds "organizacija").
      const hits = words.filter((w) => t.includes(` ${w.slice(0, Math.max(3, w.length - 2))}`)).length;
      if (hits === words.length) score = Math.max(score, 3);
    }
    if (score && (!best || score > best.score)) best = { id: c.id, score };
  }
  return best?.id ?? null;
}

/** Whole days from `today` to `day` (both YYYY-MM-DD). */
export function daysUntil(day: string, today: string) {
  return Math.round((Date.parse(`${day}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 864e5);
}

const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Thu 8 Jan". */
export function shortDate(day: string) {
  const d = new Date(`${day}T12:00:00Z`);
  return `${WD[d.getUTCDay()]} ${d.getUTCDate()} ${MON[d.getUTCMonth()]}`;
}

/** The Ljubljana day and time of an instant: { day: "2026-12-21", time: "10:45" }. */
export function localDayTime(iso: string) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Ljubljana", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(new Date(iso))
      .map((x) => [x.type, x.value]),
  );
  return { day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

/** When a class is, with its date: "Mon 21 Dec 10:45 (today)", "Mon 11 Jan 10:45 (in 3 weeks)". */
export function classWhen(iso: string, today: string) {
  const { day, time } = localDayTime(iso);
  const n = daysUntil(day, today);
  const rel = n <= 0 ? "today" : n === 1 ? "tomorrow" : n < 21 ? `in ${n} days` : `in ${Math.round(n / 7)} weeks`;
  return `${shortDate(day)} ${time} (${rel})`;
}

/** "Today 10:00", "Tomorrow", "In 5 days", "In 3 weeks", "2 days ago". */
export function countdown(day: string, today: string, time?: string | null) {
  const n = daysUntil(day, today);
  const at = time ? ` ${time}` : "";
  if (n === 0) return `Today${at}`;
  if (n === 1) return `Tomorrow${at}`;
  if (n < 0) return n === -1 ? "Yesterday" : `${-n} days ago`;
  if (n < 21) return `In ${n} days`;
  return `In ${Math.round(n / 7)} weeks`;
}

/** How close: "now" (today or tomorrow), "soon" (within a week), "later". */
export function urgency(day: string, today: string): "past" | "now" | "soon" | "later" {
  const n = daysUntil(day, today);
  return n < 0 ? "past" : n <= 1 ? "now" : n <= 7 ? "soon" : "later";
}

/**
 * The grade average of passed courses (6–10): weighted by ECTS where every one has ECTS, plus the
 * plain average and the ECTS passed.
 */
export function average(courses: Pick<Course, "status" | "grade" | "ects">[]) {
  const passed = courses.filter((c) => c.status === "passed" && c.grade != null && c.grade >= 6 && c.grade <= 10);
  if (!passed.length) return null;
  const plainAvg = passed.reduce((s, c) => s + c.grade!, 0) / passed.length;
  const withEcts = passed.filter((c) => c.ects && c.ects > 0);
  const ects = withEcts.reduce((s, c) => s + c.ects!, 0);
  const weighted = withEcts.length === passed.length && ects > 0 ? withEcts.reduce((s, c) => s + c.grade! * c.ects!, 0) / ects : null;
  return {
    count: passed.length,
    plain: Math.round(plainAvg * 100) / 100,
    weighted: weighted == null ? null : Math.round(weighted * 100) / 100,
    ects: Math.round(ects * 10) / 10,
    missingEcts: passed.length - withEcts.length,
  };
}

/** Which reminder is due today for an exam on `day`: 7 or 1 days before (the user's choice), else null. */
export function reminderToday(day: string, today: string, offsets: number[]) {
  const n = daysUntil(day, today);
  return offsets.includes(n) ? n : null;
}

/** "Colloquium · PIS", from the title (as the user wrote it) and the course's short code. */
export function examLabel(e: Pick<Exam, "title">, course?: Pick<Course, "name" | "short"> | null) {
  if (!course) return e.title;
  const code = course.short || initials(course.name);
  // Already named in the title, by code or by name ("Izpit - Teorije organizacije").
  if (!code || e.title.includes(code) || plain(e.title).includes(plain(course.name))) return e.title;
  return `${e.title} · ${code}`;
}

/** A course from a pasted list. status: "active" when the list says it isn't passed yet (AIPS); exam: its exam date then. */
export type CourseLine = {
  name: string;
  ects: number | null;
  grade: number | null;
  year: number | null;
  status?: "passed" | "active";
  exam?: string | null;
};

const GRADE_WORDS: [RegExp, number][] = [
  [/\bodli[čc]n[oa]\b|\bexcellent\b/i, 10],
  [/\bprav dobr[oa]\b|\bvery good\b/i, 9],
  [/\bdobr[oa]\b|\bgood\b/i, 7],
  [/\bzadostn[oa]\b|\bsufficient\b/i, 6],
];

/**
 * Passed courses from a pasted list, one per line: "Course; ECTS; grade" (a table copied from the student
 * portal works too: fields split by tabs, ";", "|" or two spaces). Only the name is needed. A number marked
 * "ECTS"/"KT" is the ECTS and one with a grade word ("9 (prav dobro)") or "ocena" is the grade; otherwise the
 * first plain number is the ECTS and the second the grade. Dates and codes are skipped.
 */
export function parseCourseList(text: string): { items: CourseLine[]; bad: { line: number; text: string }[] } {
  if (looksLikeAips(text)) return parseAips(text);
  const items: CourseLine[] = [];
  const bad: { line: number; text: string }[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.replace(/^\s*(?:[-*•·]|\d+[.)](?!\s*(?:letnik|year)\b))\s+/i, "").trim();
    if (!line || line.startsWith("#")) return;
    let fields = line.split(/\s*(?:[;|\t]|\s{2,})\s*/).filter(Boolean);
    // "Statistika 6 9": numbers at the end of a line without separators.
    const tail = fields.length === 1 ? line.match(/^(.*\p{L}.*?)\s+((?:\d{1,2}(?:[.,]\d)?\s*){1,3})$/u) : null;
    if (tail) fields = [tail[1], ...tail[2].trim().split(/\s+/)];
    let name = "";
    let ects: number | null = null;
    let grade: number | null = null;
    let year: number | null = null;
    const plainNums: number[] = [];
    let ok = true;
    for (const f of fields) {
      if (/^\d{1,2}\.\s?\d{1,2}\.\s?\d{2,4}$|^\d{4}-\d{2}-\d{2}$/.test(f)) continue; // a date
      const y = f.match(/^(\d)\.?\s*(letnik|year)$|^(\d)(st|nd|rd|th)\s+year$/i);
      if (y) {
        year = Number(y[1] ?? y[3]);
        continue;
      }
      const num = f.match(/^(\d{1,2}(?:[.,]\d)?)\s*(ects|kt|kred\w*|credits?)?\s*(?:\(([^)]*)\))?$/i);
      const word = GRADE_WORDS.find(([re]) => re.test(f))?.[1];
      if (num) {
        const n = Number(num[1].replace(",", "."));
        if (num[2]) ects = n;
        else if (num[3] && GRADE_WORDS.some(([re]) => re.test(num[3]))) grade = n;
        else plainNums.push(n);
        continue;
      }
      const g = f.match(/^(ocena|grade)\s*:?\s*(\d{1,2})\b/i);
      if (g) {
        grade = Number(g[2]);
        continue;
      }
      if (word && !/\p{L}{4,}.*\p{L}{4,}.*\p{L}{4,}/u.test(f.replace(/\(.*\)/, ""))) {
        grade ??= word;
        continue;
      }
      if (/^[A-Z]{0,4}\d{3,}[A-Z]?$/i.test(f)) continue; // a course code like "1234" or "OMIS101"
      if (!name && /\p{L}{3}/u.test(f)) name = courseName(f).slice(0, 120);
      else if (/\p{L}{3}/u.test(f)) continue; // teacher, programme or other text
      else ok = false;
    }
    for (const n of plainNums) {
      if (ects == null) ects = n;
      else if (grade == null) grade = n;
    }
    if (grade != null && !(Number.isInteger(grade) && grade >= 5 && grade <= 10)) ok = false;
    if (ects != null && !(ects > 0 && ects <= 60)) ok = false;
    if (!name || !ok) bad.push({ line: i + 1, text: line.slice(0, 80) });
    else items.push({ name, ects, grade, year });
  });
  return { items, bad };
}

/** The course list copied from AIPS: blocks with "ECTS:" and "Status UE:" lines. */
export const looksLikeAips = (text: string) => /^\s*status ue\s*:/im.test(text) && /^\s*ects\s*:/im.test(text);

// Short words that are words, not acronyms, in a name written in capitals.
const SHORT_WORDS = new Set([...LINK_WORDS, "pri", "ali", "kot", "del", "ob", "nad", "pod", "med", "an", "on", "at", "by", "or", "in"]);

/** Sentence case for a name in capitals ("PRAVO V ORGANIZACIJI" → "Pravo v organizaciji"); IKT, ERP and II stay. */
export function unshout(name: string) {
  if (/\p{Ll}/u.test(name) || !/\p{Lu}/u.test(name)) return name;
  const words = name.split(/\s+/).filter(Boolean);
  return words
    .map((w, i) => {
      const low = w.toLocaleLowerCase("sl");
      const letters = low.replace(/[^\p{L}]/gu, "");
      // A roman numeral ("II"), but "V" inside a name is the word "v".
      if (/^[ivx]{1,4}$/.test(letters) && i > 0 && (!SHORT_WORDS.has(letters) || i === words.length - 1)) return w;
      if (letters.length >= 2 && letters.length <= 3 && !SHORT_WORDS.has(letters)) return w; // an acronym
      return i === 0 ? low.charAt(0).toLocaleUpperCase("sl") + low.slice(1) : low;
    })
    .join(" ");
}

const AIPS_HEAD = /^(.*\p{L}.*?)\s*\((\d{3,6})\)$/u;
const AIPS_FIELD = /^([\p{L} ]{2,30}?)\s*:\s*(.*)$/u;
const AIPS_PASSED = /^(opravljen[oa]?|priznan[oa]?|passed|completed)$/i;

function aipsDate(v: string) {
  const m = v.match(/^(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})$/);
  if (!m) return null;
  const day = `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  const d = new Date(`${day}T12:00:00Z`);
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === day ? day : null;
}

/**
 * The AIPS course list, block by block: the year ("1"), "NAME (code)", "Datum izpita: 23.12.2026",
 * "Vrsta UE: …", "ECTS: 6", "Status UE: Opravljeno", then the grade ("08") or "-", and maybe "Anketa".
 * A course whose status isn't "Opravljeno" is still active, and its exam date (if any) is its next exam.
 */
export function parseAips(text: string): { items: CourseLine[]; bad: { line: number; text: string }[] } {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const items: CourseLine[] = [];
  const bad: { line: number; text: string }[] = [];
  const isHead = (l: string | undefined) => !!l && AIPS_HEAD.test(l) && !AIPS_FIELD.test(l);
  const nextLine = (i: number) => lines.slice(i + 1).find(Boolean);
  type Block = { name: string; line: number; ects: number | null; grade: number | null; year: number | null; status: string | null; date: string | null };
  let cur: Block | null = null;
  let year: number | null = null;
  let afterStatus = false;
  const finish = () => {
    if (!cur) return;
    const passed = cur.status != null && AIPS_PASSED.test(cur.status) && cur.grade !== 5;
    const grade = cur.grade != null && cur.grade >= 5 && cur.grade <= 10 ? cur.grade : null;
    if (cur.name.length < 3) bad.push({ line: cur.line, text: cur.name.slice(0, 80) });
    else
      items.push({
        name: cur.name,
        ects: cur.ects,
        grade: passed ? grade : null,
        year: cur.year,
        status: passed ? "passed" : "active",
        exam: passed ? null : cur.date,
      });
    cur = null;
  };
  lines.forEach((l, i) => {
    if (!l) return;
    if (isHead(l)) {
      finish();
      const raw = l.match(AIPS_HEAD)![1].trim();
      cur = { name: unshout(courseName(raw) || raw).slice(0, 120), line: i + 1, ects: null, grade: null, year, status: null, date: null };
      year = null;
      afterStatus = false;
      return;
    }
    // The year of study stands alone on the line before a course.
    if (/^[1-6]$/.test(l) && isHead(nextLine(i))) {
      year = Number(l);
      afterStatus = false;
      return;
    }
    if (!cur) return;
    const f = l.match(AIPS_FIELD);
    if (f) {
      const key = plain(f[1]);
      const v = f[2].trim();
      afterStatus = false;
      if (key === "datum izpita" || key === "exam date") cur.date = aipsDate(v);
      else if (key === "ects" || key === "kt") {
        const n = Number(v.replace(",", "."));
        cur.ects = n > 0 && n <= 60 ? n : null;
      } else if (key === "status ue" || key === "status") {
        cur.status = v;
        afterStatus = true;
      } else if (key === "ocena" || key === "grade") {
        const n = Number(v);
        if (Number.isInteger(n) && v) cur.grade = n;
      }
      return;
    }
    // The line after the status: the grade ("08") or "-" for none.
    if (afterStatus) {
      afterStatus = false;
      if (/^\d{1,2}$/.test(l)) cur.grade = Number(l);
    }
  });
  finish();
  return { items, bad };
}
