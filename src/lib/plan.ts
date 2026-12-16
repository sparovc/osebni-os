/** A user's own spreadsheet (financial plan), kept as plain cell values. */
export type Cell = string | number | boolean | null;
/** idx: the sheet's position in the original file. formulas: [row, col] of cells that hold a formula (not editable here). */
export type Sheet = { name: string; rows: Cell[][]; idx?: number; formulas?: [number, number][]; lists?: Record<number, string[]> };

export const LIMITS = { sheets: 10, rows: 1000, cols: 40, text: 200, bytes: 1_500_000 };

/** Checks and trims uploaded sheets: empty rows and columns at the end go, odd values become text. Null when nothing is left. */
export function cleanSheets(input: unknown): Sheet[] | null {
  if (!Array.isArray(input)) return null;
  const out: Sheet[] = [];
  for (const s of input.slice(0, LIMITS.sheets)) {
    if (!s || typeof s !== "object") continue;
    const name = String((s as { name?: unknown }).name ?? "").slice(0, 60) || `Sheet ${out.length + 1}`;
    const raw = (s as { rows?: unknown }).rows;
    if (!Array.isArray(raw)) continue;
    let rows: Cell[][] = raw.slice(0, LIMITS.rows).map((r) =>
      (Array.isArray(r) ? r : []).slice(0, LIMITS.cols).map((v): Cell => {
        if (v === null || v === undefined || v === "") return null;
        if (typeof v === "number") return Number.isFinite(v) ? v : null;
        if (typeof v === "boolean") return v;
        return String(v).slice(0, LIMITS.text);
      }),
    );
    const filled = (r: Cell[]) => r.some((v) => v !== null);
    while (rows.length && !filled(rows[rows.length - 1])) rows.pop();
    const width = Math.max(0, ...rows.map((r) => { let n = r.length; while (n && r[n - 1] === null) n--; return n; }));
    rows = rows.map((r) => Array.from({ length: width }, (_, i) => r[i] ?? null));
    const idx = (s as { idx?: unknown }).idx;
    const f = (s as { formulas?: unknown }).formulas;
    const formulas = Array.isArray(f)
      ? f.filter((x): x is [number, number] => Array.isArray(x) && Number.isInteger(x[0]) && Number.isInteger(x[1]) && x[0] < rows.length && x[1] < width).slice(0, 5000)
      : undefined;
    // Dropdown choices per column (from Excel's data validation).
    const l = (s as { lists?: unknown }).lists;
    const lists: Record<number, string[]> = {};
    if (l && typeof l === "object")
      for (const [k, v] of Object.entries(l as Record<string, unknown>).slice(0, LIMITS.cols))
        if (Number.isInteger(+k) && +k >= 0 && +k < LIMITS.cols && Array.isArray(v)) lists[+k] = v.slice(0, 200).map((x) => String(x).slice(0, 100));
    if (rows.length && width)
      out.push({ name, rows, ...(Number.isInteger(idx) ? { idx: idx as number } : {}), ...(formulas?.length ? { formulas } : {}), ...(Object.keys(lists).length ? { lists } : {}) });
  }
  return out.length ? out : null;
}

/** Splits CSV text (comma, semicolon or tab; quotes allowed) into rows; numbers like 1.234,56 or 1,234.56 become numbers. */
export function parseCsv(text: string): Cell[][] {
  const first = text.split(/\r?\n/, 1)[0] ?? "";
  const sep = [";", "\t", ","].map((c) => [c, first.split(c).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [];
  let row: string[] = [], cur = "", q = false;
  const endCell = () => {
    row.push(cur);
    cur = "";
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === sep) endCell();
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      endCell();
      rows.push(row);
      row = [];
    } else cur += c;
  }
  if (cur || row.length) {
    endCell();
    rows.push(row);
  }
  return rows.map((r) => r.map(toCell));
}

export function toCell(s: string): Cell {
  const t = s.trim();
  if (!t) return null;
  // Dates as written in Slovenia: 16. 12. 2026 or 16.12.2026
  const si = /^(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4})$/.exec(t);
  if (si && +si[1] >= 1 && +si[1] <= 31 && +si[2] >= 1 && +si[2] <= 12) return `${si[3]}-${si[2].padStart(2, "0")}-${si[1].padStart(2, "0")}`;
  const n = t.replace(/[€$\s%]/g, "");
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(n) || /^-?\d+,\d+$/.test(n)) return Number(n.replace(/\./g, "").replace(",", "."));
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(n)) return Number(n.replace(/,/g, ""));
  if (/^-?\d+(\.\d+)?$/.test(n)) return Number(n);
  return t;
}

/**
 * Which row holds the column names: the first row in the top 10 that fills at least half of the
 * widest row with mostly text. Rows above it are titles. 0 when nothing fits.
 */
export function headerRow(rows: Cell[][]): number {
  const width = (r: Cell[]) => r.filter((v) => v !== null).length;
  const max = Math.max(0, ...rows.slice(0, 30).map(width));
  for (let i = 0; i < Math.min(10, rows.length); i++) {
    const vals = rows[i].filter((v) => v !== null);
    if (vals.length >= 2 && vals.length >= max / 2 && vals.filter((v) => typeof v === "string").length / vals.length >= 0.6) return i;
  }
  return 0;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DATE_NAME_RE = /date|datum|dan\b|day/i;

/** Columns that hold dates: named like one, or most filled values are YYYY-MM-DD. */
export function dateColumns(header: Cell[], body: Cell[][]): Set<number> {
  const out = new Set<number>();
  header.forEach((h, i) => {
    const vals = body.map((r) => r[i]).filter((v) => v !== null);
    const dates = vals.filter((v) => typeof v === "string" && DATE_RE.test(v)).length;
    if ((vals.length && dates / vals.length >= 0.6) || (typeof h === "string" && DATE_NAME_RE.test(h) && dates === vals.length)) out.add(i);
  });
  return out;
}

/** Turns a value typed into the table into a cell (same rules as CSV). */
export const typedCell = (s: string): Cell => toCell(s);

/** Back to CSV text, with the separator the file used. Numbers get a decimal comma when the separator is ";". */
export function toCsv(rows: Cell[][], sep: string): string {
  const out = (v: Cell) => {
    const iso = typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
    const t =
      v === null ? "" : typeof v === "number" && sep === ";" ? String(v).replace(".", ",")
      : iso && sep === ";" ? `${+v.slice(8)}.${+v.slice(5, 7)}.${v.slice(0, 4)}` : String(v);
    return /[";,\t\n\r]/.test(t) && (t.includes(sep) || /["\n\r]/.test(t)) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  return rows.map((r) => r.map(out).join(sep)).join("\r\n") + "\r\n";
}

export const csvSeparator = (text: string) => {
  const first = text.split(/\r?\n/, 1)[0] ?? "";
  return [";", "\t", ","].map((c) => [c, first.split(c).length] as const).sort((a, b) => b[1] - a[1])[0][0];
};
