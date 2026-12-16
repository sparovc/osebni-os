/**
 * Small, careful edits to an existing .xlsx: set cell values and keep everything else as it was
 * (styles, other sheets, charts, formulas). Rows and columns count from 0, like the parsed sheets
 * (row 0 = Excel row 1, column 0 = A).
 *
 * Cells that hold a formula are never changed. A row added right below an Excel table grows the table.
 */
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import type { Cell } from "./plan";

export type CellOp = { r: number; c: number; v: Cell };
type Files = Record<string, Uint8Array>;

export class XlsxError extends Error {}

export const colName = (c: number) => {
  let s = "";
  for (let n = c + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};
export const cellRef = (r: number, c: number) => `${colName(c)}${r + 1}`;
function parseRef(ref: string): [number, number] {
  const m = /^([A-Z]+)(\d+)$/.exec(ref);
  if (!m) throw new XlsxError(`Odd cell reference ${ref}.`);
  const c = [...m[1]].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;
  return [Number(m[2]) - 1, c];
}

const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const ILLEGAL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g;

/** Resolves a relationship target against the folder of the part that points to it. */
function resolve(from: string, target: string) {
  if (target.startsWith("/")) return target.slice(1);
  const parts = from.split("/").slice(0, -1);
  for (const p of target.split("/")) {
    if (p === "..") parts.pop();
    else if (p !== ".") parts.push(p);
  }
  return parts.join("/");
}
const relsOf = (part: string) => part.replace(/([^/]+)$/, "_rels/$1.rels");
function rels(files: Files, part: string): { id: string; type: string; target: string }[] {
  const f = files[relsOf(part)];
  if (!f) return [];
  return [...strFromU8(f).matchAll(/<Relationship\b[^>]*>/g)].map((m) => ({
    id: attr(m[0], "Id") ?? "",
    type: attr(m[0], "Type") ?? "",
    target: resolve(part, attr(m[0], "Target") ?? ""),
  }));
}

/** Worksheet parts in workbook order (the order the reader returns sheets in). */
function sheetParts(files: Files): string[] {
  const wb = files["xl/workbook.xml"];
  if (!wb) throw new XlsxError("This is not an Excel workbook.");
  const byId = new Map(rels(files, "xl/workbook.xml").map((r) => [r.id, r]));
  return [...strFromU8(wb).matchAll(/<sheet\b[^>]*>/g)]
    .map((m) => byId.get(attr(m[0], "r:id") ?? ""))
    .filter((r) => r && /\/worksheet$/.test(r.type))
    .map((r) => r!.target);
}

type RowPart = { n: number; open: string; cells: { r: number; c: number; xml: string }[] };

function readSheetData(xml: string) {
  const m = /<sheetData\s*\/>|<sheetData>([\s\S]*?)<\/sheetData>/.exec(xml);
  if (!m) throw new XlsxError("Could not find the cells in this sheet.");
  const rows: RowPart[] = [];
  for (const rm of (m[1] ?? "").matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const open = /^<row\b[^>]*?(?=\/?>)/.exec(rm[0])![0];
    const n = Number(attr(open, "r"));
    if (!n) throw new XlsxError("This sheet has rows without numbers; it can’t be edited here.");
    const cells = [...(rm[1] ?? "").matchAll(/<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g)].map((cm) => {
      const ref = attr(/^<c\b[^>]*/.exec(cm[0])![0], "r");
      if (!ref) throw new XlsxError("This sheet has cells without references; it can’t be edited here.");
      const [r, c] = parseRef(ref);
      return { r, c, xml: cm[0] };
    });
    rows.push({ n, open, cells });
  }
  return { rows, start: m.index, end: m.index + m[0].length };
}

const hasFormula = (xml: string) => /<f\b/.test(xml);

/** Formula cells per sheet, as [row, col] pairs counted from 0. */
export function formulaCells(buf: Uint8Array): [number, number][][] {
  const files = unzipSync(buf);
  return sheetParts(files).map((p) => {
    const f = files[p];
    if (!f) return [];
    try {
      return readSheetData(strFromU8(f)).rows.flatMap((row) => row.cells.filter((c) => hasFormula(c.xml)).map((c): [number, number] => [c.r, c.c]));
    } catch {
      return [];
    }
  });
}

/** Excel's day number for a YYYY-MM-DD date (1900 date system). */
export const excelSerial = (day: string) => Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)) / 864e5 + 25569;

