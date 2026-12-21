/** Event types and their colours (shared by server and browser). */
export const KINDS = ["lecture", "electure", "exercise", "work", "personal"] as const;
export type Kind = (typeof KINDS)[number];
export type KindOrOther = Kind | "other";

/** Colours are CSS variables, so each look (app/looks.css) paints event types in its own palette. */
export const KIND_META: Record<KindOrOther, { label: string; color: string; ink: string }> = {
  lecture: { label: "Lecture", color: "var(--k-lecture)", ink: "var(--ki-lecture)" },
  electure: { label: "E-lecture", color: "var(--k-electure)", ink: "var(--ki-electure)" },
  exercise: { label: "Exercise / seminar", color: "var(--k-exercise)", ink: "var(--ki-exercise)" },
  work: { label: "Work", color: "var(--k-work)", ink: "var(--ki-work)" },
  personal: { label: "Personal", color: "var(--k-personal)", ink: "var(--ki-personal)" },
  other: { label: "Other calendars", color: "var(--k-other)", ink: "var(--ki-other)" },
};
export const ALL_KINDS: KindOrOther[] = [...KINDS, "other"];

export const kindOf = (e: { kind?: Kind }): KindOrOther => e.kind ?? "other";
