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

// A class form in brackets, as the timetable writes it: "(e-P-)", "(P-)", "(V-2)", "(e-V-)", and looser
// spellings like "(eP)", "(eV-1)", "(RV-2)" or "(SV)". P/PR is a lecture; the rest (V, AV, RV, LV, SV) are tutorials.
const FORM = /\(\s*(e\s*-?\s*)?(PR|SEM|AV|RV|LV|SV|P|V)\s*(?:-\s*[\p{L}\p{N}.]*)?\s*\)/iu;
// The same at the start of a title: "eP - Teorije organizacije", "V-2: Statistika".
const LEAD = /^\s*(e\s*-?\s*)?(PR|AV|RV|LV|SV|P|V)(?:\s*-\s*\d+)?\s*[:–-]\s+/iu;
// "… - vaje", "… - e-predavanja", "… - seminarske vaje", "… (vaje)".
const WORDS =
  /\s*(?:[-–:,]\s*|\(\s*)(e-?)?(?:(?:seminarske|laboratorijske|računalniške|racunalniske|avditorne)\s+)?(vaje|predavanj[aeu]?)\s*\)?\s*$/iu;
// Study mode and group, which are about the slot and not the course: "UNI-redni", "VS izredni", "2. skupina".
const MODE_ANY =
  /[\s,;/–-]*\b(?:UNI|VSŠ|VS|MAG)(?:[\s-]*(?:redni|izredni)\b|(?=\s*(?:[,;/]|$)))|[\s,;/–-]*\b(?:izredni|redni)\b(?=\s*(?:[,;/]|$))/giu;

type Code = "P" | "eP" | "V";
const codeOf = (e: string | undefined, t: string): Code => (/^p/i.test(t) ? (e ? "eP" : "P") : "V");

/**
 * A timetable slot's course and form: "Teorije organizacije (e-P-) UNI-redni" → { code: "eP", name:
 * "Teorije organizacije" }. P-, eP-, V- and eV- are only forms of one course, so every form gives the same
 * name: the text before the form's marker, without study mode or group. The form comes from the title's own
 * marker ("(e-P-)", "- vaje") or from the event's kind (an online tutorial counts as V). Null for anything
 * that isn't a class.
 */
export function courseOf(t: string, kind?: string): { code: Code; name: string } | null {
  const clean = cleanTitle(t);
  let code: Code | null = null;
  let name = clean;
  const m = clean.match(FORM);
  const lead = clean.match(LEAD);
  if (m) {
    code = codeOf(m[1], m[2]);
    const before = clean.slice(0, m.index).trim();
    // The marker ends the course name; what follows is mode and group ("UNI-redni, VS-redni", "2. skupina").
    name = /\p{L}{2}/u.test(before) ? before : clean.slice(m.index! + m[0].length);
  } else if (lead) {
    code = codeOf(lead[1], lead[2]);
    name = clean.slice(lead[0].length);
  } else {
    const s = clean.match(WORDS);
    if (s) {
      code = codeOf(s[1], s[2]);
      name = clean.slice(0, s.index);
    } else if (kind === "lecture" || kind === "electure" || kind === "exercise") {
      code = kind === "electure" ? "eP" : kind === "lecture" ? "P" : "V";
    } else return null;
  }
  // An online lecture marked only as P (the place says e-classroom) is still an e-lecture.
  if (kind === "electure" && code === "P") code = "eP";
  name = courseName(name);
  return name ? { code, name } : null;
}

/**
 * The course's own name, without a form marker, study mode or group, so that "Teorije organizacije (eV-)" and
 * "Teorije organizacije, VS-redni" are the same course as "Teorije organizacije".
 */
export function courseName(s: string): string {
  let name = cleanTitle(s);
  const m = name.match(FORM);
  if (m) {
    const before = name.slice(0, m.index).trim();
    name = /\p{L}{2}/u.test(before) ? before : name.slice(m.index! + m[0].length);
  }
  const lead = name.match(LEAD);
  if (lead && /\p{L}{3}/u.test(name.slice(lead[0].length))) name = name.slice(lead[0].length);
  const w = name.match(WORDS);
  if (w && /\p{L}{3}/u.test(name.slice(0, w.index))) name = name.slice(0, w.index);
  return name
    .replace(/^\s*(predavanj[aeu]?|e-?predavanj[aeu]?|vaje|lecture|exercises?)\s*[:–-]\s*/i, "")
    .replace(/\s*[-–,]?\s*\(?\d+\s*\.?\s*skupina\)?.*$/i, "")
    .replace(/\s*[-–,]?\s*\(?skupina\s*\d+\)?/i, "")
    .replace(MODE_ANY, "")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s,;/–-]+|[\s,;/–-]+$/g, "")
    .trim();
}

/**
 * The briefing's short form: P- (lecture), eP- (e-lecture) or V- (tutorial) + the course initials,
 * e.g. "eP-TO", "P-MIS", "V-OV". Other titles stay as they are.
 */
export function shortTitle(t: string, kind?: string) {
  const c = courseOf(t, kind);
  return c ? `${c.code}-${initials(c.name)}` : cleanTitle(t);
}