function cellXml(ref: string, style: string | undefined, v: Cell, dateStyled: boolean): string {
  const s = style ? ` s="${style}"` : "";
  if (v === null) return style ? `<c r="${ref}"${s}/>` : "";
  if (typeof v === "number") return `<c r="${ref}"${s}><v>${v}</v></c>`;
  if (typeof v === "boolean") return `<c r="${ref}"${s} t="b"><v>${v ? 1 : 0}</v></c>`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(v) && dateStyled) return `<c r="${ref}"${s}><v>${excelSerial(v)}</v></c>`;
  const text = /^\d{4}-\d{2}-\d{2}$/.test(v) ? `${+v.slice(8)}. ${+v.slice(5, 7)}. ${v.slice(0, 4)}` : v;
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${esc(text.replace(ILLEGAL, ""))}</t></is></c>`;
}

/** Style ids that format numbers as dates. */
function dateStyles(files: Files): Set<string> {
  const f = files["xl/styles.xml"];
  if (!f) return new Set();
  const xml = strFromU8(f);
  const custom = new Map([...xml.matchAll(/<numFmt\b[^>]*>/g)].map((m) => [attr(m[0], "numFmtId"), attr(m[0], "formatCode") ?? ""]));
  const isDateFmt = (id: number) => (id >= 14 && id <= 22) || (id >= 45 && id <= 47) || (custom.has(String(id)) && /(^|[^\\"])[dmy]/i.test(custom.get(String(id))!.replace(/"[^"]*"|\[[^\]]*\]/g, "")));
  const xfs = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(xml)?.[1] ?? "";
  const out = new Set<string>();
  [...xfs.matchAll(/<xf\b[^>]*>/g)].forEach((m, i) => {
    if (isDateFmt(Number(attr(m[0], "numFmtId") ?? 0))) out.add(String(i));
  });
  return out;
}

/** Applies cell changes to one sheet of an .xlsx and returns the new file. */
export function patchXlsx(buf: Uint8Array, sheet: number, ops: CellOp[]): Uint8Array {
  const files = unzipSync(buf);
  const part = sheetParts(files)[sheet];
  if (!part || !files[part]) throw new XlsxError("That sheet is not in the file any more.");
  const xml = strFromU8(files[part]);
  const { rows, start, end } = readSheetData(xml);
  const dates = dateStyles(files);
  const byRow = new Map(rows.map((r) => [r.n, r]));
  const lastRowBefore = Math.max(0, ...rows.filter((r) => r.cells.some((c) => /<v>|<is>/.test(c.xml))).map((r) => r.n));

  // The style a new cell takes: its own, else the nearest cell above in the same column.
  const styleAbove = (r: number, c: number) => {
    for (let n = r; n >= 1; n--) {
      const cell = byRow.get(n)?.cells.find((x) => x.c === c);
      if (cell) return attr(/^<c\b[^>]*/.exec(cell.xml)![0], "s");
    }
    return undefined;
  };

  for (const op of ops) {
    const n = op.r + 1;
    let row = byRow.get(n);
    if (!row) {
      row = { n, open: `<row r="${n}"`, cells: [] };
      byRow.set(n, row);
    }
    const i = row.cells.findIndex((x) => x.c === op.c);
    const old = i >= 0 ? row.cells[i] : undefined;
    if (old && hasFormula(old.xml)) throw new XlsxError(`${cellRef(op.r, op.c)} holds a formula; change it in Excel.`);
    const style = old ? attr(/^<c\b[^>]*/.exec(old.xml)![0], "s") : styleAbove(op.r, op.c);
    const next = { r: op.r, c: op.c, xml: cellXml(cellRef(op.r, op.c), style, op.v, style !== undefined && dates.has(style)) };
    if (i >= 0) row.cells[i] = next;
    else row.cells.push(next);
    row.cells.sort((a, b) => a.c - b.c);
    row.open = row.open.replace(/\sspans="[^"]*"/, "");
  }

  const body = [...byRow.values()]
    .sort((a, b) => a.n - b.n)
    .map((r) => {
      const cells = r.cells.map((c) => c.xml).join("");
      return cells ? `${r.open}>${cells}</row>` : `${r.open}/>`;
    })
    .join("");
  let out = xml.slice(0, start) + `<sheetData>${body}</sheetData>` + xml.slice(end);
  out = out.replace(/<dimension\b[^>]*\/>/, ""); // optional; Excel works it out again
  files[part] = strToU8(out);

  // A row added right under an Excel table (without a totals row) becomes part of it.
  const addedRows = [...new Set(ops.filter((o) => o.v !== null).map((o) => o.r + 1))].filter((n) => n > lastRowBefore).sort((a, b) => a - b);
  if (addedRows.length) {
    for (const t of rels(files, part).filter((r) => /\/table$/.test(r.type))) {
      const tf = files[t.target];
      if (!tf) continue;
      const txml = strFromU8(tf);
      const ref = attr(/<table\b[^>]*>/.exec(txml)?.[0] ?? "", "ref");
      if (!ref || /totalsRowCount="[1-9]/.test(txml)) continue;
      const [a, b] = ref.split(":");
      const endRow = parseRef(b)[0] + 1;
      let grow = endRow;
      for (const n of addedRows) if (n === grow + 1) grow = n;
      if (grow === endRow) continue;
      const nb = b.replace(/\d+$/, String(grow));
      files[t.target] = strToU8(txml.replace(`ref="${ref}"`, `ref="${a}:${nb}"`).replace(new RegExp(`(<autoFilter\\b[^>]*ref=")${a}:${b}"`), `$1${a}:${nb}"`));
    }
  }

  // Let Excel recalculate formulas (totals etc.) when the file is opened.
  const wbPart = "xl/workbook.xml";
  let wb = strFromU8(files[wbPart]);
  if (/<calcPr\b/.test(wb)) wb = wb.replace(/<calcPr\b([^>]*?)\s*(\/?)>/, (m, attrs: string, slash: string) => (/fullCalcOnLoad=/.test(attrs) ? m : `<calcPr${attrs} fullCalcOnLoad="1"${slash ? "/" : ""}>`));
  else {
    const after = ["</definedNames>", "</externalReferences>", "</sheets>"].find((t) => wb.includes(t));
    if (after) wb = wb.replace(after, `${after}<calcPr fullCalcOnLoad="1"/>`);
  }
  files[wbPart] = strToU8(wb);

  return zipSync(files, { level: 6 });
}

