"use client";

import { useEffect, useState } from "react";
import {
  CATEGORIES,
  eur,
  projectSums,
  STATUS_LABEL,
  STATUSES,
  type DiyItem,
  type DiyProject,
  type DiyStatus,
} from "@/lib/diy";

type Data = {
  projects: DiyProject[];
  totals: { spentMonth: number; spentAll: number; toBuy: number };
  ai: boolean;
};
type Act = (method: string, body?: unknown, query?: string) => Promise<string>;

async function send(method: string, url: string, body?: unknown) {
  const r = await fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "That didn't work. Try again.");
  return j;
}

const CAT_LABEL = Object.fromEntries(CATEGORIES.map((c) => [c.id, c.label])) as Record<string, string>;
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Ljubljana" }).format(new Date());
const daysTo = (day: string) => Math.round((Date.parse(`${day}T12:00:00Z`) - Date.parse(`${today()}T12:00:00Z`)) / 864e5);
const dueText = (day: string) => {
  const n = daysTo(day);
  return n < 0 ? `${-n} days late` : n === 0 ? "due today" : n === 1 ? "due tomorrow" : `due in ${n} days`;
};
const NEXT: Record<DiyStatus, { to: DiyStatus; label: string }[]> = {
  idea: [{ to: "doing", label: "Start →" }],
  doing: [
    { to: "idea", label: "← Idea" },
    { to: "done", label: "Done ✓" },
  ],
  done: [{ to: "doing", label: "↺ Reopen" }],
};

/**
 * DIY: practical projects on a board (ideas, in progress, done), each with steps to tick off and parts
 * to buy with prices, so you see what a project costs and what's left.
 */
