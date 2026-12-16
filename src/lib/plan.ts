/** A user's own spreadsheet (financial plan), kept as plain cell values. */
export type Cell = string | number | boolean | null;
export type Sheet = { name: string; rows: Cell[][] };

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
    if (rows.length && width) out.push({ name, rows });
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
  const n = t.replace(/[€$\s%]/g, "");
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(n) || /^-?\d+,\d+$/.test(n)) return Number(n.replace(/\./g, "").replace(",", "."));
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(n)) return Number(n.replace(/,/g, ""));
  if (/^-?\d+(\.\d+)?$/.test(n)) return Number(n);
  return t;
}
