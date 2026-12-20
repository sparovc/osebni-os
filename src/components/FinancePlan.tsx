"use client";

import { useEffect, useMemo, useState } from "react";
import { dateColumns, headerRow, typedCell, type Cell, type Sheet } from "@/lib/plan";

type Plan = { fileName: string; sheets: Sheet[]; updatedAt: string; downloadable?: boolean };
type Link = { configured: boolean; connected: boolean; file?: string; webUrl?: string; checkedAt?: string; error?: string; needsFile?: boolean };
type DriveFile = { id: string; driveId: string; name: string; folder: string; modified: string; size: number };
type DriveFolder = { id: string; driveId: string; name: string; count: number };
type Picker = { q: string; trail: DriveFolder[]; searched: string; folders: DriveFolder[]; files: DriveFile[] | null; err?: string };

const numFmt = (v: number) => v.toLocaleString("en-GB", { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 });
const dayFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
const isDay = (v: Cell): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const show = (v: Cell) =>
  v === null ? "" : typeof v === "number" ? numFmt(v) : typeof v === "boolean" ? (v ? "yes" : "no") : isDay(v) ? dayFmt.format(new Date(v + "T12:00:00")) : v;
const dateFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
function ago(iso?: string) {
  if (!iso) return "";
  const m = Math.round((Date.now() - Date.parse(iso)) / 60e3);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : dateFmt.format(new Date(iso));
}

const money = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR" });
const MONEY_RE = /€|eur|znesek|cena|amount|price|cost|strošek|stroški|prihod|odhod|saldo|stanje|balance|plača|income|expense|budget|proračun|varčevanje|savings|vplačilo|izplačilo/i;
/** What goes into an input when editing: plain numbers, dates as written in Slovenia. */
const raw = (v: Cell) => (v === null ? "" : isDay(v) ? `${+v.slice(8)}. ${+v.slice(5, 7)}. ${v.slice(0, 4)}` : typeof v === "number" ? String(v).replace(".", ",") : String(v));
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Ljubljana" }).format(new Date());
const same = (a: Cell, b: Cell) => a === b || (a === null && b === "") || (typeof a === "number" && typeof b === "number" && Math.abs(a - b) < 1e-9);

const NOTICE: Record<string, { text: string; err?: boolean }> = {
  connected: { text: "OneDrive connected. Now choose your file." },
  cancelled: { text: "Microsoft sign-in was cancelled.", err: true },
  failed: { text: "Could not connect OneDrive. Try again.", err: true },
  setup: { text: "OneDrive isn’t set up on this site yet (MS_CLIENT_ID and MS_CLIENT_SECRET, see the README).", err: true },
};

