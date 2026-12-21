import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { bad, body, DAY_RE, optTime, str, UUID_RE } from "@/lib/http";
import { normalizeCalendarUrl } from "@/lib/safeFetch";
import { courseKeyOf, EXAM_KINDS, findCourse, type ExamKind } from "@/lib/study";
import { cleanStudyPrefs, courseKey, loadStudy, localDay } from "@/lib/studyDb";
import { initials } from "@/lib/titles";

export const dynamic = "force-dynamic";

const LIMITS = { courses: 80, exams: 300 };
const STATUSES = ["active", "passed", "other"];

/** Checks a course's fields; only those in the body when updating. Returns the columns or an error. */
function courseFields(b: Record<string, unknown>, partial: boolean): Record<string, unknown> | string {
  const out: Record<string, unknown> = {};
  if (!partial || "name" in b) {
    const n = str(b.name, 120);
    if (!n) return "Give the course a name.";
    out.name = n;
  }
  if ("short" in b || !partial) out.short = str(b.short, 16) || (out.name ? initials(out.name as string).slice(0, 16) : null);
  if ("ects" in b) {
    const v = b.ects === "" || b.ects == null ? null : Number(String(b.ects).replace(",", "."));
    if (v !== null && !(v > 0 && v <= 60)) return "ECTS should be a number like 6.";
    out.ects = v;
  }
  if ("year" in b) {
    const v = b.year === "" || b.year == null ? null : Number(b.year);
    if (v !== null && !(Number.isInteger(v) && v >= 1 && v <= 6)) return "Year of study should be 1 to 6.";
    out.year = v;
  }
  if ("status" in b) {
    if (!STATUSES.includes(b.status as string)) return "Unknown status.";
    out.status = b.status;
  }
  if ("grade" in b) {
    const v = b.grade === "" || b.grade == null ? null : Number(b.grade);
    if (v !== null && !(Number.isInteger(v) && v >= 5 && v <= 10)) return "A grade is 5 to 10.";
    out.grade = v;
    if (v !== null && v >= 6 && !("status" in b)) out.status = "passed";
    if (v === 5 && b.status === "passed") out.status = "active"; // a 5 is not a pass
  }
  if ("link" in b) {
    const l = str(b.link, 500);
    const u = l ? normalizeCalendarUrl(l) : null;
    if (l && !u) return "The link must start with https://.";
    out.link = u ? u.toString() : null;
  }
  if ("note" in b) out.note = str(b.note, 500) || null;
  return out;
}

async function courseOk(sql: Awaited<ReturnType<typeof db>>, userId: string, id: unknown) {
  if (id == null || id === "") return null;
  if (typeof id !== "string" || !UUID_RE.test(id)) return undefined;
  const [c] = await sql`select id from courses where id = ${id} and user_id = ${userId}`;
  return c ? id : undefined;
}

/** Checks an exam's fields; only those in the body when updating. */
async function examFields(
  sql: Awaited<ReturnType<typeof db>>,
  userId: string,
  b: Record<string, unknown>,
  partial: boolean,
): Promise<Record<string, unknown> | string> {
  const out: Record<string, unknown> = {};
  if (!partial || "title" in b) {
    const t = str(b.title, 160);
    if (!t) return "What is it? E.g. “Colloquium 1”.";
    out.title = t;
  }
  if (!partial || "day" in b) {
    if (typeof b.day !== "string" || !DAY_RE.test(b.day)) return "Pick a date.";
    out.day = b.day;
  }
  if ("time" in b) {
    const t = optTime(b.time);
    if (t === undefined) return "Time should look like 10:00.";
    out.time = t;
  }
  if (!partial || "kind" in b) {
    const k = (b.kind ?? "exam") as ExamKind;
    if (!EXAM_KINDS.some((x) => x.id === k)) return "Unknown kind.";
    out.kind = k;
  }
  if ("course_id" in b) {
    const c = await courseOk(sql, userId, b.course_id);
    if (c === undefined) return "Unknown course.";
    out.course_id = c;
  }
  if ("place" in b) out.place = str(b.place, 160) || null;
  if ("note" in b) out.note = str(b.note, 500) || null;
  if ("result" in b) out.result = str(b.result, 80) || null;
  if ("done" in b) out.done = b.done === true;
  return out;
}

