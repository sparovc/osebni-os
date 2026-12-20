import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { bad, body, optDay, str, UUID_RE } from "@/lib/http";
import { normalizeCalendarUrl } from "@/lib/safeFetch";
import { CATEGORIES, parseLines, parsePrice, STATUSES, type DiyStatus } from "@/lib/diy";
import { aiPlan, loadDiy, ownProject } from "@/lib/diyDb";

export const dynamic = "force-dynamic";

const LIMITS = { projects: 100, items: 200 };

function link(v: unknown): string | null | undefined {
  const l = str(v, 500);
  if (!l) return null;
  const u = normalizeCalendarUrl(l);
  return u ? u.toString() : undefined;
}

function money(v: unknown): number | null | undefined {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : parsePrice(String(v));
  return n != null && n >= 0 && n <= 1_000_000 ? Math.round(n * 100) / 100 : undefined;
}

/** A project's fields; only those in the body when editing. A status change stamps started/done. */
function projectFields(b: Record<string, unknown>, partial: boolean): Record<string, unknown> | string {
  const out: Record<string, unknown> = {};
  if (!partial || "title" in b) {
    const t = str(b.title, 120);
    if (!t) return "Give the project a name.";
    out.title = t;
  }
  if ("category" in b || !partial) {
    const c = (b.category ?? "other") as string;
    if (!CATEGORIES.some((x) => x.id === c)) return "Unknown category.";
    out.category = c;
  }
  if ("status" in b || !partial) {
    const s = (b.status ?? "idea") as DiyStatus;
    if (!STATUSES.includes(s)) return "Unknown status.";
    out.status = s;
  }
  if ("budget" in b) {
    const m = money(b.budget);
    if (m === undefined) return "Budget should be an amount like 120.";
    out.budget = m;
  }
  if ("due" in b) {
    const d = optDay(b.due);
    if (d === undefined) return "Pick a date.";
    out.due = d;
  }
  if ("link" in b) {
    const l = link(b.link);
    if (l === undefined) return "The link must start with https://.";
    out.link = l;
  }
  if ("note" in b) out.note = str(b.note, 2000) || null;
  return out;
}

/** A step's or part's fields; only those in the body when editing. */
function itemFields(b: Record<string, unknown>, partial: boolean): Record<string, unknown> | string {
  const out: Record<string, unknown> = {};
  if (!partial || "text" in b) {
    const t = str(b.text, 160);
    if (!t) return "Write what it is.";
    out.text = t;
  }
  if ("price" in b) {
    const m = money(b.price);
    if (m === undefined) return "Price should be an amount like 12.50.";
    out.price = m;
  }
  if ("qty" in b) {
    const q = Number(b.qty);
    if (!(Number.isInteger(q) && q >= 1 && q <= 999)) return "Quantity should be 1 to 999.";
    out.qty = q;
  }
  if ("link" in b) {
    const l = link(b.link);
    if (l === undefined) return "The link must start with https://.";
    out.link = l;
  }
  if ("done" in b) {
    out.done = b.done === true;
    out.done_at = b.done === true ? new Date() : null;
  }
  return out;
}

/** { projects, totals, ai } · ?only=doing for the Today card. */
export async function GET(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  return Response.json(await loadDiy(u.id, new URL(req.url).searchParams.get("only") === "doing"));
}

