/** Edits to the user's financial plan, written into the file itself (OneDrive or the uploaded copy). */
import { db } from "./db";
import { editLinked, linkedFile, OneDriveError, readSheets } from "./onedrive";
import { cleanSheets, csvSeparator, LIMITS, parseCsv, toCsv, type Cell, type Sheet } from "./plan";
import { patchXlsx, XlsxError, type CellOp } from "./xlsx";

export class EditError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

/** Checks cell changes sent by the browser. */
export function cleanOps(input: unknown): CellOp[] {
  if (!Array.isArray(input) || !input.length) throw new EditError("Nothing to change.");
  if (input.length > 400) throw new EditError("Too many changes at once.");
  return input.map((o) => {
    const { r, c, v } = (o ?? {}) as { r?: unknown; c?: unknown; v?: unknown };
    if (!Number.isInteger(r) || !Number.isInteger(c) || (r as number) < 0 || (c as number) < 0 || (r as number) >= LIMITS.rows + 200 || (c as number) >= LIMITS.cols)
      throw new EditError("A change points outside the table.");
    const value: Cell =
      v === null || v === undefined || v === "" ? null
      : typeof v === "number" ? (Number.isFinite(v) ? v : null)
      : typeof v === "boolean" ? v
      : String(v).slice(0, LIMITS.text);
    return { r: r as number, c: c as number, v: value };
  });
}

/** Applies changes to rows directly (CSV files). */
export function applyToRows(rows: Cell[][], ops: CellOp[]): Cell[][] {
  const out = rows.map((r) => [...r]);
  for (const o of ops) {
    while (out.length <= o.r) out.push([]);
    while (out[o.r].length <= o.c) out[o.r].push(null);
    out[o.r][o.c] = o.v;
  }
  return out;
}

function transform(sheetIdx: number, ops: CellOp[]) {
  return (buf: Buffer, name: string): Uint8Array => {
    if (/\.csv$/i.test(name)) {
      const text = buf.toString("utf8").replace(/^﻿/, "");
      const sheets = cleanSheets([{ name, rows: parseCsv(text) }]);
      return Buffer.from(toCsv(applyToRows(sheets?.[0].rows ?? [], ops), csvSeparator(text)), "utf8");
    }
    return patchXlsx(buf, sheetIdx, ops);
  };
}

/** Changes cells in sheet `pos` of the plan and returns the plan as it is now. */
export async function editPlan(userId: string, pos: number, ops: CellOp[], base?: string) {
  const sql = await db();
  const [p] = await sql<{ file_name: string; sheets: Sheet[]; original: Buffer | null; updated_at: Date }[]>`
    select file_name, sheets, original, updated_at from finance_plans where user_id = ${userId}`;
  if (!p) throw new EditError("There is no table to change.", 404);
  const sheet = p.sheets[pos];
  if (!sheet) throw new EditError("That sheet is not there any more. Reload the page.", 409);
  const locked = new Set((sheet.formulas ?? []).map(([r, c]) => `${r}:${c}`));
  const hit = ops.find((o) => locked.has(`${o.r}:${o.c}`));
  if (hit) throw new EditError("That cell holds a formula; change it in Excel.");
  const idx = sheet.idx ?? pos;
  const linked = await linkedFile(userId);
  // An uploaded copy must not be overwritten by a browser that loaded an older version.
  if (!linked && base && Math.abs(p.updated_at.getTime() - Date.parse(base)) > 1)
    throw new EditError("The table was changed on another device. Reload it, then make your change again.", 409);

  let fileName = p.file_name;
  let bytes: Buffer | null = null;
  try {
    if (linked) {
      const r = await editLinked(userId, transform(idx, ops));
      bytes = r.buf;
      fileName = r.name;
    } else if (p.original) {
      bytes = Buffer.from(transform(idx, ops)(p.original, p.file_name));
    }
  } catch (e) {
    if (e instanceof XlsxError) throw new EditError(e.message);
    if (e instanceof OneDriveError) throw new EditError(e.message, 502);
    throw e;
  }

  const sheets = bytes
    ? await readSheets(fileName, bytes)
    : cleanSheets(p.sheets.map((s, i) => (i === pos ? { ...s, rows: applyToRows(s.rows, ops) } : s)));
  if (!sheets) throw new EditError("After the change the file could not be read.");
  const keep = linked ? null : bytes;
  const [row] = await sql<{ updated_at: Date }[]>`
    update finance_plans set sheets = ${sql.json(sheets as never)}, original = ${keep}, file_name = ${fileName.slice(0, 120)}, updated_at = now()
    where user_id = ${userId} returning updated_at`;
  return { fileName, sheets, updatedAt: row.updated_at };
}
