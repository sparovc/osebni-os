"use client";

import { useEffect, useMemo, useState } from "react";
import { dateColumns, headerRow, parseCsv, type Cell, type Sheet } from "@/lib/plan";

type Plan = { fileName: string; sheets: Sheet[]; updatedAt: string };
type Link = { configured: boolean; connected: boolean; file?: string; checkedAt?: string; error?: string; needsFile?: boolean };
type DriveFile = { id: string; driveId: string; name: string; folder: string; modified: string; size: number };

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

/** Reads every sheet of an .xlsx (in the browser) or a .csv file into plain cell values. */
async function readFile(f: File): Promise<Sheet[]> {
  if (/\.csv$/i.test(f.name) || f.type === "text/csv") return [{ name: f.name.replace(/\.csv$/i, ""), rows: parseCsv(await f.text()) }];
  const { default: readExcelFile } = await import("read-excel-file/browser");
  const sheets = (await readExcelFile(f)) as { sheet: string; data: unknown[][] }[];
  return sheets.map((s) => ({
    name: s.sheet,
    rows: s.data.map((r) => r.map((v) => (v instanceof Date ? v.toISOString().slice(0, 10) : (v as Cell)))),
  }));
}

const NOTICE: Record<string, { text: string; err?: boolean }> = {
  connected: { text: "OneDrive connected. Now choose your file." },
  cancelled: { text: "Microsoft sign-in was cancelled.", err: true },
  failed: { text: "Could not connect OneDrive. Try again.", err: true },
  setup: { text: "OneDrive isn’t set up on this site yet (MS_CLIENT_ID and MS_CLIENT_SECRET, see the README).", err: true },
};