/**
 * { type: "project", ...fields } · { type: "item", project_id, kind: "step" | "part", text, price?, qty?, link? }
 * · { type: "lines", project_id, kind, text } (pasted list) · { type: "plan", project_id } (AI steps and parts).
 */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  const sql = await db();
  if (b.type === "project") {
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from diy_projects where user_id = ${u.id}`;
    if (n >= LIMITS.projects) return bad(`At most ${LIMITS.projects} projects. Delete old ones first.`);
    const f = projectFields(b, false);
    if (typeof f === "string") return bad(f);
    if (f.status === "doing") f.started_at = new Date();
    if (f.status === "done") f.done_at = new Date();
    await sql`insert into diy_projects ${sql({ ...f, user_id: u.id })}`;
    return Response.json(await loadDiy(u.id));
  }
  const p = await ownProject(sql, u.id, b.project_id);
  if (!p) return bad("Unknown project.", 404);
  const kind = b.kind === "part" ? "part" : "step";
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from diy_items where project_id = ${p.id}`;
  type Row = {
    user_id: string;
    project_id: string;
    type: string;
    text: string;
    price: number | null;
    qty: number;
    link: string | null;
    from_ai: boolean;
  };
  const row = (type: string, text: string, more: Partial<Row> = {}): Row => ({
    user_id: u.id,
    project_id: p.id,
    type,
    text,
    price: null,
    qty: 1,
    link: null,
    from_ai: false,
    ...more,
  });
  let rows: Row[] = [];
  if (b.type === "item") {
    const f = itemFields(b, false);
    if (typeof f === "string") return bad(f);
    rows = [
      row(kind, f.text as string, {
        price: (f.price as number | null | undefined) ?? null,
        qty: (f.qty as number | undefined) ?? 1,
        link: (f.link as string | null | undefined) ?? null,
      }),
    ];
  } else if (b.type === "lines") {
    rows = parseLines(str(b.text, 20000), kind).map((x) => row(kind, x.text, { price: x.price, qty: x.qty }));
    if (!rows.length) return bad("Nothing to add: one per line.");
  } else if (b.type === "plan") {
    const have = await sql<{ text: string }[]>`select text from diy_items where project_id = ${p.id}`;
    const plan = await aiPlan(p, have.map((h) => h.text));
    if (!plan) return bad("The AI isn't available right now. Try again later.", 502);
    rows = [
      ...plan.steps.map((text) => row("step", text, { from_ai: true })),
      ...plan.parts.map((text) => row("part", text, { from_ai: true })),
    ];
    if (!rows.length) return bad("The AI had nothing to add.");
  } else return bad("Unknown type.");
  if (n + rows.length > LIMITS.items) return bad(`At most ${LIMITS.items} steps and parts in one project.`);
  // Steps keep the order they were written in: each row a millisecond later.
  const t0 = Date.now();
  await sql`insert into diy_items ${sql(rows.map((r, i) => ({ ...r, created_at: new Date(t0 + i) })))}`;
  return Response.json(await loadDiy(u.id));
}

/** { type: "project" | "item", id, ...fields }. */
export async function PATCH(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  if (typeof b.id !== "string" || !UUID_RE.test(b.id)) return bad("Unknown item.");
  const sql = await db();
  if (b.type === "project") {
    const f = projectFields(b, true);
    if (typeof f === "string") return bad(f);
    if (!Object.keys(f).length) return bad("Nothing to change.");
    // Moving on the board stamps when it started and finished (moving back clears the finish).
    const stamp =
      f.status === "doing"
        ? sql`, started_at = coalesce(started_at, now()), done_at = null`
        : f.status === "done"
          ? sql`, started_at = coalesce(started_at, now()), done_at = coalesce(done_at, now())`
          : f.status === "idea"
            ? sql`, done_at = null`
            : sql``;
    const r = await sql`update diy_projects set ${sql(f)} ${stamp} where id = ${b.id} and user_id = ${u.id} returning id`;
    if (!r.length) return bad("Unknown project.", 404);
  } else if (b.type === "item") {
    const f = itemFields(b, true);
    if (typeof f === "string") return bad(f);
    if (!Object.keys(f).length) return bad("Nothing to change.");
    const r = await sql`update diy_items set ${sql(f)} where id = ${b.id} and user_id = ${u.id} returning id`;
    if (!r.length) return bad("Unknown item.", 404);
  } else return bad("Unknown type.");
  return Response.json(await loadDiy(u.id));
}

/** ?type=project|item&id=… */
export async function DELETE(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const q = new URL(req.url).searchParams;
  const id = q.get("id") ?? "";
  if (!UUID_RE.test(id)) return bad("Unknown item.");
  const sql = await db();
  if (q.get("type") === "project") await sql`delete from diy_projects where id = ${id} and user_id = ${u.id}`;
  else if (q.get("type") === "item") await sql`delete from diy_items where id = ${id} and user_id = ${u.id}`;
  else return bad("Unknown type.");
  return Response.json(await loadDiy(u.id));
}