export default function Diy() {
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [col, setCol] = useState<DiyStatus>("doing");
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  useEffect(() => {
    send("GET", "/api/diy")
      .then((d: Data) => {
        setData(d);
        // On a phone, start on the column that has something.
        if (!d.projects.some((p) => p.status === "doing")) setCol(d.projects.some((p) => p.status === "idea") ? "idea" : "doing");
      })
      .catch((e) => setErr(e.message));
  }, []);
  const act: Act = async (method, body, query = "") => {
    try {
      setData(await send(method, `/api/diy${query}`, body));
      return "";
    } catch (e) {
      return (e as Error).message;
    }
  };
  if (!data)
    return (
      <div className="single diy">
        <section className="card">
          <h2>DIY projects</h2>
          <p className={err ? "err" : "muted"}>{err || "Loading…"}</p>
        </section>
      </div>
    );
  const t = data.totals;
  return (
    <div className="diy">
      <section className="card diy-top">
        <div className="st-head">
          <h2>DIY projects</h2>
          <button className="btn" onClick={() => setAdding((a) => !a)} aria-expanded={adding}>
            {adding ? "Close" : "+ New project"}
          </button>
        </div>
        <p className="diy-sums">
          <span>
            <b>{eur(t.spentMonth)}</b> <small className="muted">spent this month</small>
          </span>
          <span>
            <b>{eur(t.toBuy)}</b> <small className="muted">still to buy for projects in progress</small>
          </span>
          <span>
            <b>{eur(t.spentAll)}</b> <small className="muted">spent in all</small>
          </span>
        </p>
        {adding && (
          <ProjectForm
            onSave={async (f) => {
              const e = await act("POST", { type: "project", ...f });
              if (!e) {
                setAdding(false);
                setCol((f.status as DiyStatus) || "idea");
              }
              return e;
            }}
          />
        )}
        <div className="diy-colpick" role="tablist" aria-label="Column">
          {STATUSES.map((s) => (
            <button key={s} role="tab" aria-selected={col === s} className={`chip${col === s ? " on" : ""}`} onClick={() => setCol(s)}>
              {STATUS_LABEL[s]} · {data.projects.filter((p) => p.status === s).length}
            </button>
          ))}
        </div>
      </section>
      <div className="diy-board" data-col={col}>
        {STATUSES.map((s) => {
          const list = data.projects.filter((p) => p.status === s);
          return (
            <section key={s} className={`card diy-col ${s}`}>
              <h2>
                {STATUS_LABEL[s]} · {list.length}
              </h2>
              {list.length ? (
                <ul className="list diy-list">
                  {list.map((p) => (
                    <ProjectCard
                      key={p.id}
                      p={p}
                      ai={data.ai}
                      open={openId === p.id}
                      onOpen={() => setOpenId(openId === p.id ? null : p.id)}
                      onMoved={(to) => setCol(to)}
                      act={act}
                    />
                  ))}
                </ul>
              ) : (
                <p className="muted small">
                  {s === "idea"
                    ? "Room, car or build ideas go here. Add one with + New project."
                    : s === "doing"
                      ? "Nothing in progress. Start an idea."
                      : "Finished projects show up here with what they cost."}
                </p>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}

type ProjectDraft = { title: string; category: string; status: string; budget: string; due: string; link: string; note: string };

function ProjectForm({ p, onSave }: { p?: DiyProject; onSave: (f: Record<string, unknown>) => Promise<string> }) {
  const [f, setF] = useState<ProjectDraft>({
    title: p?.title ?? "",
    category: p?.category ?? "room",
    status: p?.status ?? "idea",
    budget: p?.budget != null ? String(p.budget) : "",
    due: p?.due ?? "",
    link: p?.link ?? "",
    note: p?.note ?? "",
  });
  const [err, setErr] = useState("");
  const set = (k: keyof ProjectDraft) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <form
      className="st-form"
      onSubmit={async (e) => {
        e.preventDefault();
        setErr(await onSave({ ...f, ...(p ? { status: undefined } : {}) }));
      }}
    >
      <label className="wide">
        Project
        <input value={f.title} onChange={set("title")} placeholder="LED strip behind the desk" maxLength={120} required />
      </label>
      <label>
        Kind
        <select value={f.category} onChange={set("category")}>
          {CATEGORIES.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
      {!p && (
        <label>
          Column
          <select value={f.status} onChange={set("status")}>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        Budget €
        <input value={f.budget} onChange={set("budget")} inputMode="decimal" placeholder="80" />
      </label>
      <label>
        Finish by
        <input type="date" value={f.due} onChange={set("due")} />
      </label>
      <label className="wide">
        Link (guide, video, inspiration)
        <input value={f.link} onChange={set("link")} inputMode="url" placeholder="https://…" />
      </label>
      <label className="wide">
        Notes
        <textarea value={f.note} onChange={set("note")} rows={3} maxLength={2000} placeholder="Measurements, colours, what you want it to look like" />
      </label>
      {err && <p className="err wide">{err}</p>}
      <button className="btn wide">{p ? "Save" : "Add project"}</button>
    </form>
  );
}

function ProjectCard(props: {
  p: DiyProject;
  ai: boolean;
  open: boolean;
  onOpen: () => void;
  onMoved: (to: DiyStatus) => void;
  act: Act;
}) {
  const { p, act } = props;
  const [msg, setMsg] = useState("");
  const s = projectSums(p);
  const pct = s.steps ? Math.round((s.stepsDone / s.steps) * 100) : 0;
  const money =
    s.parts === 0
      ? p.budget != null
        ? `Budget ${eur(p.budget)}`
        : null
      : p.status === "done"
        ? `Cost ${eur(s.spent)}`
        : `${eur(s.spent)} spent · ${eur(s.toBuy)} to buy${p.budget != null ? ` · budget ${eur(p.budget)}` : ""}`;
  return (
    <li className={`diy-card${props.open ? " open" : ""}`}>
      <button className="diy-sum as-link" onClick={props.onOpen} aria-expanded={props.open}>
        <span className="diy-title">
          <b>{p.title}</b>
          <span className="diy-cat">{CAT_LABEL[p.category] ?? p.category}</span>
        </span>
        {s.steps > 0 && (
          <span className="diy-prog" aria-label={`${s.stepsDone} of ${s.steps} steps done`}>
            <span style={{ width: `${pct}%` }} />
          </span>
        )}
        <small className="muted">
          {[s.steps ? `${s.stepsDone}/${s.steps} steps` : null, money, p.due && p.status !== "done" ? dueText(p.due) : null].filter(Boolean).join(" · ") ||
            "No steps or parts yet"}
        </small>
        {s.over != null && <small className="diy-over">Parts are {eur(s.over)} over budget</small>}
        {p.status === "doing" && s.next && <small className="diy-next">Next: {s.next}</small>}
      </button>
      <div className="row-btns diy-move">
        {NEXT[p.status].map((n) => (
          <button
            key={n.to}
            className={n.to === "done" || n.to === "doing" ? "btn" : "btn ghost"}
            onClick={async () => {
              const e = await act("PATCH", { type: "project", id: p.id, status: n.to });
              setMsg(e);
              if (!e) props.onMoved(n.to);
            }}
          >
            {n.label}
          </button>
        ))}
      </div>
      {msg && <p className="err">{msg}</p>}
      {props.open && <ProjectDetail p={p} ai={props.ai} act={act} />}
    </li>
  );
}

function ProjectDetail({ p, ai, act }: { p: DiyProject; ai: boolean; act: Act }) {
  const [editing, setEditing] = useState(false);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const s = projectSums(p);
  const steps = p.items.filter((i) => i.type === "step");
  const parts = p.items.filter((i) => i.type === "part");
  if (editing)
    return (
      <div className="diy-body">
        <ProjectForm
          p={p}
          onSave={async (f) => {
            const e = await act("PATCH", { type: "project", id: p.id, ...f });
            if (!e) setEditing(false);
            return e;
          }}
        />
        <button className="btn ghost" onClick={() => setEditing(false)}>
          Cancel
        </button>
      </div>
    );
  return (
    <div className="diy-body">
      {p.note && <p className="small diy-note">{p.note}</p>}
      <h3>
        Steps {s.steps ? `· ${s.stepsDone}/${s.steps}` : ""}
      </h3>
      <ul className="list diy-items">
        {steps.map((i) => (
          <ItemRow key={i.id} i={i} act={act} />
        ))}
      </ul>
      <AddItem projectId={p.id} kind="step" act={act} />
      <h3>
        Parts and materials
        {s.parts ? ` · ${eur(s.planned)}` : ""}
      </h3>
      {s.parts > 0 && (
        <p className="small muted">
          Bought {s.bought}/{s.parts} ({eur(s.spent)}) · to buy {eur(s.toBuy)}
          {s.unpriced ? ` · ${s.unpriced} without a price` : ""}
          {p.budget != null ? ` · budget ${eur(p.budget)}` : ""}
        </p>
      )}
      <ul className="list diy-items">
        {parts.map((i) => (
          <ItemRow key={i.id} i={i} act={act} />
        ))}
      </ul>
      <AddItem projectId={p.id} kind="part" act={act} />
      {msg && <p className="err">{msg}</p>}
      <div className="row-btns">
        {ai && (
          <button
            className="btn ghost"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setMsg(await act("POST", { type: "plan", project_id: p.id }));
              setBusy(false);
            }}
          >
            {busy ? "Thinking…" : "Suggest steps and parts (AI)"}
          </button>
        )}
        {p.link && (
          <a className="btn ghost" href={p.link} target="_blank" rel="noopener noreferrer">
            Open link ↗
          </a>
        )}
        <button className="btn ghost" onClick={() => setEditing(true)}>
          Edit
        </button>
        <button
          className="btn ghost danger"
          onClick={async () => {
            if (confirm(`Delete “${p.title}” with its steps and parts?`)) setMsg(await act("DELETE", undefined, `?type=project&id=${p.id}`));
          }}
        >
          Delete
        </button>
      </div>
    </div>
  );
}

function ItemRow({ i, act }: { i: DiyItem; act: Act }) {
  const [editing, setEditing] = useState(false);
  const [f, setF] = useState({ text: i.text, price: i.price != null ? String(i.price) : "", qty: String(i.qty), link: i.link ?? "" });
  const [msg, setMsg] = useState("");
  // Ticks change at once; the server's answer follows.
  const [done, setDone] = useState(i.done);
  useEffect(() => setDone(i.done), [i.done]);
  const part = i.type === "part";
  if (editing)
    return (
      <li className="diy-item editing">
        <form
          className="diy-add"
          onSubmit={async (e) => {
            e.preventDefault();
            const err = await act("PATCH", { type: "item", id: i.id, ...(part ? f : { text: f.text }) });
            setMsg(err);
            if (!err) setEditing(false);
          }}
        >
          <input aria-label="What" value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} maxLength={160} required />
          {part && (
            <>
              <input aria-label="Price €" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} inputMode="decimal" placeholder="€" />
              <input aria-label="Quantity" value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} inputMode="numeric" />
              <input aria-label="Link" value={f.link} onChange={(e) => setF({ ...f, link: e.target.value })} inputMode="url" placeholder="https://… (shop)" />
            </>
          )}
          <span className="row-btns">
            <button className="btn">Save</button>
            <button type="button" className="btn ghost" onClick={() => setEditing(false)}>
              Cancel
            </button>
          </span>
          {msg && <p className="err">{msg}</p>}
        </form>
      </li>
    );
  return (
    <li className={`diy-item${done ? " done" : ""}`}>
      <label className="st-check">
        <input
          type="checkbox"
          checked={done}
          aria-label={part ? `Bought: ${i.text}` : `Done: ${i.text}`}
          onChange={async (e) => {
            setDone(e.target.checked);
            setMsg(await act("PATCH", { type: "item", id: i.id, done: e.target.checked }));
          }}
        />
        <span>
          {i.text}
          {i.from_ai && <span className="diy-ai">AI</span>}
          {part && (
            <small className="muted">
              {i.price != null ? `${i.qty > 1 ? `${i.qty} × ${eur(i.price)} = ` : ""}${eur(i.price * i.qty)}` : i.qty > 1 ? `${i.qty} ×, no price yet` : "no price yet"}
            </small>
          )}
        </span>
      </label>
      <span className="diy-item-acts">
        {i.link && (
          <a className="chip" href={i.link} target="_blank" rel="noopener noreferrer" aria-label={`Open link for ${i.text}`}>
            ↗
          </a>
        )}
        <button className="chip" onClick={() => setEditing(true)} aria-label={`Edit ${i.text}`}>
          {part && i.price == null ? "+ €" : "Edit"}
        </button>
        <button className="x" aria-label={`Remove ${i.text}`} onClick={async () => setMsg(await act("DELETE", undefined, `?type=item&id=${i.id}`))}>
          ×
        </button>
      </span>
      {msg && <p className="err">{msg}</p>}
    </li>
  );
}

function AddItem({ projectId, kind, act }: { projectId: string; kind: "step" | "part"; act: Act }) {
  const [text, setText] = useState("");
  const [price, setPrice] = useState("");
  const [qty, setQty] = useState("1");
  const [list, setList] = useState("");
  const [msg, setMsg] = useState("");
  const part = kind === "part";
  return (
    <>
      <form
        className={`diy-add${part ? " part" : ""}`}
        onSubmit={async (e) => {
          e.preventDefault();
          const err = await act("POST", { type: "item", project_id: projectId, kind, text, ...(part ? { price, qty } : {}) });
          setMsg(err);
          if (!err) {
            setText("");
            setPrice("");
            setQty("1");
          }
        }}
      >
        <input
          aria-label={part ? "New part" : "New step"}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={part ? "e.g. LED strip 5 m" : "e.g. Measure the desk"}
          maxLength={160}
          required
        />
        {part && (
          <>
            <input aria-label="Price €" value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" placeholder="€" />
            <input aria-label="Quantity" value={qty} onChange={(e) => setQty(e.target.value)} inputMode="numeric" />
          </>
        )}
        <button className="btn">Add</button>
      </form>
      <details className="diy-paste">
        <summary>Paste a list of {part ? "parts" : "steps"}</summary>
        <p className="small muted">{part ? <>One per line: <code>Part; price; quantity</code>, e.g. <code>LED strip 5 m; 19,99; 2</code></> : "One step per line."}</p>
        <textarea aria-label={part ? "Parts list" : "Steps list"} rows={4} value={list} onChange={(e) => setList(e.target.value)} />
        <button
          className="btn ghost"
          disabled={!list.trim()}
          onClick={async () => {
            const err = await act("POST", { type: "lines", project_id: projectId, kind, text: list });
            setMsg(err);
            if (!err) setList("");
          }}
        >
          Add all
        </button>
      </details>
      {msg && <p className="err">{msg}</p>}
    </>
  );
}

/** Today: projects in progress with their next step; nothing when there are none. */
export function DiyCard({ onMore }: { onMore: () => void }) {
  const [data, setData] = useState<Data | null>(null);
  useEffect(() => {
    send("GET", "/api/diy?only=doing")
      .then(setData)
      .catch(() => {});
  }, []);
  const doing = data?.projects ?? [];
  if (!doing.length) return null;
  return (
    <section className="card diy-today">
      <h2>DIY · in progress</h2>
      <ul className="list">
        {doing.slice(0, 3).map((p) => {
          const s = projectSums(p);
          return (
            <li key={p.id} className="diy-today-row">
              <span className="st-t">
                <b>{p.title}</b>
                <small className="muted">
                  {[s.steps ? `${s.stepsDone}/${s.steps} steps` : null, s.toBuy > 0 ? `${eur(s.toBuy)} to buy` : null, p.due ? dueText(p.due) : null]
                    .filter(Boolean)
                    .join(" · ") || CAT_LABEL[p.category]}
                </small>
                {s.next && <small className="diy-next">Next: {s.next}</small>}
              </span>
            </li>
          );
        })}
      </ul>
      <button className="link" onClick={onMore}>
        All projects →
      </button>
    </section>
  );
}
