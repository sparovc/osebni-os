/**
 * Parses the command line, e.g. "jutri 10:00 kolokvij PIS", "pet 18:00-19:30 trening", "20.12. rojstni dan", "z: ideja".
 * With a time it becomes an event (end defaults to one hour later), otherwise a task.
 */
export type Parsed =
  | { kind: "event"; title: string; date: string; start: string; end: string }
  | { kind: "task"; title: string; date: string | null; time: null }
  | { kind: "note"; text: string }
  | { kind: "empty" };

const DAYS: Record<string, number> = {
  ned: 0, nedelja: 0, pon: 1, ponedeljek: 1, tor: 2, torek: 2, sre: 3, sreda: 3,
  čet: 4, cet: 4, četrtek: 4, cetrtek: 4, pet: 5, petek: 5, sob: 6, sobota: 6,
  sun: 0, sunday: 0, mon: 1, monday: 1, tue: 2, tuesday: 2, wed: 3, wednesday: 3,
  thu: 4, thursday: 4, fri: 5, friday: 5, sat: 6, saturday: 6,
};

export function ymd(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function parseCommand(input: string, now = new Date()): Parsed {
  let s = input.trim();
  if (!s) return { kind: "empty" };
  const note = s.match(/^(z|n|zapisek|note)\s*:\s*(.+)$/i);
  if (note) return { kind: "note", text: note[2].trim() };

  let date: string | null = null;
  let time: string | null = null;
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  const take = (re: RegExp) => {
    const m = s.match(re);
    if (m) s = (s.slice(0, m.index) + " " + s.slice(m.index! + m[0].length)).replace(/\s+/g, " ").trim();
    return m;
  };

  const rel = take(/(^|\s)(danes|today|jutri|tomorrow|pojutrišnjem|pojutrisnjem)(?=\s|$)/i);
  if (rel) {
    const add = ({ danes: 0, today: 0, jutri: 1, tomorrow: 1 } as Record<string, number>)[rel[2].toLowerCase()] ?? 2;
    date = ymd(new Date(day.getFullYear(), day.getMonth(), day.getDate() + add));
  }
  if (!date) {
    const wd = take(/(^|\s)(ponedeljek|torek|sreda|četrtek|cetrtek|petek|sobota|nedelja|pon|tor|sre|čet|cet|pet|sob|ned|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\.?(?=\s|$)/i);
    if (wd) {
      const target = DAYS[wd[2].toLowerCase()];
      const diff = (target - day.getDay() + 7) % 7 || 7;
      date = ymd(new Date(day.getFullYear(), day.getMonth(), day.getDate() + diff));
    }
  }
  if (!date) {
    const dm = take(/(^|\s)(\d{1,2})\.\s?(\d{1,2})\.(\d{4})?(?=\s|$)/);
    if (dm) {
      const d = +dm[2], m = +dm[3];
      let y = dm[4] ? +dm[4] : day.getFullYear();
      let cand = new Date(y, m - 1, d);
      if (!dm[4] && cand < day) cand = new Date(++y, m - 1, d);
      if (cand.getMonth() === m - 1) date = ymd(cand);
    }
  }
  let end: string | null = null;
  const range = take(/(^|\s)(?:od\s|from\s)?([01]?\d|2[0-3])[:.]([0-5]\d)\s?(?:-|–|do|to)\s?([01]?\d|2[0-3])[:.]([0-5]\d)(?=\s|$)/i);
  if (range) {
    time = `${range[2].padStart(2, "0")}:${range[3]}`;
    end = `${range[4].padStart(2, "0")}:${range[5]}`;
  } else {
    const tm = take(/(^|\s)(?:ob\s|at\s)?([01]?\d|2[0-3])[:.]([0-5]\d)(?=\s|$)/i);
    if (tm) time = `${tm[2].padStart(2, "0")}:${tm[3]}`;
  }
  const title = s.trim();
  if (!title) return { kind: "empty" };
  const nice = title[0].toUpperCase() + title.slice(1);
  if (time) {
    if (!end || end <= time) {
      const [h, m] = time.split(":").map(Number);
      end = h >= 23 ? "23:59" : `${String(h + 1).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
    }
    return { kind: "event", title: nice, date: date ?? ymd(day), start: time, end };
  }
  return { kind: "task", title: nice, date, time: null };
}
