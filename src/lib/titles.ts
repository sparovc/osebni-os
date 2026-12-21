/**
 * Timetable titles, e.g. "Teorije organizacije (e-P-) UNI-redni".
 * cleanTitle drops the study-mode suffix everywhere; courseName drops every form marker (P-, eP-, V-, eV-),
 * which are forms of one course; shortTitle gives the briefing's course initials ("TO"), without a form.
 */
const MODE = /\s*[-–,/]?\s*\(?\bUNI[\s-]*redni\b\)?/gi;

/** Without the study mode, but with a trailing "-" kept, since it can be part of a form ("… e-V-"). */
const unmoded = (t: string) => t.replace(MODE, "").replace(/\s{2,}/g, " ").trim();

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

// A class form in brackets, as the timetable writes it: "(e-P-)", "(P-)", "(V-2)", "(e-V-)", "[eV-1]", and looser
// spellings like "(eP)", "(RV-2)" or "(SV)". P/PR is a lecture; the rest (V, AV, RV, LV, SV) are tutorials.
const FORM = /[([]\s*(e\s*-?\s*)?(PR|SEM|AV|RV|LV|SV|P|V)\s*(?:-\s*[\p{L}\p{N}.]*)?\s*[)\]]/iu;
// Without brackets the letters must be capitals and carry a hyphen ("e-P-", "P-1", "eV-", "E-V-2") or an
// e ("eP", "eV"), so "Uvod v programiranje" or "e-Poslovanje" are left alone.
const LOOSE = /(?<![\p{L}\p{N}])([eE]\s*-?\s*)?(PR|SEM|AV|RV|LV|SV|P|V)\s*-\s*\d*(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])(e)\s*(P|V)(?![\p{L}\p{N}])/u;
// At the start, glued to the name or with a colon: "e-P-Teorije organizacije", "V-2: Statistika", "eP - TO".
const LEAD = /^\s*([eE]\s*-?\s*)?(PR|AV|RV|LV|SV|P|V)(?:\s*-\s*\d+)?\s*[:–-]\s*(?=\p{L})/u;
// At the end after a dash: "Teorije organizacije - P", "Statistika – eV2".
const TAIL = /\s+[-–]\s*([eE]\s*-?\s*)?(PR|SEM|AV|RV|LV|SV|P|V)\s*\d*\s*$/u;
// "… - vaje", "… - e-predavanja", "… - seminarske vaje", "… (vaje)".
const WORDS =
  /\s*(?:[-–:,]\s*|\(\s*)(e-?)?(?:(?:seminarske|laboratorijske|računalniške|racunalniske|avditorne)\s+)?(vaje|predavanj[aeu]?)\s*\)?\s*$/iu;
// Study mode and group, which are about the slot and not the course: "UNI-redni", "VS izredni", "2. skupina".
const MODE_ANY =
  /[\s,;/–-]*\b(?:UNI|VSŠ|VS|MAG)(?:[\s-]*(?:redni|izredni)\b|(?=\s*(?:[,;/]|$)))|[\s,;/–-]*\b(?:izredni|redni)\b(?=\s*(?:[,;/]|$))/giu;

// A group of students is about the slot, not the course: "2. skupina", "2.b skupina", "3.a skupina", "2b skup.",
// "Skupina 3.A", "skupina 2", "skupina B", "sk. 1", "gr. 2", "group 2B". Everything after "N. skupina" goes too
// (study mode). The word must be there: "Matematika 2" is a course of its own.
const GROUP_WORD = String.raw`(?<![\p{L}\p{N}])(?:skupin[aei]|skup\.?|sk\.|gr\.|group)`;
const GROUP_AFTER = new RegExp(
  String.raw`\s*[-–,;/]?\s*\(?\s*\d+\s*\.?\s*[a-zčšž]?\s*\.?\s*${GROUP_WORD}\)?(?![\p{L}]).*$`,
  "iu",
);
const GROUP_BEFORE = new RegExp(
  String.raw`\s*[-–,;/]?\s*\(?\s*${GROUP_WORD}\s*(?:\d+\s*\.?\s*[a-zčšž]?|[a-zčšž])\.?\)?(?![\p{L}\p{N}])`,
  "iu",
);

