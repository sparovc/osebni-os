import { db } from "./db";
import { groqChat, groqConfigured } from "./groq";
import { TZ } from "./calendars";
import { cleanPlan, totals, type DiyItem, type DiyProject } from "./diy";

type Sql = Awaited<ReturnType<typeof db>>;
const month = () => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date()).slice(0, 7);

/** All projects with their steps and parts, the money totals, and whether AI plans are available. */
export async function loadDiy(userId: string, onlyDoing = false) {
  const sql = await db();
  type Row = Omit<DiyProject, "items" | "budget"> & { budget: string | null };
  const rows = await sql<Row[]>`
    select id, title, category, status, budget, note, link, to_char(due, 'YYYY-MM-DD') as due,
      started_at, done_at, created_at
    from diy_projects where user_id = ${userId} ${onlyDoing ? sql`and status = 'doing'` : sql``}
    order by case status when 'doing' then 0 when 'idea' then 1 else 2 end,
      coalesce(done_at, started_at, created_at) desc`;
  const ids = rows.map((r) => r.id);
  type ItemRow = Omit<DiyItem, "price" | "qty"> & { price: string | null; qty: string };
  const items = ids.length
    ? await sql<ItemRow[]>`
        select id, project_id, type, text, price, qty, link, done, done_at, from_ai from diy_items
        where user_id = ${userId} and project_id = any(${ids}::uuid[]) order by created_at`
    : [];
  const byProject = new Map<string, DiyItem[]>();
  for (const i of items) {
    const it: DiyItem = { ...i, price: i.price == null ? null : Number(i.price), qty: Number(i.qty) };
    byProject.set(i.project_id, [...(byProject.get(i.project_id) ?? []), it]);
  }
  const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : (d as string | null));
  const projects: DiyProject[] = rows.map((r) => ({
    ...r,
    budget: r.budget == null ? null : Number(r.budget),
    started_at: iso(r.started_at),
    done_at: iso(r.done_at),
    created_at: iso(r.created_at)!,
    items: (byProject.get(r.id) ?? []).map((i) => ({ ...i, done_at: iso(i.done_at) })),
  }));
  return { projects, totals: totals(projects, month()), ai: groqConfigured() };
}

/** The project, if it is the user's. */
export async function ownProject(sql: Sql, userId: string, id: unknown) {
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [p] = await sql<{ id: string; title: string; category: string; note: string | null }[]>`
    select id, title, category, note from diy_projects where id = ${id} and user_id = ${userId}`;
  return p ?? null;
}

const PLAN = `You help plan a DIY project (a practical home, room, car, clothes or tech project). Reply with JSON only:
{"steps": ["<step>", ...], "parts": ["<material, part or tool to get>", ...]}
Rules:
- 4 to 10 concrete steps in order, each a short imperative sentence in English (e.g. "Measure the wall and mark the shelf height").
- Up to 12 parts: materials, parts and tools someone would need to buy or borrow, with sizes or amounts where it matters. Names only: no prices, no shops, no brands unless the project names one.
- Leave out anything the user already listed. Keep it safe: mention protective gear or an expert where a step is risky (electricity, car brakes).`;

/** AI steps and parts for a project (no prices: the user adds real ones). */
export async function aiPlan(p: { title: string; category: string; note: string | null }, have: string[]) {
  const text = await groqChat(
    [
      { role: "system", content: PLAN },
      { role: "user", content: JSON.stringify({ project: p.title, category: p.category, notes: p.note, alreadyListed: have }) },
    ],
    { json: true, temperature: 0.4, maxTokens: 700 },
  );
  if (!text) return null;
  try {
    return cleanPlan(JSON.parse(text), have);
  } catch {
    return null;
  }
}
