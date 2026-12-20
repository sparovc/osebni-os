import { db } from "./db";
import { loadUserEvents, TZ, type CalEvent } from "./calendars";
import { average, courseFromEvent, examKind, matchCourse, sameName, type Course, type Exam, type ExamKind } from "./study";
import { initials } from "./titles";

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
const courseKey = (name: string) => `course:${name.toLowerCase()}`.slice(0, 300);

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
export type CourseSuggestion = { name: string; short: string; slots: number };
export type NextClass = { start: string; code: string; place: string | null };

/** Everything for the Study tab; withCalendar = false (the Today card) skips reading the calendars. */
export async function loadStudy(userId: string, withCalendar = true) {
  const sql = await db();
  const today = localDay();
  const courses = await sql<(Omit<Course, "ects"> & { ects: string | null })[]>`
    select id, name, short, ects, year, status, grade, link, note from courses where user_id = ${userId} order by status, name`;
  const list: Course[] = courses.map((c) => ({ ...c, ects: c.ects == null ? null : Number(c.ects) }));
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
    if (withCalendar) events = (await loadUserEvents(userId, 150)).events;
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
    const course = list.find((c) => sameName(c.name, name));
    if (course) {
      if (!e.allDay && e.start >= nowIso && !next[course.id])
        next[course.id] = { start: e.start, code: e.kind === "exercise" ? "V" : e.kind === "electure" ? "eP" : "P", place: e.location ?? null };
    } else if (!ignored.has(courseKey(name))) {
      const k = name.toLowerCase();
      const f = found.get(k) ?? { name, short: initials(name), slots: 0 };
      f.slots++;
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
      courses: [...found.values()].sort((a, b) => b.slots - a.slots).slice(0, 20),
      exams: examSuggestions.slice(0, 20),
    },
    calendarError,
  };
}

export { courseKey };
