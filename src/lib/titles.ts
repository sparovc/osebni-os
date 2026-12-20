/**
 * Timetable titles, e.g. "Teorije organizacije (e-P-) UNI-redni".
 * cleanTitle drops the study-mode suffix everywhere; shortTitle makes the briefing's
 * "eP-TO" form: type code (eP- e-lecture, P- lecture, V- tutorial) + course initials.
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

/**
 * A timetable slot's course and type: "Teorije organizacije (e-P-) UNI-redni" → { code: "eP", name:
 * "Teorije organizacije" }. The type comes from the title's own marker ("(e-P-)", "- vaje") or from the
 * event's kind; group numbers ("-1. skupina", "(V-2)") are left out. Null for anything that isn't a class.
 */
export function courseOf(t: string, kind?: string): { code: "P" | "eP" | "V"; name: string } | null {
  const clean = cleanTitle(t);
  // "(e-P-)", "(P-)", "(V-2)", "(e-V-)"
  const m = clean.match(/\(\s*(e-)?([PV])(?:\s*-\s*[\p{L}\p{N}.]*)?\s*\)/iu);
  let code: string | null = null;
  let name = clean;
  if (m) {
    code = `${m[1] ? "e" : ""}${m[2].toUpperCase()}`;
    name = clean.replace(m[0], " ");
  } else {
    // "Organizacijsko vedenje - vaje", "… - predavanje"
    const s = clean.match(/\s*[-–]\s*(e-?)?(vaje|predavanj[ae])\s*$/i);
    if (s) {
      code = `${s[1] ? "e" : ""}${/^v/i.test(s[2]) ? "V" : "P"}`;
      name = clean.slice(0, s.index);
    } else if (kind === "lecture" || kind === "electure" || kind === "exercise") {
      code = kind === "electure" ? "eP" : kind === "lecture" ? "P" : "V";
    } else return null;
  }
  // The key has only P-, eP- and V-: an online tutorial is still V-; an online lecture marked only as P.
  if (code === "eV") code = "V";
  if (kind === "electure" && code === "P") code = "eP";
  name = name
    .replace(/^\s*(predavanj[ae]|vaje|lecture|exercises?)\s*[:–-]\s*/i, "")
    .replace(/\s*[-–,]?\s*\(?\d+\s*\.?\s*skupina\)?.*$/i, "")
    .replace(/\s*[-–,]?\s*\(?skupina\s*\d+\)?/i, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  return name ? { code: code as "P" | "eP" | "V", name } : null;
}

/**
 * The briefing's short form: P- (lecture), eP- (e-lecture) or V- (tutorial) + the course initials,
 * e.g. "eP-TO", "P-MIS", "V-OV". Other titles stay as they are.
 */
export function shortTitle(t: string, kind?: string) {
  const c = courseOf(t, kind);
  return c ? `${c.code}-${initials(c.name)}` : cleanTitle(t);
}
