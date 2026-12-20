import { KINDS, type WearKind } from "./outfit";

/** One thing on the clothes wishlist. Priority: 1 need, 2 want, 3 maybe. */
export type Wish = {
  id: string;
  name: string;
  kind: WearKind | null;
  link: string | null;
  price: number | null;
  /** The price when it was added, to show how it changed. */
  firstPrice: number | null;
  size: string | null;
  priority: 1 | 2 | 3;
  note: string;
  photo: string | null;
  boughtAt: string | null;
  boughtPrice: number | null;
  createdAt: string;
};

export const PRIORITY_LABEL = ["", "Need", "Want", "Maybe"] as const;

/** A shop link: http(s) only, no user name or password in it. */
export function cleanLink(v: unknown): string | null | undefined {
  if (v === null || v === "") return null;
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  if (t.length > 500) return undefined;
  try {
    const u = new URL(t);
    if (!/^https?:$/.test(u.protocol) || u.username || u.password || !u.hostname.includes(".")) return undefined;
    return u.toString();
  } catch {
    return undefined;
  }
}

/** A price in euros, to the cent; "39,90" and "39.90 €" are fine. null = none, undefined = not a price. */
export function cleanPrice(v: unknown): number | null | undefined {
  if (v === null || v === "") return null;
  const n =
    typeof v === "number"
      ? v
      : typeof v === "string"
        ? Number(v.replace(/€|eur/gi, "").trim().replace(/\s/g, "").replace(",", "."))
        : NaN;
  if (!Number.isFinite(n) || n < 0 || n >= 100000) return undefined;
  return Math.round(n * 100) / 100;
}

/**
 * Validates a wishlist entry from a request body; `partial` checks only the fields that are there (edits).
 * Returns the error text when something is wrong.
 */
export function cleanWish(b: Record<string, unknown>, partial = false): Record<string, unknown> | string {
  const out: Record<string, unknown> = {};
  if (!partial || "name" in b) {
    const name = typeof b.name === "string" ? b.name.replace(/\s+/g, " ").trim().slice(0, 80) : "";
    if (!name) return "Give it a name.";
    out.name = name;
  }
  if ("kind" in b) {
    if (b.kind != null && b.kind !== "" && !KINDS.includes(b.kind as WearKind)) return "Unknown kind.";
    out.kind = b.kind || null;
  }
  if ("link" in b) {
    const link = cleanLink(b.link);
    if (link === undefined) return "The link must be a shop address starting with https://.";
    out.link = link;
  }
  if ("price" in b) {
    const price = cleanPrice(b.price);
    if (price === undefined) return "The price must be a number of euros, e.g. 39.90.";
    out.price = price;
  }
  if ("size" in b) out.size = typeof b.size === "string" && b.size.trim() ? b.size.trim().slice(0, 20) : null;
  if ("priority" in b) {
    if (![1, 2, 3].includes(Number(b.priority))) return "Priority is need, want or maybe.";
    out.priority = Number(b.priority);
  }
  if ("note" in b) out.note = typeof b.note === "string" ? b.note.trim().slice(0, 300) : "";
  return out;
}

/** The shop's name from its link: "https://www.zalando.si/..." → "zalando.si". */
export function shopOf(link: string | null): string | null {
  if (!link) return null;
  try {
    return new URL(link).hostname.replace(/^(www|m|shop|eu)\./, "");
  } catch {
    return null;
  }
}

/** Sums for the wishlist head: everything still wanted, the "need" ones, and what was bought this year. */
export function wishTotals(list: Wish[], year: number) {
  const open = list.filter((w) => !w.boughtAt);
  const sum = (l: Wish[], f: (w: Wish) => number | null) =>
    Math.round(l.reduce((s, w) => s + (f(w) ?? 0), 0) * 100) / 100;
  const bought = list.filter((w) => w.boughtAt?.startsWith(String(year)));
  return {
    open: open.length,
    openSum: sum(open, (w) => w.price),
    unpriced: open.filter((w) => w.price == null).length,
    need: sum(
      open.filter((w) => w.priority === 1),
      (w) => w.price,
    ),
    boughtCount: bought.length,
    boughtSum: sum(bought, (w) => w.boughtPrice ?? w.price),
  };
}

/** JPEG files start with FF D8 FF; the browser makes every photo a JPEG before it is sent. */
export const isJpeg = (b: Uint8Array) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

export const PHOTO_MAX = 600_000;
