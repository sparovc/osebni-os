/** Event types and their colours (shared by server and browser). */
export const KINDS = ["lecture", "electure", "exercise", "work", "personal"] as const;
export type Kind = (typeof KINDS)[number];
export type KindOrOther = Kind | "other";

export const KIND_META: Record<KindOrOther, { label: string; color: string; ink: string }> = {
  lecture: { label: "Lecture", color: "#2433ff", ink: "#ffffff" },
  electure: { label: "E-lecture", color: "#8b5cf6", ink: "#ffffff" },
  exercise: { label: "Exercise / seminar", color: "#14884a", ink: "#ffffff" },
  work: { label: "Work", color: "#ff4fa3", ink: "#111114" },
  personal: { label: "Personal", color: "#f5b301", ink: "#111114" },
  other: { label: "Other calendars", color: "#6b7280", ink: "#ffffff" },
};
export const ALL_KINDS: KindOrOther[] = [...KINDS, "other"];

export const kindOf = (e: { kind?: Kind }): KindOrOther => e.kind ?? "other";