type Code = "P" | "eP" | "V";
const codeOf = (e: string | undefined, t: string): Code => (/^p/i.test(t) ? (e ? "eP" : "P") : "V");

/** The first form marker in a title, wherever and however it is written. */
function findForm(t: string): { code: Code; index: number; length: number } | null {
  const hits = [FORM, LEAD, LOOSE, TAIL]
    .map((re) => {
      const m = t.match(re);
      if (!m) return null;
      const e = m[1] ?? m[3];
      const letters = m[2] ?? m[4];
      return { code: codeOf(e, letters), index: m.index!, length: m[0].length };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);
  return hits.sort((a, b) => a.index - b.index)[0] ?? null;
}

/**
 * A timetable slot's course and form: "Teorije organizacije (e-P-) UNI-redni" → { code: "eP", name:
 * "Teorije organizacije" }. P-, eP-, V- and eV- are only forms of one course, so every form gives the same
 * name: the course without any form marker, study mode or group. The form comes from the title's own
 * marker ("(e-P-)", "V-2", "- vaje") or from the event's kind (an online tutorial counts as V). Null for
 * anything that isn't a class.
 */
export function courseOf(t: string, kind?: string): { code: Code; name: string } | null {
  const clean = unmoded(t);
  let code: Code | null = null;
  const f = findForm(clean);
  if (f) code = f.code;
  else {
    const s = clean.match(WORDS);
    if (s) code = codeOf(s[1], s[2]);
    else if (kind === "lecture" || kind === "electure" || kind === "exercise") code = kind === "electure" ? "eP" : kind === "lecture" ? "P" : "V";
    else return null;
  }
  // An online lecture marked only as P (the place says e-classroom) is still an e-lecture.
  if (kind === "electure" && code === "P") code = "eP";
  const name = courseName(clean);
  return name ? { code, name } : null;
}

/**
 * The course's own name, without any form marker (P-, eP-, e-P-, V-, eV-, e-V-, in brackets or not, before or
 * after the name), study mode or group, so that "Teorije organizacije (eV-)", "e-P- Teorije organizacije" and
 * "Teorije organizacije, VS-redni" are all "Teorije organizacije".
 */
export function courseName(s: string): string {
  let name = unmoded(s);
  // A marker in brackets ends the name; what follows is mode and group ("UNI-redni, VS-redni", "2. skupina").
  const m = name.match(FORM);
  if (m) {
    const before = name.slice(0, m.index).trim();
    name = /\p{L}{2}/u.test(before) ? before : name.slice(m.index! + m[0].length);
  }
  // Every other marker, wherever it is.
  for (let i = 0; i < 4; i++) {
    const f = findForm(name);
    if (!f) break;
    const rest = name.slice(0, f.index) + " " + name.slice(f.index + f.length);
    if (!/\p{L}{3}/u.test(rest)) break;
    name = rest;
  }
  const w = name.match(WORDS);
  if (w && /\p{L}{3}/u.test(name.slice(0, w.index))) name = name.slice(0, w.index);
  return name
    .replace(/^\s*(predavanj[aeu]?|e-?predavanj[aeu]?|vaje|lecture|exercises?)\s*[:–-]\s*/i, "")
    .replace(GROUP_AFTER, "")
    .replace(GROUP_BEFORE, "")
    .replace(MODE_ANY, "")
    .replace(/\(\s*\)|\[\s*\]/g, "")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s,;:/–-]+|[\s,;:/–-]+$/g, "")
    .trim();
}

/**
 * The briefing's short form of a class: the course initials only, never the form (the user's wish):
 * "Teorije organizacije (e-P-)" → "TO", "Management informacijskih sistemov (P-)" → "MIS". Other titles
 * stay as they are.
 */
export function shortTitle(t: string, kind?: string) {
  const c = courseOf(t, kind);
  return c ? initials(c.name) : cleanTitle(t);
}
