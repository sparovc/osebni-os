"use client";

import { useEffect, useMemo, useState } from "react";
import { parseCsv, type Cell, type Sheet } from "@/lib/plan";

type Plan = { fileName: string; sheets: Sheet[]; updatedAt: string };

const numFmt = (v: number) => v.toLocaleString("en-GB", { maximumFractionDigits: Number.isInteger(v) ? 0 : 2 });
const show = (v: Cell) => (v === null ? "" : typeof v === "number" ? numFmt(v) : typeof v === "boolean" ? (v ? "yes" : "no") : v);
const dateFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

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

/** Your own spreadsheet (e.g. a financial plan): upload once, see it on every device, chart a column. */
export default function FinancePlan() {
  const [plan, setPlan] = useState<Plan | null | undefined>(undefined);
  const [tab, setTab] = useState(0);
  const [col, setCol] = useState<number>(-1);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; err?: boolean } | null>(null);

  useEffect(() => {
    fetch("/api/plan").then((r) => (r.ok ? r.json() : null)).then(setPlan).catch(() => setPlan(null));
  }, []);

  const sheet = plan?.sheets[Math.min(tab, (plan?.sheets.length ?? 1) - 1)];
  const header = useMemo(() => sheet?.rows[0] ?? [], [sheet]);
  const body = useMemo(() => sheet?.rows.slice(1) ?? [], [sheet]);
  // Columns that hold numbers in most filled rows can be charted.
  const numericCols = useMemo(
    () =>
      header
        .map((_, i) => i)
        .filter((i) => {
          const vals = body.map((r) => r[i]).filter((v) => v !== null);
          return vals.length >= 2 && vals.filter((v) => typeof v === "number").length / vals.length >= 0.6;
        }),
    [header, body],
  );
  useEffect(() => setCol(numericCols[0] ?? -1), [numericCols]);

  const bars = useMemo(() => {
    if (col < 0) return [];
    const labelCol = header.findIndex((_, i) => i !== col && body.some((r) => typeof r[i] === "string"));
    return body
      .filter((r) => typeof r[col] === "number" && (labelCol < 0 || r[labelCol] !== null))
      .slice(0, 40)
      .map((r, i) => ({ label: labelCol < 0 ? `Row ${i + 2}` : show(r[labelCol]), v: r[col] as number }));
  }, [col, header, body]);
  const maxAbs = Math.max(1e-9, ...bars.map((b) => Math.abs(b.v)));
  const hasNeg = bars.some((b) => b.v < 0);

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
    if (!confirm("Remove your uploaded table?")) return;
    await fetch("/api/plan", { method: "DELETE" });
    setPlan(null);
    setMsg(null);
  }

  return (
    <section className="card fp">
      <h2>My financial plan</h2>
      {plan === undefined ? (
        <p className="muted">Loading…</p>
      ) : !plan ? (
        <p className="muted">Upload your own spreadsheet (.xlsx or .csv), e.g. a budget or savings plan. It’s stored only under your account, so you see it on every device.</p>
      ) : (
        <p className="small muted">
          {plan.fileName} · updated {dateFmt.format(new Date(plan.updatedAt))}. Formulas show their last saved result; upload again after you change the file.
        </p>
      )}

      <div className="fp-actions">
        <label className={`btn ${busy ? "disabled" : ""}`}>
          {busy ? "Reading…" : plan ? "Upload new version" : "Upload file"}
          <input type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" hidden disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) upload(f); }} />
        </label>
        {plan && <button className="btn ghost" onClick={remove}>Remove</button>}
      </div>
      {msg && <p className={msg.err ? "err small" : "ok small"} role="status">{msg.text}</p>}

      {plan && sheet && (
        <>
          {plan.sheets.length > 1 && (
            <div className="chips fp-tabs" role="tablist">
              {plan.sheets.map((s, i) => (
                <button key={i} role="tab" aria-selected={i === tab} className={`chip ${i === tab ? "on" : ""}`} onClick={() => setTab(i)}>{s.name}</button>
              ))}
            </div>
          )}
          <div className="fp-scroll">
            <table className="fp-table">
              <thead>
                <tr>{header.map((h, i) => <th key={i} className={typeof h === "number" ? "num" : ""}>{show(h)}</th>)}</tr>
              </thead>
              <tbody>
                {body.map((r, ri) => (
                  <tr key={ri}>
                    {r.map((v, ci) => (
                      <td key={ci} className={typeof v === "number" ? `num ${v < 0 ? "down" : ""}` : ""}>{show(v)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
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