/**
 * Courses, exams, e-classroom deadlines, the grade average and what the calendar suggests.
 * ?only=upcoming (the Today card) leaves out the calendar.
 */
export async function GET(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  return Response.json(await loadStudy(u.id, new URL(req.url).searchParams.get("only") !== "upcoming"));
}

/**
 * { type: "course", ...fields } · { type: "courses", names: [...] } (from the timetable) ·
 * { type: "exam", ...fields, source? } (source = a calendar suggestion's key).
 */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  const sql = await db();
  if (b.type === "course" || b.type === "courses") {
    const existing = await sql<{ id: string; name: string; ects: string | null; grade: number | null; year: number | null; status: string }[]>`
      select id, name, ects, grade, year, status from courses where user_id = ${u.id}`;
    // names: from the timetable; items: a pasted list ({ name, ects, grade, year, status?, exam? }). A pasted line
    // without a status is a passed course; AIPS says "active" for one not passed yet and gives its exam date.
    const pasted = b.type === "courses" && Array.isArray(b.items);
    const raw: Record<string, unknown>[] =
      b.type === "courses"
        ? pasted
          ? (b.items as unknown[])
              .filter((x): x is Record<string, unknown> => !!x && typeof x === "object")
              .map((x) => ({ ...x, status: x.status === "active" ? "active" : "passed" }))
          : (Array.isArray(b.names) ? b.names : []).map((name) => ({ name }))
        : [b];
    const items = raw.slice(0, 60);
    if (!items.length) return bad("Nothing to add.");
    const today = localDay();
    const rows: Record<string, unknown>[] = [];
    const updates: { id: string; f: Record<string, unknown> }[] = [];
    // Upcoming exams from the list: for a course you have (id) or one added now (name).
    const exams: { id?: string; name?: string; day: string }[] = [];
    const seen = new Set<string>();
    for (const it of items) {
      const examDay = pasted && it.status === "active" && typeof it.exam === "string" && DAY_RE.test(it.exam) && it.exam >= today ? it.exam : null;
      const f = courseFields(it, false);
      if (typeof f === "string") return bad(items.length > 1 ? `${String(it.name ?? "").slice(0, 60)}: ${f}` : f);
      const key = courseKeyOf(f.name as string);
      if (seen.has(key)) continue;
      seen.add(key);
      const same = findCourse(f.name as string, existing);
      if (!same) {
        // Every row needs the same columns for one insert.
        rows.push({
          user_id: u.id,
          name: f.name,
          short: f.short ?? null,
          ects: f.ects ?? null,
          year: f.year ?? null,
          status: f.status ?? "active",
          grade: f.grade ?? null,
          link: f.link ?? null,
          note: f.note ?? null,
        });
        if (examDay) exams.push({ name: f.name as string, day: examDay });
        continue;
      }
      if (b.type === "course") return bad(`“${same.name}” is already in your courses.`);
      // A pasted line for a course you have fills in what it lacks (ECTS, grade, year) and marks it passed if it is.
      const fill: Record<string, unknown> = {};
      if (same.ects == null && f.ects != null) fill.ects = f.ects;
      if (same.grade == null && f.grade != null) fill.grade = f.grade;
      if (same.year == null && f.year != null) fill.year = f.year;
      if (pasted && f.status === "passed" && same.status !== "passed" && (f.grade == null || Number(f.grade) >= 6)) fill.status = "passed";
      if (Object.keys(fill).length) updates.push({ id: same.id, f: fill });
      if (examDay) exams.push({ id: same.id, day: examDay });
    }
    if (existing.length + rows.length > LIMITS.courses) return bad(`At most ${LIMITS.courses} courses.`);
    await sql.begin(async (tx) => {
      const added = rows.length ? await tx<{ id: string; name: string }[]>`insert into courses ${tx(rows)} returning id, name` : [];
      for (const x of updates) await tx`update courses set ${tx(x.f)} where id = ${x.id} and user_id = ${u.id}`;
      if (!exams.length) return;
      // One exam per course and day: an exam you already have that day (from the calendar or by hand) is enough.
      const have = await tx<{ course_id: string | null; day: string; source: string | null }[]>`
        select course_id, to_char(day, 'YYYY-MM-DD') as day, source from exams where user_id = ${u.id}`;
      if (have.length + exams.length > LIMITS.exams) return;
      const examRows = exams
        .map((x) => {
          const course = x.id ? existing.find((c) => c.id === x.id) : added.find((c) => c.name === x.name);
          if (!course) return null;
          const source = `aips:${courseKeyOf(course.name)}:${x.day}`.slice(0, 300);
          if (have.some((h) => h.source === source || (h.course_id === course.id && h.day === x.day))) return null;
          return { user_id: u.id, course_id: course.id, title: "Exam", kind: "exam", day: x.day, source };
        })
        .filter((x) => x !== null);
      if (examRows.length) await tx`insert into exams ${tx(examRows)}`;
    });
    return Response.json(await loadStudy(u.id));
  }
  if (b.type === "exam") {
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from exams where user_id = ${u.id}`;
    if (n >= LIMITS.exams) return bad(`At most ${LIMITS.exams} exams. Delete old ones first.`);
    const f = await examFields(sql, u.id, b, false);
    if (typeof f === "string") return bad(f);
    const source = typeof b.source === "string" && /^cal:.{1,296}$/.test(b.source) ? b.source : null;
    await sql`insert into exams ${sql({ ...f, user_id: u.id, source })} on conflict do nothing`;
    return Response.json(await loadStudy(u.id));
  }
  return bad("Unknown type.");
}

/** { type: "course" | "exam", id, ...fields }. */
export async function PATCH(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  if (typeof b.id !== "string" || !UUID_RE.test(b.id)) return bad("Unknown item.");
  const sql = await db();
  if (b.type === "course") {
    const f = courseFields(b, true);
    if (typeof f === "string") return bad(f);
    if (!Object.keys(f).length) return bad("Nothing to change.");
    const r = await sql`update courses set ${sql(f)} where id = ${b.id} and user_id = ${u.id} returning id`;
    if (!r.length) return bad("Unknown course.", 404);
  } else if (b.type === "exam") {
    const f = await examFields(sql, u.id, b, true);
    if (typeof f === "string") return bad(f);
    if (!Object.keys(f).length) return bad("Nothing to change.");
    const r = await sql`update exams set ${sql(f)} where id = ${b.id} and user_id = ${u.id} returning id`;
    if (!r.length) return bad("Unknown exam.", 404);
  } else return bad("Unknown type.");
  return Response.json(await loadStudy(u.id));
}

/** ?type=course|exam&id=… */
export async function DELETE(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const q = new URL(req.url).searchParams;
  const id = q.get("id") ?? "";
  if (!UUID_RE.test(id)) return bad("Unknown item.");
  const sql = await db();
  if (q.get("type") === "course") await sql`delete from courses where id = ${id} and user_id = ${u.id}`;
  else if (q.get("type") === "exam") await sql`delete from exams where id = ${id} and user_id = ${u.id}`;
  else return bad("Unknown type.");
  return Response.json(await loadStudy(u.id));
}

/** { remind?: [7, 1], ignore?: "cal:…" | course name }: reminders, and suggestions not to offer again. */
export async function PUT(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  const sql = await db();
  const [r] = await sql<{ study_prefs: unknown }[]>`select study_prefs from users where id = ${u.id}`;
  const p = cleanStudyPrefs(r?.study_prefs);
  if ("remind" in b) p.remind = cleanStudyPrefs({ remind: b.remind }).remind;
  if (typeof b.ignore === "string" && b.ignore.trim()) {
    const key = b.ignore.startsWith("cal:") ? b.ignore.slice(0, 300) : courseKey(b.ignore.trim());
    p.ignored = [...p.ignored.filter((x) => x !== key), key].slice(-200);
  }
  await sql`update users set study_prefs = ${sql.json(p)} where id = ${u.id}`;
  return Response.json(await loadStudy(u.id));
}