// ---- dropdown lists (Excel data validation) --------------------------------

/** Where a dropdown's choices come from: written in the rule, or a cell range (maybe on another sheet). */
export type ListSource = { c1: number; c2: number; values?: string[]; ref?: { sheet?: string; r1: number; c1: number; r2: number; c2: number } };

const unq = (s: string) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

function parseRange(f: string, names: Map<string, string>): ListSource["ref"] | undefined {
  let t = unq(f).trim().replace(/^=/, "");
  if (names.has(t.toLowerCase())) t = names.get(t.toLowerCase())!;
  const m = /^(?:'?((?:[^'!]|'')+)'?!)?\$?([A-Z]+)\$?(\d+)(?::\$?([A-Z]+)\$?(\d+))?$/.exec(t);
  if (!m) return undefined;
  const [r1, c1] = parseRef(`${m[2]}${m[3]}`);
  const [r2, c2] = m[4] ? parseRef(`${m[4]}${m[5]}`) : [r1, c1];
  return { sheet: m[1]?.replace(/''/g, "'"), r1, c1, r2, c2 };
}

/** Dropdown rules per sheet, by column range. */
export function validationLists(buf: Uint8Array): ListSource[][] {
  const files = unzipSync(buf);
  const wb = strFromU8(files["xl/workbook.xml"] ?? new Uint8Array());
  const names = new Map(
    [...wb.matchAll(/<definedName\b([^>]*)>([^<]*)<\/definedName>/g)].map((m) => [String(attr(m[1], "name")).toLowerCase(), unq(m[2])]),
  );
  return sheetParts(files).map((p) => {
    const f = files[p];
    if (!f) return [];
    const xml = strFromU8(f);
    const out: ListSource[] = [];
    const add = (sqref: string, formula: string) => {
      const t = unq(formula).trim();
      const inline = /^"([\s\S]*)"$/.exec(t);
      for (const part of sqref.trim().split(/\s+/)) {
        const [a, b] = part.split(":");
        try {
          const c1 = parseRef(a.replace(/\$/g, ""))[1];
          const c2 = b ? parseRef(b.replace(/\$/g, ""))[1] : c1;
          if (inline) out.push({ c1, c2, values: inline[1].split(",").map((s) => s.trim()).filter(Boolean) });
          else {
            const ref = parseRange(t, names);
            if (ref) out.push({ c1, c2, ref });
          }
        } catch {
          // a reference we don't understand: no dropdown for it
        }
      }
    };
    for (const m of xml.matchAll(/<dataValidation\b([^>]*)>([\s\S]*?)<\/dataValidation>/g)) {
      if (attr(m[1], "type") !== "list") continue;
      const f1 = /<formula1>([\s\S]*?)<\/formula1>/.exec(m[2])?.[1];
      if (f1) add(attr(m[1], "sqref") ?? "", f1);
    }
    // Newer Excel writes lists that point to another sheet in an extension block.
    for (const m of xml.matchAll(/<x14:dataValidation\b([^>]*)>([\s\S]*?)<\/x14:dataValidation>/g)) {
      if (attr(m[1], "type") !== "list") continue;
      const f1 = /<x14:formula1>\s*<xm:f>([\s\S]*?)<\/xm:f>/.exec(m[2])?.[1];
      const sq = /<xm:sqref>([\s\S]*?)<\/xm:sqref>/.exec(m[2])?.[1];
      if (f1 && sq) add(sq, f1);
    }
    return out;
  });
}