/** Your own spreadsheet (e.g. a financial plan or transactions): linked from OneDrive or uploaded, viewed and edited here. */
export default function FinancePlan() {
  const [plan, setPlan] = useState<Plan | null | undefined>(undefined);
  const [link, setLink] = useState<Link | null>(null);
  const [tab, setTab] = useState(-1); // -1: the transactions sheet if there is one, else the first
  const [col, setCol] = useState<number>(-1);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; err?: boolean } | null>(null);
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ c: number; dir: 1 | -1 } | null>(null);
  const [picker, setPicker] = useState<Picker | null>(null);
  const [edit, setEdit] = useState(false);
  const [pending, setPending] = useState<Map<string, Cell>>(new Map()); // "row:col" -> new value
  const [adding, setAdding] = useState<Record<number, string> | null>(null);

  async function load() {
    const r = await fetch("/api/plan");
    const j = r.ok ? await r.json() : null;
    setPlan(j?.plan ?? null);
    setLink(j?.onedrive ?? null);
    return j?.onedrive as Link | undefined;
  }

  useEffect(() => {
    const status = new URLSearchParams(location.search).get("onedrive");
    if (status) {
      if (NOTICE[status]) setMsg(NOTICE[status]);
      history.replaceState(null, "", location.pathname + location.hash);
    }
    load()
      .then((l) => { if (l?.connected && l.needsFile) findFiles(""); })
      .catch(() => setPlan(null));
  }, []);

  const linked = Boolean(link?.connected && link.file && !link.needsFile);
  const si = Math.min(tab >= 0 ? tab : Math.max(0, plan?.sheets.findIndex((s) => /transakc|transaction/i.test(s.name)) ?? 0), (plan?.sheets.length ?? 1) - 1);
  const sheet = plan?.sheets[si];
  const rows = useMemo(() => sheet?.rows ?? [], [sheet]);
  const formulas = useMemo(() => new Set((sheet?.formulas ?? []).map(([r, c]) => `${r}:${c}`)), [sheet]);
  const hi = useMemo(() => headerRow(rows), [rows]);
  // Rows above the column names are titles, e.g. "Financial plan 2027".
  const titles = useMemo(() => rows.slice(0, hi).map((r) => r.filter((v) => v !== null).map(show).join(" · ")).filter(Boolean), [rows, hi]);
  const header = useMemo(() => rows[hi] ?? [], [rows, hi]);
  // Body rows keep their row number in the sheet, so edits land in the right cell.
  const body = useMemo(() => rows.map((r, i) => ({ r, i })).filter((x) => x.i > hi && x.r.some((v) => v !== null)), [rows, hi]);
  const lastRow = body.length ? body[body.length - 1].i : hi;
  // Columns with nothing in them stay hidden.
  const cols = useMemo(() => header.map((_, i) => i).filter((i) => header[i] !== null || body.some((x) => x.r[i] !== null)), [header, body]);
  const dates = useMemo(() => dateColumns(header, body.map((x) => x.r)), [header, body]);
  const numericCols = useMemo(
    () =>
      cols.filter((i) => {
        const vals = body.map((x) => x.r[i]).filter((v) => v !== null);
        return vals.length >= 2 && vals.filter((v) => typeof v === "number").length / vals.length >= 0.6;
      }),
    [cols, body],
  );
  const moneyCols = useMemo(() => new Set(numericCols.filter((i) => typeof header[i] === "string" && MONEY_RE.test(header[i] as string))), [numericCols, header]);
  // Columns filled by formulas (e.g. a running balance): skipped when adding a row.
  const formulaCols = useMemo(() => new Set(cols.filter((c) => body.length > 0 && body.filter((x) => formulas.has(`${x.i}:${c}`)).length >= body.length / 2)), [cols, body, formulas]);
  useEffect(() => setCol(numericCols[0] ?? -1), [numericCols]);
  // Dropdown choices: Excel's own list for the column (strict), else the text values already used in it (e.g. categories).
  const choices = useMemo(() => {
    const out = new Map<number, { options: string[]; strict: boolean }>();
    for (const c of cols) {
      const fromExcel = sheet?.lists?.[c];
      if (fromExcel?.length) {
        out.set(c, { options: fromExcel, strict: true });
        continue;
      }
      if (dates.has(c) || numericCols.includes(c) || formulaCols.has(c)) continue;
      const vals = body.map((x) => x.r[c]).filter((v): v is string => typeof v === "string" && v.trim() !== "");
      const distinct = [...new Set(vals.map((v) => v.trim()))];
      // A column whose values repeat (categories, accounts, payment methods) gets a dropdown; free text like descriptions doesn't.
      const named = typeof header[c] === "string" && /kategor|categor|vrsta|type|tip\b|račun|account|način|method|plačil|payment|status|oznaka|tag|skupina|group/i.test(header[c] as string);
      if (distinct.length >= 1 && distinct.length <= 40 && vals.length >= 2 && (named || distinct.length <= vals.length * 0.6))
        out.set(c, { options: distinct.sort((a, b) => a.localeCompare(b, "sl")), strict: false });
    }
    return out;
  }, [cols, sheet, dates, numericCols, formulaCols, body, header]);
  const fmt = (ci: number, v: Cell) => (typeof v === "number" && moneyCols.has(ci) ? money.format(v) : show(v));

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    let list = needle ? body.filter((x) => x.r.some((v) => show(v).toLowerCase().includes(needle))) : body;
    if (sort) {
      const k = (v: Cell) => (v === null ? null : typeof v === "number" ? v : String(v).toLowerCase());
      list = [...list].sort((a, b) => {
        const x = k(a.r[sort.c]), y = k(b.r[sort.c]);
        if (x === null) return 1;
        if (y === null) return -1;
        return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
      });
    }
    return list;
  }, [body, q, sort]);
  // Sum of the rows on screen, for amount columns (handy with a search, e.g. "groceries").
  const sums = useMemo(() => new Map(numericCols.map((i) => [i, shown.reduce((a, x) => a + (typeof x.r[i] === "number" ? (x.r[i] as number) : 0), 0)])), [numericCols, shown]);

  const bars = useMemo(() => {
    if (col < 0) return [];
    const labelCol = cols.find((i) => i !== col && !dates.has(i) && body.some((x) => typeof x.r[i] === "string")) ?? -1;
    return body
      .filter((x) => typeof x.r[col] === "number" && (labelCol < 0 || x.r[labelCol] !== null))
      .slice(0, 40)
      .map((x) => ({ label: labelCol < 0 ? `Row ${x.i + 1}` : show(x.r[labelCol]), v: x.r[col] as number }));
  }, [col, cols, dates, body]);
  const maxAbs = Math.max(1e-9, ...bars.map((b) => Math.abs(b.v)));
  const hasNeg = bars.some((b) => b.v < 0);

  const dirty = pending.size > 0;
  function leaveEdit(): boolean {
    if (dirty && !confirm("Discard your unsaved changes?")) return false;
    setPending(new Map());
    setEdit(false);
    return true;
  }
  function openTab(i: number) {
    if (!leaveEdit()) return;
    setAdding(null);
    setTab(i);
    setSort(null);
    setQ("");
  }

  /** Sends cell changes; the server writes them into the file (OneDrive or the uploaded copy). */
  async function save(ops: { r: number; c: number; v: Cell }[], note: string) {
    if (!plan || !ops.length) return false;
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/plan/edit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sheet: si, ops, base: plan.updatedAt }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Saving failed.");
      setPlan({ ...j, downloadable: plan.downloadable });
      if (linked) setLink((l) => (l ? { ...l, checkedAt: new Date().toISOString(), error: undefined } : l));
      setMsg({ text: linked ? `${note} Saved to ${link?.file} in your OneDrive.` : note });
      return true;
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function saveEdits() {
    const ops = [...pending].map(([k, v]) => {
      const [r, c] = k.split(":").map(Number);
      return { r, c, v };
    });
    if (await save(ops, `${ops.length} cell${ops.length === 1 ? "" : "s"} changed.`)) {
      setPending(new Map());
      setEdit(false);
    }
  }
  function setCell(r: number, c: number, text: string) {
    const v = typedCell(text);
    setPending((m) => {
      const n = new Map(m);
      if (same(rows[r]?.[c] ?? null, v)) n.delete(`${r}:${c}`);
      else n.set(`${r}:${c}`, v);
      return n;
    });
  }
  function clearRow(r: number) {
    setPending((m) => {
      const n = new Map(m);
      for (const c of cols) if (!formulas.has(`${r}:${c}`) && rows[r]?.[c] !== null) n.set(`${r}:${c}`, null);
      return n;
    });
  }
  function startAdd() {
    if (!leaveEdit()) return;
    setAdding(Object.fromEntries(cols.filter((c) => !formulaCols.has(c)).map((c) => [c, dates.has(c) ? raw(today()) : ""])));
  }
  async function submitAdd() {
    if (!adding) return;
    const r = lastRow + 1;
    const ops = Object.entries(adding).map(([c, text]) => ({ r, c: Number(c), v: typedCell(text) })).filter((o) => o.v !== null);
    if (!ops.length) return setAdding(null);
    if (await save(ops, "Row added.")) setAdding(null);
  }

  /** Opens a folder (trail = path from the root) or, with a query, searches the whole OneDrive. */
  async function findFiles(query: string, trail: DriveFolder[] = []) {
    const q = query.trim();
    const at = trail[trail.length - 1];
    setPicker({ q: query, trail, searched: q, folders: [], files: null });
    const url = q ? `/api/onedrive/files?q=${encodeURIComponent(q)}` : at ? `/api/onedrive/files?drive=${encodeURIComponent(at.driveId)}&id=${encodeURIComponent(at.id)}` : "/api/onedrive/files";
    const r = await fetch(url);
    const j = await r.json().catch(() => null);
    setPicker({ q: query, trail, searched: q, folders: r.ok ? j?.folders ?? [] : [], files: r.ok ? j?.files ?? [] : [], err: r.ok ? undefined : j?.error || "Could not reach OneDrive." });
  }
  async function choose(f: DriveFile) {
    if (!leaveEdit()) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/onedrive/files", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ driveId: f.driveId, id: f.id }) });
      const l = (await r.json()) as Link;
      if (l.error) setMsg({ text: l.error, err: true });
      else setPicker(null);
      await load();
      setTab(-1);
    } finally {
      setBusy(false);
    }
  }
  async function refresh() {
    if (!leaveEdit()) return;
    setBusy(true);
    setMsg(null);
    try {
      const l = (await (await fetch("/api/onedrive/sync", { method: "POST" })).json()) as Link;
      if (l.error) setMsg({ text: l.error, err: true });
      await load();
    } finally {
      setBusy(false);
    }
  }
  async function unlink() {
    if (!confirm("Disconnect OneDrive? The last copy of the table stays here until you remove it.")) return;
    await fetch("/api/onedrive", { method: "DELETE" });
    setPicker(null);
    await load();
  }

  async function upload(f: File) {
    if (!leaveEdit()) return;
    setBusy(true);
    setMsg(null);
    try {
      if (!/\.(xlsx|csv)$/i.test(f.name)) throw new Error("Choose an .xlsx or .csv file.");
      if (f.size > 4 * 1024 * 1024) throw new Error("The file is too large (max 4 MB).");
      const r = await fetch(`/api/plan/upload?name=${encodeURIComponent(f.name)}`, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: f });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Upload failed.");
      setPlan(j);
      setTab(-1);
      setAdding(null);
      setMsg({ text: `Loaded ${f.name}: ${j.sheets.length} sheet${j.sheets.length === 1 ? "" : "s"}.` });
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (!confirm("Remove the table from this site? Your own file isn’t touched.")) return;
    await fetch("/api/plan", { method: "DELETE" });
    setPlan(null);
    setPending(new Map());
    setEdit(false);
    setAdding(null);
    setMsg(null);
  }

  const colName = (i: number) => show(header[i]) || `Column ${i + 1}`;

  return (
    <section className="card fp">
      <div className="fp-head">
        <h2>My financial plan</h2>
        {plan && (linked ? <b className="fp-src">OneDrive</b> : <b className="fp-src up">Uploaded</b>)}
      </div>
      {plan === undefined ? (
        <p className="muted">Loading…</p>
      ) : linked ? (
        <p className="small muted">
          {link!.file} · checked {ago(link!.checkedAt)}. Changes you make here are saved into the file, and changes made in Excel show up here within a few minutes.
        </p>
      ) : !plan ? (
        <p className="muted">Link a spreadsheet from your OneDrive (edits here go straight into the file), or upload an .xlsx or .csv file. Only you can see it.</p>
      ) : (
        <p className="small muted">
          {plan.fileName} · saved {dateFmt.format(new Date(plan.updatedAt))}. {plan.downloadable ? "Edits keep your file’s formatting; download it any time." : "Upload the file again to edit it with its formatting."}
        </p>
      )}

      <div className="fp-actions">
        {!link?.connected && <a className="btn" href="/api/onedrive/connect">Connect OneDrive</a>}
        {link?.connected && (
          <>
            {linked && <button className="btn ghost" disabled={busy} onClick={refresh}>Refresh now</button>}
            {linked && link.webUrl && <a className="btn ghost" href={link.webUrl} target="_blank" rel="noopener noreferrer">Open in Excel</a>}
            <button className="btn ghost" disabled={busy} onClick={() => (picker ? setPicker(null) : findFiles(""))}>{linked ? "Change file" : "Choose file"}</button>
            <button className="btn ghost" disabled={busy} onClick={unlink}>Disconnect</button>
          </>
        )}
        {!linked && (
          <label className={`btn ghost ${busy ? "disabled" : ""}`}>
            {plan && !link?.connected ? "Upload new version" : "Upload file"}
            <input type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" hidden disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) upload(f); }} />
          </label>
        )}
        {plan && !linked && plan.downloadable && <a className="btn ghost" href="/api/plan/file" download>Download</a>}
        {plan && !linked && <button className="btn ghost" disabled={busy} onClick={remove}>Remove</button>}
      </div>
      {msg && <p className={msg.err ? "err small" : "ok small"} role="status">{msg.text}</p>}
      {linked && link?.error && !msg && <p className="err small" role="status">{link.error}</p>}

      {picker && (
        <div className="fp-picker">
          <form onSubmit={(e) => { e.preventDefault(); findFiles(picker.q, picker.trail); }}>
            <input type="search" placeholder="Search your OneDrive, e.g. finančni načrt" value={picker.q} onChange={(e) => setPicker({ ...picker, q: e.target.value })} aria-label="Search OneDrive" />
            <button className="btn ghost">Search</button>
          </form>
          {picker.searched ? (
            <p className="fp-crumbs small">
              Results for “{picker.searched}” · <button className="linkish" onClick={() => findFiles("", picker.trail)}>Back to folders</button>
            </p>
          ) : (
            <p className="fp-crumbs small">
              <button className="linkish" disabled={!picker.trail.length} onClick={() => findFiles("", [])}>OneDrive</button>
              {picker.trail.map((f, i) => (
                <span key={f.driveId + f.id}>
                  {" / "}
                  <button className="linkish" disabled={i === picker.trail.length - 1} onClick={() => findFiles("", picker.trail.slice(0, i + 1))}>{f.name}</button>
                </span>
              ))}
            </p>
          )}
          {picker.err ? (
            <p className="err small">{picker.err}</p>
          ) : !picker.files ? (
            <p className="small muted">Looking in your OneDrive…</p>
          ) : picker.files.length === 0 && picker.folders.length === 0 ? (
            <p className="small muted">{picker.searched ? "No .xlsx or .csv files found. Try another word from the file name, or open the folder instead." : "No folders or .xlsx/.csv files here."}</p>
          ) : (
            <ul className="list fp-files">
              {picker.folders.map((f) => (
                <li key={"d" + f.driveId + f.id}>
                  <button className="fp-folder" onClick={() => findFiles("", [...picker.trail, f])}>
                    <span aria-hidden="true">📁</span> {f.name}
                    <small>{f.count} {f.count === 1 ? "item" : "items"}</small>
                  </button>
                </li>
              ))}
              {picker.files.map((f) => (
                <li key={f.driveId + f.id}>
                  <span className="what">
                    {f.name}
                    <small>{picker.searched ? `${f.folder} · ` : ""}changed {f.modified ? dayFmt.format(new Date(f.modified)) : "?"}</small>
                  </span>
                  <button className="btn ghost" disabled={busy} onClick={() => choose(f)}>Use</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {plan && sheet && rows.length > 0 && (
        <>
          {plan.sheets.length > 1 && (
            <div className="chips fp-tabs" role="tablist">
              {plan.sheets.map((s, i) => (
                <button key={i} role="tab" aria-selected={i === si} className={`chip ${i === si ? "on" : ""}`} onClick={() => i !== si && openTab(i)}>{s.name}</button>
              ))}
            </div>
          )}
          {titles.length > 0 && <p className="fp-title">{titles.join(" — ")}</p>}

          <div className="fp-tools">
            <input className="fp-search" type="search" placeholder="Search rows…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search rows" />
            <span className="small muted">{shown.length === body.length ? `${body.length} rows` : `${shown.length} of ${body.length} rows`}</span>
            <span className="fp-gap" />
            {!adding && !edit && <button className="btn" disabled={busy} onClick={startAdd}>+ Add row</button>}
            {edit ? (
              <>
                <button className="btn" disabled={busy || !dirty} onClick={saveEdits}>{busy ? "Saving…" : dirty ? `Save ${pending.size}` : "Save"}</button>
                <button className="btn ghost" disabled={busy} onClick={leaveEdit}>{dirty ? "Discard" : "Done"}</button>
              </>
            ) : (
              !adding && <button className="btn ghost" disabled={busy} onClick={() => setEdit(true)}>Edit</button>
            )}
          </div>

          {adding && (
            <form className="fp-add" onSubmit={(e) => { e.preventDefault(); submitAdd(); }}>
              <p className="fp-add-title">New row <span className="small muted">(row {lastRow + 2} in the sheet)</span></p>
              <div className="fp-add-grid">
                {cols.filter((c) => !formulaCols.has(c)).map((c, k) => (
                  <label key={c}>
                    <span>{colName(c)}</span>
                    {choices.has(c) ? (
                      <Choice value={adding[c] ?? ""} options={choices.get(c)!.options} strict={choices.get(c)!.strict} onChange={(v) => setAdding((a) => a && { ...a, [c]: v })} label={colName(c)} />
                    ) : (
                    <input
                      value={adding[c] ?? ""}
                      inputMode={numericCols.includes(c) ? "decimal" : undefined}
                      placeholder={dates.has(c) ? "16. 12. 2026" : numericCols.includes(c) ? "-12,50" : ""}
                      onChange={(e) => setAdding((a) => a && { ...a, [c]: e.target.value })}
                      autoFocus={k === cols.filter((x) => !formulaCols.has(x)).findIndex((x) => !dates.has(x))}
                    />
                    )}
                  </label>
                ))}
              </div>
              {formulaCols.size > 0 && <p className="small muted">Formula columns ({[...formulaCols].map(colName).join(", ")}) are left to Excel.</p>}
              <div className="fp-add-btns">
                <button className="btn" disabled={busy}>{busy ? "Saving…" : "Add row"}</button>
                <button type="button" className="btn ghost" disabled={busy} onClick={() => setAdding(null)}>Cancel</button>
              </div>
            </form>
          )}

          <div className={`fp-scroll ${edit ? "editing" : ""}`}>
            <table className="fp-table">
              <thead>
                <tr>
                  {cols.map((i) => {
                    const on = sort?.c === i;
                    return (
                      <th key={i} className={numericCols.includes(i) ? "num" : ""} aria-sort={on ? (sort!.dir === 1 ? "ascending" : "descending") : undefined}>
                        <button className="fp-sort" onClick={() => setSort(on ? (sort!.dir === 1 ? { c: i, dir: -1 } : null) : { c: i, dir: 1 })}>
                          {colName(i)}
                          <i aria-hidden>{on ? (sort!.dir === 1 ? " ▲" : " ▼") : ""}</i>
                        </button>
                      </th>
                    );
                  })}
                  {edit && <th aria-label="Clear row" />}
                </tr>
              </thead>
              <tbody>
                {shown.map(({ r, i: ri }) => {
                  const cleared = edit && cols.every((c) => formulas.has(`${ri}:${c}`) || r[c] === null || pending.get(`${ri}:${c}`) === null);
                  return (
                    <tr key={ri} className={cleared ? "cleared" : ""}>
                      {cols.map((ci) => {
                        const key = `${ri}:${ci}`;
                        const v = pending.has(key) ? pending.get(key)! : (r[ci] ?? null);
                        const isF = formulas.has(key);
                        const cls = `${typeof v === "number" ? "num" : ""} ${typeof v === "number" && v < 0 ? "down" : typeof v === "number" && moneyCols.has(ci) && v > 0 ? "up" : ""} ${dates.has(ci) ? "day" : ""} ${pending.has(key) ? "changed" : ""} ${isF ? "formula" : ""}`;
                        return (
                          <td key={ci} className={cls} title={isF ? "Formula: change it in Excel" : undefined}>
                            {edit && !isF && choices.has(ci) ? (
                              <Choice
                                value={raw(v)}
                                options={choices.get(ci)!.options}
                                strict={choices.get(ci)!.strict}
                                label={`${colName(ci)}, row ${ri + 1}`}
                                onChange={(t) => setCell(ri, ci, t)}
                              />
                            ) : edit && !isF ? (
                              <input
                                defaultValue={raw(v)}
                                key={`${key}:${raw(v)}`}
                                inputMode={numericCols.includes(ci) ? "decimal" : undefined}
                                aria-label={`${colName(ci)}, row ${ri + 1}`}
                                onBlur={(e) => { if (e.target.value !== raw(v)) setCell(ri, ci, e.target.value); }}
                                onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
                              />
                            ) : (
                              fmt(ci, v)
                            )}
                          </td>
                        );
                      })}
                      {edit && (
                        <td className="fp-rowbtn">
                          <button title="Clear this row" aria-label={`Clear row ${ri + 1}`} disabled={cleared} onClick={() => clearRow(ri)}>✕</button>
                        </td>
                      )}
                    </tr>
                  );
                })}
                {shown.length === 0 && (
                  <tr>
                    <td colSpan={cols.length + (edit ? 1 : 0)} className="muted">No rows match.</td>
                  </tr>
                )}
              </tbody>
              {numericCols.length > 0 && shown.length > 1 && !edit && (
                <tfoot>
                  <tr>
                    {cols.map((ci, k) => (
                      <td key={ci} className={sums.has(ci) ? `num ${sums.get(ci)! < 0 ? "down" : ""}` : ""}>
                        {sums.has(ci) ? fmt(ci, Math.round(sums.get(ci)! * 100) / 100) : k === 0 ? (q ? "Sum (shown)" : "Sum") : ""}
                      </td>
                    ))}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
          {edit && <p className="small muted">Tap a cell to change it, then Save. Dates as 16. 12. 2026, amounts as 12,50 or -12,50. Grey cells hold formulas; Excel recalculates them when the file is opened.</p>}

          {numericCols.length > 0 && !edit && (
            <div className="fp-chart">
              <label className="small">
                Chart column{" "}
                <select value={col} onChange={(e) => setCol(Number(e.target.value))}>
                  {numericCols.map((i) => <option key={i} value={i}>{colName(i)}</option>)}
                </select>
              </label>
              <ul className={`fp-bars ${hasNeg ? "neg" : ""}`}>
                {bars.map((b, i) => (
                  <li key={i} title={`${b.label}: ${fmt(col, b.v)}`}>
                    <span className="fp-lbl">{b.label}</span>
                    <span className="fp-track">
                      <i className={b.v < 0 ? "minus" : ""} style={hasNeg ? { width: `${(Math.abs(b.v) / maxAbs) * 50}%`, [b.v < 0 ? "right" : "left"]: "50%" } : { width: `${(b.v / maxAbs) * 100}%` }} />
                    </span>
                    <b className={b.v < 0 ? "down" : ""}>{fmt(col, b.v)}</b>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  );
}

/**
 * A dropdown of the column's choices. Unless Excel fixes the list (strict), the last option lets you type a new value.
 * The value currently in the cell stays selectable even when it isn't on the list.
 */
function Choice({ value, options, strict, onChange, label }: { value: string; options: string[]; strict: boolean; onChange: (v: string) => void; label: string }) {
  const [typing, setTyping] = useState(false);
  const all = value && !options.includes(value) ? [value, ...options] : options;
  if (typing)
    return (
      <span className="fp-choice">
        <input autoFocus value={value} aria-label={label} placeholder="New value" onChange={(e) => onChange(e.target.value)} />
        <button type="button" className="fp-choice-back" title="Back to the list" aria-label="Back to the list" onClick={() => setTyping(false)}>▾</button>
      </span>
    );
  return (
    <select
      className="fp-select"
      value={value}
      aria-label={label}
      onChange={(e) => {
        if (e.target.value === "\u0000new") {
          onChange("");
          setTyping(true);
        } else onChange(e.target.value);
      }}
    >
      <option value="">—</option>
      {all.map((o) => (
        <option key={o} value={o}>{o}</option>
      ))}
      {!strict && <option value={"\u0000new"}>+ New…</option>}
    </select>
  );
}