/** Your own spreadsheet (e.g. a financial plan or transactions): linked from OneDrive or uploaded. */
export default function FinancePlan() {
  const [plan, setPlan] = useState<Plan | null | undefined>(undefined);
  const [link, setLink] = useState<Link | null>(null);
  const [tab, setTab] = useState(0);
  const [col, setCol] = useState<number>(-1);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; err?: boolean } | null>(null);
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ c: number; dir: 1 | -1 } | null>(null);
  const [picker, setPicker] = useState<{ q: string; files: DriveFile[] | null; err?: string } | null>(null);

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
  const si = Math.min(tab, (plan?.sheets.length ?? 1) - 1);
  const rows = useMemo(() => plan?.sheets[si]?.rows ?? [], [plan, si]);
  const hi = useMemo(() => headerRow(rows), [rows]);
  // Rows above the column names are titles, e.g. "Financial plan 2027".
  const titles = useMemo(() => rows.slice(0, hi).map((r) => r.filter((v) => v !== null).map(show).join(" · ")).filter(Boolean), [rows, hi]);
  const header = useMemo(() => rows[hi] ?? [], [rows, hi]);
  const body = useMemo(() => rows.slice(hi + 1).filter((r) => r.some((v) => v !== null)), [rows, hi]);
  // Columns with nothing in them stay hidden.
  const cols = useMemo(() => header.map((_, i) => i).filter((i) => header[i] !== null || body.some((r) => r[i] !== null)), [header, body]);
  const dates = useMemo(() => dateColumns(header, body), [header, body]);
  const numericCols = useMemo(
    () =>
      cols.filter((i) => {
        const vals = body.map((r) => r[i]).filter((v) => v !== null);
        return vals.length >= 2 && vals.filter((v) => typeof v === "number").length / vals.length >= 0.6;
      }),
    [cols, body],
  );
  useEffect(() => setCol(numericCols[0] ?? -1), [numericCols]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    let list = needle ? body.filter((r) => r.some((v) => show(v).toLowerCase().includes(needle))) : body;
    if (sort) {
      const k = (v: Cell) => (v === null ? null : typeof v === "number" ? v : String(v).toLowerCase());
      list = [...list].sort((a, b) => {
        const x = k(a[sort.c]), y = k(b[sort.c]);
        if (x === null) return 1;
        if (y === null) return -1;
        return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
      });
    }
    return list;
  }, [body, q, sort]);
  // Sum of the rows on screen, for amount columns (handy with a search, e.g. "groceries").
  const sums = useMemo(() => new Map(numericCols.map((i) => [i, shown.reduce((a, r) => a + (typeof r[i] === "number" ? (r[i] as number) : 0), 0)])), [numericCols, shown]);

  const bars = useMemo(() => {
    if (col < 0) return [];
    const labelCol = cols.find((i) => i !== col && !dates.has(i) && body.some((r) => typeof r[i] === "string")) ?? -1;
    return body
      .filter((r) => typeof r[col] === "number" && (labelCol < 0 || r[labelCol] !== null))
      .slice(0, 40)
      .map((r, i) => ({ label: labelCol < 0 ? `Row ${i + 1}` : show(r[labelCol]), v: r[col] as number }));
  }, [col, cols, dates, body]);
  const maxAbs = Math.max(1e-9, ...bars.map((b) => Math.abs(b.v)));
  const hasNeg = bars.some((b) => b.v < 0);

  function openTab(i: number) {
    setTab(i);
    setSort(null);
    setQ("");
  }

  async function findFiles(query: string) {
    setPicker({ q: query, files: null });
    const r = await fetch(`/api/onedrive/files?q=${encodeURIComponent(query)}`);
    const j = await r.json().catch(() => null);
    setPicker({ q: query, files: r.ok ? j : [], err: r.ok ? undefined : j?.error || "Could not reach OneDrive." });
  }
  async function choose(f: DriveFile) {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/onedrive/files", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ driveId: f.driveId, id: f.id }) });
      const l = (await r.json()) as Link;
      if (l.error) setMsg({ text: l.error, err: true });
      else setPicker(null);
      await load();
      setTab(0);
    } finally {
      setBusy(false);
    }
  }
  async function refresh() {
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
    setBusy(true);
    setMsg(null);
    try {
      if (f.size > 5 * 1024 * 1024) throw new Error("The file is too large (max 5 MB).");
      const sheets = await readFile(f).catch(() => {
        throw new Error("Could not read this file. Save it as .xlsx or .csv and try again.");
      });
      const r = await fetch("/api/plan", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fileName: f.name, sheets }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Upload failed.");
      setPlan(j);
      setTab(0);
      setMsg({ text: `Loaded ${f.name}: ${j.sheets.length} sheet${j.sheets.length === 1 ? "" : "s"}.` });
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (!confirm("Remove the table from this site? Your file itself isn’t touched.")) return;
    await fetch("/api/plan", { method: "DELETE" });
    setPlan(null);
    setMsg(null);
  }

  return (
    <section className="card fp">
      <h2>My financial plan</h2>
      {plan === undefined ? (
        <p className="muted">Loading…</p>
      ) : linked ? (
        <p className="small muted">
          <b className="fp-src">OneDrive</b> {link!.file} · checked {ago(link!.checkedAt)}. Edit the file in Excel on your computer or phone; changes show here within a few minutes.
        </p>
      ) : !plan ? (
        <p className="muted">Link a spreadsheet from your OneDrive (it stays up to date), or upload an .xlsx or .csv file once. Only you can see it.</p>
      ) : (
        <p className="small muted">{plan.fileName} · uploaded {dateFmt.format(new Date(plan.updatedAt))}. Formulas show their last saved result.</p>
      )}

      <div className="fp-actions">
        {!link?.connected && (
          <a className="btn" href="/api/onedrive/connect">Connect OneDrive</a>
        )}
        {link?.connected && (
          <>
            {linked && <button className="btn" disabled={busy} onClick={refresh}>{busy ? "Checking…" : "Refresh now"}</button>}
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
        {plan && !linked && <button className="btn ghost" disabled={busy} onClick={remove}>Remove</button>}
      </div>
      {msg && <p className={msg.err ? "err small" : "ok small"} role="status">{msg.text}</p>}
      {linked && link?.error && !msg && <p className="err small" role="status">{link.error}</p>}

      {picker && (
        <div className="fp-picker">
          <form onSubmit={(e) => { e.preventDefault(); findFiles(picker.q); }}>
            <input type="search" placeholder="Search your OneDrive, e.g. finančni načrt" value={picker.q} onChange={(e) => setPicker({ ...picker, q: e.target.value })} aria-label="Search OneDrive" />
            <button className="btn ghost">Search</button>
          </form>
          {picker.err ? (
            <p className="err small">{picker.err}</p>
          ) : !picker.files ? (
            <p className="small muted">Looking in your OneDrive…</p>
          ) : picker.files.length === 0 ? (
            <p className="small muted">No .xlsx or .csv files found. Try another word from the file name.</p>
          ) : (
            <ul className="list fp-files">
              {picker.files.map((f) => (
                <li key={f.driveId + f.id}>
                  <span className="what">
                    {f.name}
                    <small>{f.folder} · changed {f.modified ? dayFmt.format(new Date(f.modified)) : "?"}</small>
                  </span>
                  <button className="btn ghost" disabled={busy} onClick={() => choose(f)}>Use</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {plan && rows.length > 0 && (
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
          </div>

          <div className="fp-scroll">
            <table className="fp-table">
              <thead>
                <tr>
                  {cols.map((i) => {
                    const on = sort?.c === i;
                    return (
                      <th key={i} className={numericCols.includes(i) ? "num" : ""} aria-sort={on ? (sort!.dir === 1 ? "ascending" : "descending") : undefined}>
                        <button className="fp-sort" onClick={() => setSort(on ? (sort!.dir === 1 ? { c: i, dir: -1 } : null) : { c: i, dir: 1 })}>
                          {show(header[i]) || `Column ${i + 1}`}
                          <i aria-hidden>{on ? (sort!.dir === 1 ? " ▲" : " ▼") : ""}</i>
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {shown.map((r, ri) => (
                  <tr key={ri}>
                    {cols.map((ci) => {
                      const v = r[ci] ?? null;
                      return <td key={ci} className={`${typeof v === "number" ? "num" : ""} ${typeof v === "number" && v < 0 ? "down" : ""} ${dates.has(ci) ? "day" : ""}`}>{show(v)}</td>;
                    })}
                  </tr>
                ))}
                {shown.length === 0 && (
                  <tr>
                    <td colSpan={cols.length} className="muted">No rows match.</td>
                  </tr>
                )}
              </tbody>
              {numericCols.length > 0 && shown.length > 1 && (
                <tfoot>
                  <tr>
                    {cols.map((ci, k) => (
                      <td key={ci} className={sums.has(ci) ? `num ${sums.get(ci)! < 0 ? "down" : ""}` : ""}>
                        {sums.has(ci) ? numFmt(Math.round(sums.get(ci)! * 100) / 100) : k === 0 ? (q ? "Sum (shown)" : "Sum") : ""}
                      </td>
                    ))}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>

          {numericCols.length > 0 && (
            <div className="fp-chart">
              <label className="small">
                Chart column{" "}
                <select value={col} onChange={(e) => setCol(Number(e.target.value))}>
                  {numericCols.map((i) => <option key={i} value={i}>{show(header[i]) || `Column ${i + 1}`}</option>)}
                </select>
              </label>
              <ul className={`fp-bars ${hasNeg ? "neg" : ""}`}>
                {bars.map((b, i) => (
                  <li key={i} title={`${b.label}: ${numFmt(b.v)}`}>
                    <span className="fp-lbl">{b.label}</span>
                    <span className="fp-track">
                      <i className={b.v < 0 ? "minus" : ""} style={hasNeg ? { width: `${(Math.abs(b.v) / maxAbs) * 50}%`, [b.v < 0 ? "right" : "left"]: "50%" } : { width: `${(b.v / maxAbs) * 100}%` }} />
                    </span>
                    <b className={b.v < 0 ? "down" : ""}>{numFmt(b.v)}</b>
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
