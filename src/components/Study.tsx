"use client";

import { useEffect, useState } from "react";
import { EXAM_KINDS, classWhen, countdown, examLabel, findCourse, parseCourseList, shortDate, urgency, type Course, type Exam, type ExamKind } from "@/lib/study";
import type { CourseSuggestion, Deadline, ExamSuggestion, NextClass, StudyPrefs } from "@/lib/studyDb";

type Avg = { count: number; plain: number; weighted: number | null; ects: number; missingEcts: number } | null;
type Data = {
  today: string;
  courses: Course[];
  exams: Exam[];
  deadlines: Deadline[];
  next: Record<string, NextClass>;
  average: Avg;
  prefs: StudyPrefs;
  suggestions: { courses: CourseSuggestion[]; exams: ExamSuggestion[] };
  calendarError: string | null;
};
type Act = (method: string, body?: unknown, query?: string) => Promise<string>;

async function send(method: string, url: string, body?: unknown) {
  const r = await fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "That didn't work. Try again.");
  return j;
}

const KIND_LABEL = Object.fromEntries(EXAM_KINDS.map((k) => [k.id, k.label])) as Record<ExamKind, string>;
const CODE_LABEL: Record<string, string> = { P: "Lecture", eP: "E-lecture", V: "Tutorial" };

type Item =
  | { type: "exam"; day: string; time: string | null; exam: Exam }
  | { type: "deadline"; day: string; time: string | null; deadline: Deadline };

/** Exams and e-classroom deadlines from today on, soonest first. */
function upcoming(d: Data): Item[] {
  return [
    ...d.exams.filter((x) => !x.done && x.day >= d.today).map((exam) => ({ type: "exam" as const, day: exam.day, time: exam.time, exam })),
    ...d.deadlines.map((deadline) => ({ type: "deadline" as const, day: deadline.day, time: deadline.time, deadline })),
  ].sort((a, b) => a.day.localeCompare(b.day) || (a.time ?? "").localeCompare(b.time ?? ""));
}

/**
 * Study: what's coming (colloquia, exams, hand-ins and e-classroom deadlines) with a countdown,
 * the courses with ECTS, grades and the average, and suggestions from the calendar.
 */
export default function Study() {
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    send("GET", "/api/study")
      .then(setData)
      .catch((e) => setErr(e.message));
  }, []);
  const act: Act = async (method, body, query = "") => {
    try {
      setData(await send(method, `/api/study${query}`, body));
      return "";
    } catch (e) {
      return (e as Error).message;
    }
  };
  if (!data)
    return (
      <div className="single study">
        <section className="card">
          <h2>Study</h2>
          <p className={err ? "err" : "muted"}>{err || "Loading…"}</p>
        </section>
      </div>
    );
  return (
    <div className="single study">
      <ComingUp data={data} act={act} />
      <Courses data={data} act={act} />
    </div>
  );
}

/* ---------- coming up ---------- */

