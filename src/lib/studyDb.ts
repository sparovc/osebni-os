import { db } from "./db";
import { loadUserEvents, TZ, type CalEvent } from "./calendars";
import { average, courseFromEvent, courseKeyOf, examKind, matchCourse, type Course, type Exam, type ExamKind } from "./study";
import { courseName, initials } from "./titles";

export type StudyPrefs = { remind: number[]; ignored: string[] };
export const REMIND_OPTIONS = [7, 3, 1];

export function cleanStudyPrefs(v: unknown): StudyPrefs {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const remind = Array.isArray(o.remind) ? REMIND_OPTIONS.filter((n) => (o.remind as unknown[]).map(Number).includes(n)) : [7, 1];
  const ignored = Array.isArray(o.ignored) ? o.ignored.filter((x): x is string => typeof x === "string").map((x) => x.slice(0, 300)).slice(-200) : [];
  return { remind, ignored };
}

export const localDay = (d = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(d);
const hm = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
const dayOf = (e: CalEvent) => (e.allDay ? e.start.slice(0, 10) : localDay(new Date(e.start)));

/** The key of a calendar entry offered as an exam, so it's offered once (added or ignored). */
const examKey = (e: CalEvent) => `cal:${e.id}`.slice(0, 300);
const courseKey = (name: string) => `course:${courseKeyOf(name)}`.slice(0, 300);

type Sql = Awaited<ReturnType<typeof db>>;
type CourseRow = Omit<Course, "ects"> & { ects: string | null };
const readCourses = async (sql: Sql, userId: string): Promise<Course[]> =>
  (
    await sql<CourseRow[]>`
      select id, name, short, ects, year, status, grade, link, note from courses where user_id = ${userId} order by status, name`
  ).map((c) => ({ ...c, ects: c.ects == null ? null : Number(c.ects) }));

/**
 * P-, eP-, V- and eV- are forms of one course: courses added under a form's name ("Teorije organizacije (eV-)")
 * become one course with the plain name. The kept one is the one with a grade or the most details; the others'
 * details fill its gaps, their exams move to it, and they are deleted. True when anything changed.
 */
export async function mergeCourses(sql: Sql, userId: string, list: Course[]) {
  const groups = new Map<string, Course[]>();
  for (const c of list) {
    const k = courseKeyOf(c.name);
    groups.set(k, [...(groups.get(k) ?? []), c]);
  }
  const worth = (c: Course) => (c.grade != null ? 8 : 0) + (c.status === "passed" ? 4 : 0) + (c.ects ? 2 : 0) + (c.link ? 1 : 0) + (c.note ? 1 : 0);
  let changed = false;
  for (const g of groups.values()) {
    const [keep, ...rest] = [...g].sort((a, b) => worth(b) - worth(a));
    const patch: Record<string, unknown> = {};
    const name = courseName(keep.name);
    if (name && name !== keep.name && name.length >= 3) {
      patch.name = name;
      if (!keep.short || keep.short === initials(keep.name).slice(0, 16)) patch.short = initials(name).slice(0, 16);
    }
    // A short code never carries a form either: "eP-TO" → "TO".
    const short = (patch.short as string | undefined) ?? keep.short;
    const bare = short?.replace(/^\s*(?:e\s*-?\s*)?(?:P|V)\s*-\s*(?=\S)/i, "");
    if (short && bare && bare !== short) patch.short = bare;
    for (const r of rest)
      for (const f of ["ects", "year", "grade", "link", "note"] as const)
        if (keep[f] == null && patch[f] == null && r[f] != null) patch[f] = r[f];
    if (patch.grade != null && Number(patch.grade) >= 6) patch.status = "passed";
    if (!rest.length && !Object.keys(patch).length) continue;
    changed = true;
    const ids = rest.map((r) => r.id);
    await sql.begin(async (tx) => {
      if (Object.keys(patch).length) await tx`update courses set ${tx(patch)} where id = ${keep.id} and user_id = ${userId}`;
      if (ids.length) {
        await tx`update exams set course_id = ${keep.id} where user_id = ${userId} and course_id = any(${ids}::uuid[])`;
        await tx`delete from courses where user_id = ${userId} and id = any(${ids}::uuid[])`;
      }
    });
  }
  return changed;
}

/** The first day of last academic year (1 September), so courses whose classes are already over show up too. */
export function studyFrom(today: string) {
  const [y, m] = today.split("-").map(Number);
  return `${(m >= 9 ? y : y - 1) - 1}-09-01`;
}

export type Deadline = { id: string; title: string; day: string; time: string | null };
export type ExamSuggestion = {
  key: string;
  title: string;
  kind: ExamKind;
  day: string;
  time: string | null;
  place: string | null;
  course_id: string | null;
};
/** A course seen in the timetable: classes still coming (slots) and already held (past, the last on `last`). */
export type CourseSuggestion = { name: string; short: string; slots: number; past: number; last: string | null };
export type NextClass = { start: string; code: string; place: string | null };

/** Everything for the Study tab; withCalendar = false (the Today card) skips reading the calendars. */
export async function loadStudy(userId: string, withCalendar = true) {
  const sql = await db();
  const today = localDay();
  let list = await readCourses(sql, userId);
  if (await mergeCourses(sql, userId, list).catch(() => false)) list = await readCourses(sql, userId);
  const exams = await sql<Exam[]>`
    select id, course_id, title, kind, to_char(day, 'YYYY-MM-DD') as day, time, place, note, done, result, source
    from exams where user_id = ${userId} and (not done or day >= ${today}::date - 30) order by day, time nulls first`;
  const deadlines = await sql<Deadline[]>`
    select id, title, to_char(day, 'YYYY-MM-DD') as day, time from tasks
    where user_id = ${userId} and not done and source is not null and day between ${today}::date and ${today}::date + 60
    order by day, time nulls first limit 40`;
  const [u] = await sql<{ study_prefs: unknown }[]>`select study_prefs from users where id = ${userId}`;
  const prefs = cleanStudyPrefs(u?.study_prefs);

  // What the calendar knows: classes (for courses and "next class") and entries that look like exams.
  let events: CalEvent[] = [];
  let calendarError: string | null = null;
  try {
    if (withCalendar) {
      const from = studyFrom(today);
      const back = Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 864e5);
      events = (await loadUserEvents(userId, back + 150, from)).events;
    }
  } catch (e) {
    calendarError = e instanceof Error ? e.message : String(e);
  }
  const taken = new Set(exams.map((x) => x.source).filter(Boolean));
  const ignored = new Set(prefs.ignored);
  const examSuggestions: ExamSuggestion[] = [];
  const found = new Map<string, CourseSuggestion>();
  const next: Record<string, NextClass> = {};
  const nowIso = new Date().toISOString();
  for (const e of events) {
    const day = dayOf(e);
    const kind = examKind(e.title);
    if (kind && day >= today && !taken.has(examKey(e)) && !ignored.has(examKey(e))) {
      examSuggestions.push({
        key: examKey(e),
        title: e.title.slice(0, 160),
        kind,
        day,
        time: e.allDay ? null : hm(e.start),
        place: e.location?.slice(0, 160) ?? null,
        course_id: matchCourse(e.title, list),
      });
      continue;
    }
    const name = courseFromEvent(e.title, e.kind);
    if (!name) continue;
    const course = list.find((c) => courseKeyOf(c.name) === courseKeyOf(name));
    if (course) {
      if (!e.allDay && e.start >= nowIso && !next[course.id])
        next[course.id] = { start: e.start, code: e.kind === "exercise" ? "V" : e.kind === "electure" ? "eP" : "P", place: e.location ?? null };
    } else if (!ignored.has(courseKey(name))) {
      const k = courseKeyOf(name);
      const f = found.get(k) ?? { name, short: initials(name), slots: 0, past: 0, last: null };
      if (day >= today) f.slots++;
      else {
        f.past++;
        if (!f.last || day > f.last) f.last = day;
      }
      found.set(k, f);
    }
  }
  return {
    today,
    courses: list,
    exams,
    deadlines,
    next,
    average: average(list),
    prefs,
    suggestions: {
      // Courses with classes still coming first, then those already over (most recent first).
      courses: [...found.values()]
        .sort((a, b) => Number(b.slots > 0) - Number(a.slots > 0) || b.slots - a.slots || (b.last ?? "").localeCompare(a.last ?? ""))
        .slice(0, 30),
      exams: examSuggestions.slice(0, 20),
    },
    calendarError,
  };
}

export { courseKey };
