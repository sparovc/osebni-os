export const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
export const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
export const UUID_RE = /^[0-9a-f-]{36}$/i;

export const bad = (error: string, status = 400) => Response.json({ error }, { status });

export async function body(req: Request): Promise<Record<string, unknown>> {
  try {
    const j = await req.json();
    return j && typeof j === "object" ? (j as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function str(v: unknown, max = 200): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

export function optDay(v: unknown): string | null | undefined {
  if (v === null || v === "") return null;
  if (typeof v === "string" && DAY_RE.test(v)) return v;
  return undefined;
}

export function optTime(v: unknown): string | null | undefined {
  if (v === null || v === "") return null;
  if (typeof v === "string" && TIME_RE.test(v)) return v;
  return undefined;
}