function ComingUp({ data, act }: { data: Data; act: Act }) {
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  // Ticks change at once; the server's answer follows.
  const [remind, setRemind] = useState(data.prefs.remind);
  useEffect(() => setRemind(data.prefs.remind), [data.prefs.remind]);
  const items = upcoming(data);
  const course = (id: string | null) => data.courses.find((c) => c.id === id) ?? null;
  const past = data.exams.filter((x) => x.done || x.day < data.today).sort((a, b) => b.day.localeCompare(a.day));
  return (
    <section className="card st-up">
      <div className="st-head">
        <h2>Coming up · {items.length}</h2>
        <button className="btn" onClick={() => setAdding((a) => !a)} aria-expanded={adding}>
          {adding ? "Close" : "+ Add exam"}
        </button>
      </div>
      {adding && (
        <ExamForm
          courses={data.courses}
          onSave={async (f) => {
            const e = await act("POST", { type: "exam", ...f });
            if (!e) setAdding(false);
            return e;
          }}
        />
      )}
      {msg && <p className="err">{msg}</p>}
      {items.length ? (
        <ul className="list st-list">
          {items.map((it) =>
            it.type === "exam" ? (
              <ExamRow
                key={it.exam.id}
                exam={it.exam}
                course={course(it.exam.course_id)}
                courses={data.courses}
                today={data.today}
                open={openId === it.exam.id}
                onOpen={() => setOpenId(openId === it.exam.id ? null : it.exam.id)}
                act={act}
              />
            ) : (
              <li key={`d${it.deadline.id}`} className="st-row">
                <span className={`st-when ${urgency(it.day, data.today)}`}>{countdown(it.day, data.today)}</span>
                <span className="st-t">
                  <b>{it.deadline.title}</b>
                  <small className="muted">
                    {shortDate(it.day)}
                    {it.time ? ` ${it.time}` : ""} · e-classroom deadline (in Tasks)
                  </small>
                </span>
              </li>
            ),
          )}
        </ul>
      ) : (
        <p className="muted">Nothing coming up. Add a colloquium or exam, or take one from your calendar below.</p>
      )}

      {data.suggestions.exams.length > 0 && (
        <div className="st-sugg">
          <h3>From your calendar</h3>
          <ul className="list">
            {data.suggestions.exams.map((s) => {
              const c = course(s.course_id);
              return (
                <li key={s.key}>
                  <span className="st-t">
                    <b>{s.title}</b>
                    <small className="muted">
                      {shortDate(s.day)}
                      {s.time ? ` ${s.time}` : ""}
                      {s.place ? ` · ${s.place}` : ""} · {KIND_LABEL[s.kind]}
                      {c ? ` · ${c.short || c.name}` : ""}
                    </small>
                  </span>
                  <span className="row-btns">
                    <button
                      className="btn"
                      onClick={async () =>
                        setMsg(
                          await act("POST", {
                            type: "exam",
                            title: s.title,
                            kind: s.kind,
                            day: s.day,
                            time: s.time,
                            place: s.place,
                            course_id: s.course_id,
                            source: s.key,
                          }),
                        )
                      }
                    >
                      Add
                    </button>
                    <button className="btn ghost" onClick={async () => setMsg(await act("PUT", { ignore: s.key }))}>
                      Not an exam
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <div className="st-remind">
        <span className="small">Push reminder before an exam:</span>
        {[7, 3, 1].map((n) => (
          <label key={n} className="st-check">
            <input
              type="checkbox"
              checked={remind.includes(n)}
              onChange={async (e) => {
                const next = e.target.checked ? [...remind, n] : remind.filter((x) => x !== n);
                setRemind(next);
                setMsg(await act("PUT", { remind: next }));
              }}
            />
            {n === 1 ? "1 day" : `${n} days`}
          </label>
        ))}
      </div>

      {past.length > 0 && (
        <details className="st-past">
          <summary>Done and past · {past.length}</summary>
          <ul className="list st-list">
            {past.map((x) => (
              <ExamRow
                key={x.id}
                exam={x}
                course={course(x.course_id)}
                courses={data.courses}
                today={data.today}
                open={openId === x.id}
                onOpen={() => setOpenId(openId === x.id ? null : x.id)}
                act={act}
              />
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

type ExamDraft = { title: string; kind: ExamKind; day: string; time: string; place: string; course_id: string; note: string };

function ExamForm({ courses, exam, onSave }: { courses: Course[]; exam?: Exam; onSave: (f: Record<string, unknown>) => Promise<string> }) {
  const [f, setF] = useState<ExamDraft>({
    title: exam?.title ?? "",
    kind: exam?.kind ?? "midterm",
    day: exam?.day ?? "",
    time: exam?.time ?? "",
    place: exam?.place ?? "",
    course_id: exam?.course_id ?? "",
    note: exam?.note ?? "",
  });
  const [err, setErr] = useState("");
  const set = (k: keyof ExamDraft) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <form
      className="st-form"
      onSubmit={async (e) => {
        e.preventDefault();
        setErr(await onSave({ ...f, course_id: f.course_id || null }));
      }}
    >
      <label>
        What
        <input value={f.title} onChange={set("title")} placeholder="Colloquium 1" maxLength={160} required />
      </label>
      <label>
        Course
        <select value={f.course_id} onChange={set("course_id")}>
          <option value="">—</option>
          {courses
            .filter((c) => c.status === "active" || c.id === f.course_id)
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
        </select>
      </label>
      <label>
        Kind
        <select value={f.kind} onChange={set("kind")}>
          {EXAM_KINDS.map((k) => (
            <option key={k.id} value={k.id}>
              {k.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        Date
        <input type="date" value={f.day} onChange={set("day")} required />
      </label>
      <label>
        Time
        <input type="time" value={f.time} onChange={set("time")} />
      </label>
      <label>
        Room
        <input value={f.place} onChange={set("place")} placeholder="P1" maxLength={160} />
      </label>
      <label className="wide">
        Note
        <input value={f.note} onChange={set("note")} placeholder="Chapters 1–4, calculator allowed" maxLength={500} />
      </label>
      {err && <p className="err wide">{err}</p>}
      <button className="btn wide">{exam ? "Save" : "Add"}</button>
    </form>
  );
}

function ExamRow(props: {
  exam: Exam;
  course: Course | null;
  courses: Course[];
  today: string;
  open: boolean;
  onOpen: () => void;
  act: Act;
}) {
  const { exam: x, course, open, act } = props;
  const [editing, setEditing] = useState(false);
  const [result, setResult] = useState(x.result ?? "");
  const [msg, setMsg] = useState("");
  const u = x.done ? "past" : urgency(x.day, props.today);
  return (
    <li className={`st-row${open ? " open" : ""}`}>
      <button className="st-sum as-link" onClick={props.onOpen} aria-expanded={open}>
        <span className={`st-when ${u}`}>{x.done ? "Done" : countdown(x.day, props.today)}</span>
        <span className="st-t">
          <b>{examLabel(x, course)}</b>
          <small className="muted">
            {shortDate(x.day)}
            {x.time ? ` ${x.time}` : ""}
            {x.place ? ` · ${x.place}` : ""} · {KIND_LABEL[x.kind]}
            {x.result ? ` · ${x.result}` : ""}
          </small>
        </span>
      </button>
      {open &&
        (editing ? (
          <ExamForm
            courses={props.courses}
            exam={x}
            onSave={async (f) => {
              const e = await act("PATCH", { type: "exam", id: x.id, ...f });
              if (!e) setEditing(false);
              return e;
            }}
          />
        ) : (
          <div className="st-body">
            {course && <p className="small">{course.name}</p>}
            {x.note && <p className="small">{x.note}</p>}
            {(x.done || x.day <= props.today) && (
              <label className="st-result">
                Result
                <input value={result} onChange={(e) => setResult(e.target.value)} placeholder="e.g. 78 % or 9" maxLength={80} />
                <button className="btn ghost" onClick={async () => setMsg(await act("PATCH", { type: "exam", id: x.id, result }))}>
                  Save
                </button>
              </label>
            )}
            <div className="row-btns">
              <button className="btn" onClick={async () => setMsg(await act("PATCH", { type: "exam", id: x.id, done: !x.done }))}>
                {x.done ? "Not done yet" : "Done ✓"}
              </button>
              <button className="btn ghost" onClick={() => setEditing(true)}>
                Edit
              </button>
              {course?.link && (
                <a className="btn ghost" href={course.link} target="_blank" rel="noopener noreferrer">
                  E-classroom ↗
                </a>
              )}
              <button
                className="btn ghost danger"
                onClick={async () => {
                  if (confirm(`Delete “${x.title}”?`)) setMsg(await act("DELETE", undefined, `?type=exam&id=${x.id}`));
                }}
              >
                Delete
              </button>
            </div>
            {msg && <p className="err">{msg}</p>}
          </div>
        ))}
    </li>
  );
}

/* ---------- courses ---------- */

function Courses({ data, act }: { data: Data; act: Act }) {
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const a = data.average;
  const groups: [string, Course[]][] = [
    ["This semester", data.courses.filter((c) => c.status === "active")],
    ["Passed", data.courses.filter((c) => c.status === "passed")],
    ["Other", data.courses.filter((c) => c.status === "other")],
  ];
  const coming = data.suggestions.courses.filter((s) => s.slots > 0);
  const over = data.suggestions.courses.filter((s) => s.slots === 0);
  return (
    <section className="card st-courses">
      <div className="st-head">
        <h2>Courses · {data.courses.length}</h2>
        <button className="btn" onClick={() => setAdding((x) => !x)} aria-expanded={adding}>
          {adding ? "Close" : "+ Add course"}
        </button>
      </div>
      {a ? (
        <p className="st-avg">
          <span>
            <b>{(a.weighted ?? a.plain).toFixed(2)}</b> <small className="muted">{a.weighted != null ? "average, weighted by ECTS" : "average"}</small>
          </span>
          <span>
            <b>{a.ects}</b> <small className="muted">ECTS passed</small>
          </span>
          <span>
            <b>{a.count}</b> <small className="muted">{a.count === 1 ? "course" : "courses"} passed</small>
          </span>
        </p>
      ) : (
        <p className="muted small">Add the grade of a passed course to see your average.</p>
      )}
      {a && a.missingEcts > 0 && <p className="muted small">{a.missingEcts} passed course(s) without ECTS: the average isn&apos;t weighted.</p>}
      {adding && (
        <CourseForm
          onSave={async (f) => {
            const e = await act("POST", { type: "course", ...f });
            if (!e) setAdding(false);
            return e;
          }}
        />
      )}
      {coming.length > 0 && (
        <div className="st-sugg">
          <h3>From your timetable</h3>
          <ul className="list">
            {coming.map((s) => (
              <li key={s.name}>
                <span className="st-t">
                  <b>{s.name}</b>
                  <small className="muted">
                    {s.short} · {s.slots} {s.slots === 1 ? "class" : "classes"} coming up
                  </small>
                </span>
                <span className="row-btns">
                  <button className="btn" onClick={async () => setMsg(await act("POST", { type: "courses", names: [s.name] }))}>
                    Add
                  </button>
                  <button className="btn ghost" onClick={async () => setMsg(await act("PUT", { ignore: s.name }))}>
                    Hide
                  </button>
                </span>
              </li>
            ))}
          </ul>
          {coming.length > 1 && (
            <button className="link" onClick={async () => setMsg(await act("POST", { type: "courses", names: coming.map((s) => s.name) }))}>
              Add all {coming.length}
            </button>
          )}
        </div>
      )}
      {over.length > 0 && (
        <div className="st-sugg">
          <h3>Classes already over</h3>
          <p className="muted small">Courses from your timetable whose classes have ended. Pick the grade if you passed, or add it to wait for the exam.</p>
          <ul className="list">
            {over.map((s) => (
              <li key={s.name}>
                <span className="st-t">
                  <b>{s.name}</b>
                  <small className="muted">
                    {s.short} · last class {s.last ? shortDate(s.last) : "earlier"}
                  </small>
                </span>
                <span className="row-btns">
                  <select
                    aria-label={`Grade for ${s.name}`}
                    value=""
                    onChange={async (e) =>
                      setMsg(await act("POST", { type: "course", name: s.name, grade: Number(e.target.value), status: "passed" }))
                    }
                  >
                    <option value="">Passed with…</option>
                    {[10, 9, 8, 7, 6].map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                  <button className="btn ghost" onClick={async () => setMsg(await act("POST", { type: "courses", names: [s.name] }))}>
                    Exam to come
                  </button>
                  <button className="btn ghost" onClick={async () => setMsg(await act("PUT", { ignore: s.name }))}>
                    Hide
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <PasteCourses courses={data.courses} act={act} today={data.today} />
      {msg && <p className="err">{msg}</p>}
      {groups.map(([label, list]) =>
        list.length ? (
          <div key={label} className="st-group">
            <h3>{label}</h3>
            <ul className="list st-list">
              {list.map((c) => (
                <CourseRow
                  key={c.id}
                  c={c}
                  next={data.next[c.id]}
                  exams={data.exams.filter((x) => x.course_id === c.id && !x.done && x.day >= data.today)}
                  today={data.today}
                  open={openId === c.id}
                  onOpen={() => setOpenId(openId === c.id ? null : c.id)}
                  act={act}
                />
              ))}
            </ul>
          </div>
        ) : null,
      )}
      {data.calendarError && <p className="muted small">Calendar: {data.calendarError}</p>}
    </section>
  );
}

/** Courses from a pasted list ("Course; ECTS; grade"), or the course list copied from AIPS. */
function PasteCourses({ courses, act, today }: { courses: Course[]; act: Act; today: string }) {
  const [text, setText] = useState("");
  const [msg, setMsg] = useState("");
  const parsed = text.trim() ? parseCourseList(text) : null;
  const items = parsed?.items ?? [];
  const fresh = items.filter((i) => !findCourse(i.name, courses));
  const fills = items.filter((i) => findCourse(i.name, courses));
  const passed = items.filter((i) => i.status !== "active").length;
  const exams = items.filter((i) => i.status === "active" && i.exam && i.exam >= today);
  const facts = (i: (typeof items)[number]) =>
    [i.ects ? `${i.ects} ECTS` : null, i.grade ? `grade ${i.grade}` : null, i.status === "active" ? "not passed yet" : null].filter(Boolean).join(", ");
  return (
    <details className="st-paste">
      <summary>Add courses from a list or AIPS</summary>
      <p className="small muted">
        Paste the course list from AIPS as it is (name, ECTS, status, grade and exam date are read from it), or write one course per line:{" "}
        <code>Course; ECTS; grade</code>. A course you already have gets the ECTS and grade it lacks. A course not passed yet stays active, and
        an exam date you applied for becomes an exam.
      </p>
      <textarea
        aria-label="Courses to add"
        rows={5}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={"Statistika; 6; 9\nOrganizacijsko vedenje; 6; 8\nPravo v organizaciji; 5; 10"}
      />
      {parsed && (
        <div className="small" role="status">
          {fresh.length > 0 && (
            <p>
              {fresh.length} new:{" "}
              {fresh
                .slice(0, 6)
                .map((i) => (facts(i) ? `${i.name} (${facts(i)})` : i.name))
                .join(" · ")}
              {fresh.length > 6 ? ` and ${fresh.length - 6} more` : ""}
            </p>
          )}
          {fills.length > 0 && (
            <p className="muted">
              {fills.length} already in your courses: {fills.slice(0, 4).map((i) => findCourse(i.name, courses)!.name).join(" · ")}
              {fills.length > 4 ? ` and ${fills.length - 4} more` : ""}. Their missing ECTS and grade are filled in.
            </p>
          )}
          {items.length > 0 && (
            <p className="muted">
              {passed} passed · {items.length - passed} still to pass
              {exams.length > 0 && ` · exam${exams.length > 1 ? "s" : ""} ${exams.map((i) => `${i.name} ${shortDate(i.exam!)}`).join(", ")}`}
            </p>
          )}
          {parsed.bad.length > 0 && (
            <p className="err">Not understood: {parsed.bad.map((b) => `line ${b.line}: ${b.text}`).join(" · ")}</p>
          )}
        </div>
      )}
      <button
        className="btn"
        disabled={!items.length}
        onClick={async () => {
          const e = await act("POST", { type: "courses", items });
          setMsg(e);
          if (!e) setText(parsed!.bad.map((b) => b.text).join("\n"));
        }}
      >
        Add {items.length || ""} {items.length === 1 ? "course" : "courses"}
      </button>
      {msg && <p className="err">{msg}</p>}
    </details>
  );
}

type CourseDraft = { name: string; short: string; ects: string; year: string; status: string; grade: string; link: string; note: string };

function CourseForm({ course, onSave }: { course?: Course; onSave: (f: Record<string, unknown>) => Promise<string> }) {
  const [f, setF] = useState<CourseDraft>({
    name: course?.name ?? "",
    short: course?.short ?? "",
    ects: course?.ects != null ? String(course.ects) : "",
    year: course?.year != null ? String(course.year) : "",
    status: course?.status ?? "active",
    grade: course?.grade != null ? String(course.grade) : "",
    link: course?.link ?? "",
    note: course?.note ?? "",
  });
  const [err, setErr] = useState("");
  const set = (k: keyof CourseDraft) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <form
      className="st-form"
      onSubmit={async (e) => {
        e.preventDefault();
        setErr(await onSave({ ...f }));
      }}
    >
      <label className="wide">
        Course
        <input value={f.name} onChange={set("name")} placeholder="Projektiranje informacijskih sistemov" maxLength={120} required />
      </label>
      <label>
        Short
        <input value={f.short} onChange={set("short")} placeholder="PIS" maxLength={16} />
      </label>
      <label>
        ECTS
        <input value={f.ects} onChange={set("ects")} inputMode="decimal" placeholder="6" />
      </label>
      <label>
        Year
        <select value={f.year} onChange={set("year")}>
          <option value="">—</option>
          {[1, 2, 3, 4, 5].map((y) => (
            <option key={y} value={y}>
              {y}.
            </option>
          ))}
        </select>
      </label>
      <label>
        Status
        <select value={f.status} onChange={set("status")}>
          <option value="active">This semester</option>
          <option value="passed">Passed</option>
          <option value="other">Other</option>
        </select>
      </label>
      <label>
        Grade
        <select value={f.grade} onChange={set("grade")}>
          <option value="">—</option>
          {[10, 9, 8, 7, 6, 5].map((g) => (
            <option key={g} value={g}>
              {g}
            </option>
          ))}
        </select>
      </label>
      <label className="wide">
        E-classroom link
        <input value={f.link} onChange={set("link")} placeholder="https://eucilnica.um.si/course/view.php?id=…" inputMode="url" />
      </label>
      {err && <p className="err wide">{err}</p>}
      <button className="btn wide">{course ? "Save" : "Add"}</button>
    </form>
  );
}

function CourseRow(props: {
  c: Course;
  next?: NextClass;
  exams: Exam[];
  today: string;
  open: boolean;
  onOpen: () => void;
  act: Act;
}) {
  const { c, next, open, act } = props;
  const [editing, setEditing] = useState(false);
  const [msg, setMsg] = useState("");
  const facts = [c.ects ? `${c.ects} ECTS` : null, c.year ? `${c.year}. year` : null].filter(Boolean).join(" · ");
  return (
    <li className={`st-row${open ? " open" : ""}`}>
      <button className="st-sum as-link" onClick={props.onOpen} aria-expanded={open}>
        <span className={`st-code${c.grade != null && c.status === "passed" ? " graded" : ""}`}>
          {c.status === "passed" && c.grade != null ? c.grade : c.short || "—"}
        </span>
        <span className="st-t">
          <b>{c.name}</b>
          <small className="muted">
            {[facts, next ? `Next: ${CODE_LABEL[next.code] ?? next.code} ${classWhen(next.start, props.today)}${next.place ? ` · ${next.place}` : ""}` : null]
              .filter(Boolean)
              .join(" · ") || "No details yet"}
          </small>
          {props.exams[0] && (
            <small className={`st-next ${urgency(props.exams[0].day, props.today)}`}>
              {props.exams[0].title} · {countdown(props.exams[0].day, props.today, props.exams[0].time)}
            </small>
          )}
        </span>
      </button>
      {open &&
        (editing ? (
          <CourseForm
            course={c}
            onSave={async (f) => {
              const e = await act("PATCH", { type: "course", id: c.id, ...f });
              if (!e) setEditing(false);
              return e;
            }}
          />
        ) : (
          <div className="st-body">
            {c.note && <p className="small">{c.note}</p>}
            {c.status === "active" && (
              <label className="st-result">
                Passed with
                <select
                  value=""
                  onChange={async (e) => setMsg(await act("PATCH", { type: "course", id: c.id, grade: Number(e.target.value), status: "passed" }))}
                >
                  <option value="">grade…</option>
                  {[10, 9, 8, 7, 6].map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="row-btns">
              {c.link && (
                <a className="btn" href={c.link} target="_blank" rel="noopener noreferrer">
                  E-classroom ↗
                </a>
              )}
              <button className="btn ghost" onClick={() => setEditing(true)}>
                Edit
              </button>
              <button
                className="btn ghost danger"
                onClick={async () => {
                  if (confirm(`Delete “${c.name}”? Its exams stay, without a course.`))
                    setMsg(await act("DELETE", undefined, `?type=course&id=${c.id}`));
                }}
              >
                Delete
              </button>
            </div>
            {msg && <p className="err">{msg}</p>}
          </div>
        ))}
    </li>
  );
}

/** Today: the next exams and deadlines within two weeks; nothing when there are none. */
export function StudyCard({ onMore }: { onMore: () => void }) {
  const [data, setData] = useState<Data | null>(null);
  useEffect(() => {
    send("GET", "/api/study?only=upcoming")
      .then(setData)
      .catch(() => {});
  }, []);
  if (!data) return null;
  const items = upcoming(data).filter((i) => i.day <= new Date(Date.parse(`${data.today}T12:00:00Z`) + 14 * 864e5).toISOString().slice(0, 10));
  if (!items.length) return null;
  const course = (id: string | null) => data.courses.find((c) => c.id === id) ?? null;
  return (
    <section className="card st-card">
      <h2>Study · coming up</h2>
      <ul className="list st-list">
        {items.slice(0, 4).map((it) => (
          <li key={it.type === "exam" ? it.exam.id : `d${it.deadline.id}`} className="st-row">
            <span className={`st-when ${urgency(it.day, data.today)}`}>{countdown(it.day, data.today)}</span>
            <span className="st-t">
              <b>{it.type === "exam" ? examLabel(it.exam, course(it.exam.course_id)) : it.deadline.title}</b>
              <small className="muted">
                {shortDate(it.day)}
                {it.time ? ` ${it.time}` : ""}
                {it.type === "exam" && it.exam.place ? ` · ${it.exam.place}` : ""}
              </small>
            </span>
          </li>
        ))}
      </ul>
      <button className="link" onClick={onMore}>
        All exams and courses →
      </button>
    </section>
  );
}
