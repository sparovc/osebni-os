/**
 * Timetable titles, e.g. "Teorije organizacije (e-P-) UNI-redni".
 * cleanTitle drops the study-mode suffix everywhere; shortTitle makes the briefing's
 * "e-P TO" form: type code (e-P e-lecture, P lecture, V tutorial) + course initials.
 */
const MODE = /\s*[-–,/]?\s*\(?\bUNI[\s-]*redni\b\)?/gi;

export function cleanTitle(t: string) {
  const out = t
    .replace(MODE, "")
    .replace(/\s{2,}/g, " ")
    .replace(/[\s,;/–-]+$/, "")
    .trim();
  return out || t.trim();
}

const STOP = new Set([
  "in",
  "za",
  "v",
  "na",
  "s",
  "z",
  "iz",
  "ter",
  "o",
  "pri",
  "od",
  "do",
  "k",
  "po",
  "and",
  "of",
  "the",
  "for",
  "to",
  "a",
]);

/** "Management informacijskih sistemov" -> "MIS", "Razvoj IS" -> "RIS", "Statistika" stays. */
export function initials(name: string) {
  const words = name
    .split(/[\s/]+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""))
    .filter((w) => w && !STOP.has(w.toLowerCase()));
  if (words.length < 2) return name.trim();
  return words
    .map((w) =>
      /^\p{Lu}{2,}$/u.test(w) || /^\d+$/.test(w) ? w : w[0].toUpperCase(),
    )
    .join("");
}

export function shortTitle(t: string) {
  const clean = cleanTitle(t);
  // "(e-P-)", "(P-)", "(V-2)", "(e-V-)"
  const m = clean.match(/\(\s*(e-)?([PV])(?:\s*-\s*([\p{L}\p{N}]*))?\s*\)/iu);
  let code: string | null = null;
  let name = clean;
  if (m) {
    code = `${m[1] ? "e-" : ""}${m[2].toUpperCase()}${m[3] ?? ""}`;
    name = clean.replace(m[0], " ");
  } else {
    // "Organizacijsko vedenje - vaje", "… - predavanje"
    const s = clean.match(/\s*[-–]\s*(e-?)?(vaje|predavanj[ae])\s*$/i);
    if (!s) return clean;
    code = `${s[1] ? "e-" : ""}${/^v/i.test(s[2]) ? "V" : "P"}`;
    name = clean.slice(0, s.index);
  }
  name = name.replace(/\s{2,}/g, " ").trim();
  return name ? `${code} ${initials(name)}` : clean;
}
