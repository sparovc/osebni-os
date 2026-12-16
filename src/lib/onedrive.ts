/**
 * Link to one spreadsheet in the user's OneDrive (Microsoft Graph, delegated Files.ReadWrite).
 * The site keeps a copy of the cell values and checks the file again every few minutes. Edits made
 * on the site are written into the file itself (see editLinked), so Excel on every device sees them.
 *
 * Needs an app registration in Microsoft Entra (MS_CLIENT_ID, MS_CLIENT_SECRET). The refresh token
 * is stored encrypted with a key derived from MS_CLIENT_SECRET (or ONEDRIVE_TOKEN_KEY).
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { db } from "./db";
import { cleanSheets, parseCsv, type Cell, type Sheet } from "./plan";
import { formulaCells, validationLists, type ListSource } from "./xlsx";

const LOGIN = () => (process.env.MS_LOGIN_URL || "https://login.microsoftonline.com").replace(/\/$/, "");
const GRAPH = () => (process.env.GRAPH_URL || "https://graph.microsoft.com/v1.0").replace(/\/$/, "");
const TENANT = () => process.env.MS_TENANT || "common";
export const SCOPE = "offline_access Files.ReadWrite";
export const STATE_COOKIE = "oos_ms";
export const MAX_BYTES = 5 * 1024 * 1024;
/** How long a check of the file is trusted before the next page load looks again. */
export const RECHECK_MS = 2 * 60e3;

export const configured = () => Boolean(process.env.MS_CLIENT_ID && process.env.MS_CLIENT_SECRET);
export const redirectUri = (origin: string) => `${origin}/api/onedrive/callback`;

export function authorizeUrl(origin: string, state: string, challenge: string) {
  const q = new URLSearchParams({
    client_id: process.env.MS_CLIENT_ID!,
    response_type: "code",
    redirect_uri: redirectUri(origin),
    response_mode: "query",
    scope: SCOPE,
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    prompt: "select_account",
  });
  return `${LOGIN()}/${TENANT()}/oauth2/v2.0/authorize?${q}`;
}

export const pkce = () => {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
};

// ---- token storage -------------------------------------------------------

const key = () => createHash("sha256").update("oos-onedrive:" + (process.env.ONEDRIVE_TOKEN_KEY || process.env.MS_CLIENT_SECRET || "")).digest();

export function seal(text: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString("base64url")).join(".");
}

export function unseal(sealed: string) {
  const [iv, tag, enc] = sealed.split(".").map((p) => Buffer.from(p, "base64url"));
  const d = createDecipheriv("aes-256-gcm", key(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString("utf8");
}

type Tokens = { access_token: string; refresh_token?: string; expires_in: number };

async function tokenRequest(params: Record<string, string>, origin?: string): Promise<Tokens> {
  const body = new URLSearchParams({
    client_id: process.env.MS_CLIENT_ID!,
    client_secret: process.env.MS_CLIENT_SECRET!,
    scope: SCOPE,
    ...(origin ? { redirect_uri: redirectUri(origin) } : {}),
    ...params,
  });
  const r = await fetch(`${LOGIN()}/${TENANT()}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
    signal: AbortSignal.timeout(15000),
  });
  const j = (await r.json().catch(() => ({}))) as Tokens & { error?: string; error_description?: string };
  if (!r.ok || !j.access_token) throw new OneDriveError(j.error === "invalid_grant" ? "reconnect" : "auth", j.error_description?.split("\n")[0] || `Microsoft sign-in failed (HTTP ${r.status}).`);
  return j;
}

export class OneDriveError extends Error {
  constructor(public code: "reconnect" | "auth" | "graph" | "file" | "changed", message: string) {
    super(message);
  }
}

/** Finishes sign-in: swaps the code for tokens and keeps the refresh token. */
export async function connect(userId: string, code: string, verifier: string, origin: string) {
  const t = await tokenRequest({ grant_type: "authorization_code", code, code_verifier: verifier }, origin);
  if (!t.refresh_token) throw new OneDriveError("auth", "Microsoft did not allow offline access. Try again.");
  remember(userId, t);
  const sql = await db();
  await sql`
    insert into onedrive_links (user_id, refresh_enc) values (${userId}, ${seal(t.refresh_token)})
    on conflict (user_id) do update set refresh_enc = excluded.refresh_enc, error = null, connected_at = now()`;
}

// Access tokens live about an hour; keep them in memory so each check doesn't sign in again.
const cache = new Map<string, { token: string; until: number }>();
function remember(userId: string, t: Tokens) {
  cache.set(userId, { token: t.access_token, until: Date.now() + (t.expires_in - 120) * 1000 });
}

async function accessToken(userId: string): Promise<string> {
  const hit = cache.get(userId);
  if (hit && hit.until > Date.now()) return hit.token;
  const sql = await db();
  const [row] = await sql<{ refresh_enc: string }[]>`select refresh_enc from onedrive_links where user_id = ${userId}`;
  if (!row) throw new OneDriveError("reconnect", "OneDrive is not connected.");
  let refresh: string;
  try {
    refresh = unseal(row.refresh_enc);
  } catch {
    throw new OneDriveError("reconnect", "Connect OneDrive again.");
  }
  const t = await tokenRequest({ grant_type: "refresh_token", refresh_token: refresh });
  remember(userId, t);
  // Microsoft sends a new refresh token each time; the old one stops working later.
  if (t.refresh_token && t.refresh_token !== refresh) await sql`update onedrive_links set refresh_enc = ${seal(t.refresh_token)} where user_id = ${userId}`;
  return t.access_token;
}

async function graph(userId: string, path: string, init: { method?: string; body?: Uint8Array; headers?: Record<string, string> } = {}): Promise<Response> {
  const token = await accessToken(userId);
  const r = await fetch(`${GRAPH()}${path}`, {
    method: init.method,
    body: init.body as BodyInit | undefined,
    headers: { Authorization: `Bearer ${token}`, ...init.headers },
    signal: AbortSignal.timeout(30000),
  });
  if (r.status === 412) throw new OneDriveError("changed", "The file changed in the meantime.");
  if (r.status === 423) throw new OneDriveError("file", "The file is locked (open for editing somewhere?). Try again in a minute.");
  if (r.status === 403 && init.method === "PUT") throw new OneDriveError("reconnect", "The site may only read your OneDrive. Disconnect and connect OneDrive again to allow editing.");
  if (r.status === 401) {
    cache.delete(userId);
    throw new OneDriveError("reconnect", "OneDrive refused access. Connect it again.");
  }
  if (r.status === 404) throw new OneDriveError("file", "The file is no longer in your OneDrive (moved or deleted?). Choose it again.");
  if (!r.ok) throw new OneDriveError("graph", `OneDrive answered HTTP ${r.status}.`);
  return r;
}

// ---- files ---------------------------------------------------------------

export type DriveFile = { id: string; driveId: string; name: string; folder: string; modified: string; size: number };
type Item = {
  id: string;
  name: string;
  size?: number;
  cTag?: string;
  eTag?: string;
  webUrl?: string;
  lastModifiedDateTime?: string;
  file?: unknown;
  folder?: { childCount?: number };
  parentReference?: { driveId?: string; path?: string };
  remoteItem?: { id: string; folder?: { childCount?: number }; file?: unknown; parentReference?: { driveId?: string } };
};

export type DriveFolder = { id: string; driveId: string; name: string; count: number };
export type FolderView = { folders: DriveFolder[]; files: DriveFile[] };

const ID_RE = /^[\w!.-]{1,200}$/;
const SELECT = "$select=id,name,size,lastModifiedDateTime,file,folder,parentReference,remoteItem";

function toFile(it: Item): DriveFile {
  return {
    id: it.remoteItem?.id ?? it.id,
    driveId: it.remoteItem?.parentReference?.driveId ?? it.parentReference?.driveId ?? "",
    name: it.name,
    folder: decodeURIComponent((it.parentReference?.path ?? "").replace(/^\/drive(s\/[^/]+)?\/root:?/, "")) || "/",
    modified: it.lastModifiedDateTime ?? "",
    size: it.size ?? 0,
  };
}

/** One folder of the user's OneDrive (root when no id): its subfolders and spreadsheets. */
export async function browseFolder(userId: string, driveId?: string, id?: string): Promise<FolderView> {
  if ((driveId || id) && !(driveId && id && ID_RE.test(driveId) && ID_RE.test(id))) throw new OneDriveError("graph", "Unknown folder.");
  let path: string | null = driveId && id ? `/drives/${driveId}/items/${id}/children?$top=200&${SELECT}` : `/me/drive/root/children?$top=200&${SELECT}`;
  const items: Item[] = [];
  for (let page = 0; path && page < 5; page++) {
    const j = (await (await graph(userId, path)).json()) as { value?: Item[]; "@odata.nextLink"?: string };
    items.push(...(j.value ?? []));
    const next = j["@odata.nextLink"];
    path = next && next.startsWith(GRAPH()) ? next.slice(GRAPH().length) : null;
  }
  const folders = items
    .filter((it) => it.folder || it.remoteItem?.folder)
    .map((it) => ({
      id: it.remoteItem?.id ?? it.id,
      driveId: it.remoteItem?.parentReference?.driveId ?? it.parentReference?.driveId ?? "",
      name: it.name,
      count: it.folder?.childCount ?? it.remoteItem?.folder?.childCount ?? 0,
    }))
    .filter((f) => f.driveId)
    .sort((a, b) => a.name.localeCompare(b.name, "sl"));
  const files = items
    .filter((it) => (it.file !== undefined || it.remoteItem?.file !== undefined) && SHEET_RE.test(it.name))
    .map(toFile)
    .filter((f) => f.driveId)
    .sort((a, b) => b.modified.localeCompare(a.modified));
  return { folders, files };
}

export const SHEET_RE = /\.(xlsx|csv)$/i;

/** Spreadsheets anywhere in the user's OneDrive whose name or text matches the search. */
export async function searchFiles(userId: string, q: string): Promise<DriveFile[]> {
  const term = q.replace(/['\\]/g, " ").trim().slice(0, 60);
  if (!term) return (await browseFolder(userId)).files;
  const r = await graph(userId, `/me/drive/root/search(q='${encodeURIComponent(term)}')?$top=200&${SELECT}`);
  const j = (await r.json()) as { value?: Item[] };
  return (j.value ?? [])
    .filter((it) => (it.file !== undefined || it.remoteItem?.file !== undefined) && SHEET_RE.test(it.name))
    .map(toFile)
    .filter((f) => f.driveId)
    .sort((a, b) => b.modified.localeCompare(a.modified))
    .slice(0, 60);
}

export async function chooseFile(userId: string, driveId: string, itemId: string) {
  const sql = await db();
  await sql`update onedrive_links set drive_id = ${driveId}, item_id = ${itemId}, ctag = null, checked_at = null, error = null where user_id = ${userId}`;
  return sync(userId, true);
}

export async function disconnect(userId: string) {
  cache.delete(userId);
  const sql = await db();
  await sql`delete from onedrive_links where user_id = ${userId}`;
}

/** Turns an .xlsx or .csv file into sheets of plain values. */
export async function readSheets(name: string, buf: Buffer): Promise<Sheet[] | null> {
  if (/\.csv$/i.test(name)) return cleanSheets([{ name: name.replace(/\.csv$/i, ""), rows: parseCsv(buf.toString("utf8").replace(/^\uFEFF/, "")) }]);
  const { default: readXlsxFile } = await import("read-excel-file/node");
  const sheets = (await readXlsxFile(buf)) as unknown as { sheet: string; data: unknown[][] }[];
  let formulas: [number, number][][] = [];
  try {
    formulas = formulaCells(buf);
  } catch {
    // still readable, only formulas aren't marked
  }
  let rules: ListSource[][] = [];
  try {
    rules = validationLists(buf);
  } catch {
    // no dropdowns then
  }
  const cellText = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : v === null || v === undefined ? "" : String(v)).trim();
  const listsFor = (idx: number) => {
    const out: Record<number, string[]> = {};
    for (const rule of rules[idx] ?? []) {
      let values = rule.values ?? [];
      if (rule.ref) {
        const src = rule.ref.sheet ? sheets.find((s) => s.sheet.toLowerCase() === rule.ref!.sheet!.toLowerCase()) : sheets[idx];
        values = [];
        for (let r = rule.ref.r1; r <= Math.min(rule.ref.r2, rule.ref.r1 + 500); r++)
          for (let c = rule.ref.c1; c <= Math.min(rule.ref.c2, rule.ref.c1 + 20); c++) values.push(cellText(src?.data[r]?.[c]));
      }
      values = [...new Set(values.filter(Boolean).map((v) => v.slice(0, 100)))].slice(0, 200);
      if (!values.length) continue;
      for (let c = rule.c1; c <= Math.min(rule.c2, 39); c++) out[c] = values;
    }
    return Object.keys(out).length ? out : undefined;
  };
  return cleanSheets(
    sheets.map((s, idx) => ({
      name: s.sheet,
      idx,
      formulas: formulas[idx],
      lists: listsFor(idx),
      rows: s.data.map((r) => r.map((v) => (v instanceof Date ? v.toISOString().slice(0, 10) : (v as Cell)))),
    })),
  );
}

export type LinkState = { configured: boolean; connected: boolean; file?: string; webUrl?: string; checkedAt?: string; error?: string; needsFile?: boolean };

const safeWebUrl = (u?: string) => (u && /^https:\/\/[\w.-]+\.(live\.com|sharepoint\.com|microsoft\.com|1drv\.ms)\//.test(u) ? u.slice(0, 500) : null);

/**
 * Checks the linked file and, when it changed, reads it into the user's plan.
 * Without force it does nothing if it checked less than RECHECK_MS ago.
 */
export async function sync(userId: string, force = false): Promise<LinkState> {
  if (!configured()) return { configured: false, connected: false };
  const sql = await db();
  const [l] = await sql<{ drive_id: string | null; item_id: string | null; name: string | null; ctag: string | null; web_url: string | null; checked_at: Date | null; error: string | null }[]>`
    select drive_id, item_id, name, ctag, web_url, checked_at, error from onedrive_links where user_id = ${userId}`;
  if (!l) return { configured: true, connected: false };
  if (!l.item_id || !l.drive_id) return { configured: true, connected: true, needsFile: true };
  const state = (over: Partial<LinkState> = {}): LinkState => ({
    configured: true,
    connected: true,
    file: l.name ?? undefined,
    webUrl: l.web_url ?? undefined,
    checkedAt: l.checked_at?.toISOString(),
    error: l.error ?? undefined,
    ...over,
  });
  if (!force && l.checked_at && Date.now() - l.checked_at.getTime() < RECHECK_MS) return state();

  try {
    const base = `/drives/${encodeURIComponent(l.drive_id)}/items/${encodeURIComponent(l.item_id)}`;
    const meta = (await (await graph(userId, `${base}?$select=id,name,size,cTag,eTag,webUrl,lastModifiedDateTime`)).json()) as Item;
    const [plan] = await sql<{ n: number }[]>`select 1 as n from finance_plans where user_id = ${userId}`;
    if (!force && plan && meta.cTag && meta.cTag === l.ctag) {
      const [t] = await sql<{ checked_at: Date }[]>`update onedrive_links set checked_at = now(), error = null where user_id = ${userId} returning checked_at`;
      return state({ checkedAt: t.checked_at.toISOString(), error: undefined });
    }
    if ((meta.size ?? 0) > MAX_BYTES) throw new OneDriveError("file", "The file is larger than 5 MB.");
    const r = await graph(userId, `${base}/content`);
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > MAX_BYTES) throw new OneDriveError("file", "The file is larger than 5 MB.");
    const sheets = await readSheets(meta.name, buf).catch(() => null);
    if (!sheets) throw new OneDriveError("file", "Could not read the file. Is it an .xlsx or .csv spreadsheet?");
    await sql`
      insert into finance_plans (user_id, file_name, sheets, original) values (${userId}, ${meta.name.slice(0, 120)}, ${sql.json(sheets as never)}, null)
      on conflict (user_id) do update set file_name = excluded.file_name, sheets = excluded.sheets, original = null, updated_at = now()`;
    const [t] = await sql<{ checked_at: Date }[]>`
      update onedrive_links set name = ${meta.name.slice(0, 200)}, ctag = ${meta.cTag ?? null}, web_url = ${safeWebUrl(meta.webUrl)}, checked_at = now(), error = null
      where user_id = ${userId} returning checked_at`;
    return state({ file: meta.name, webUrl: safeWebUrl(meta.webUrl) ?? undefined, checkedAt: t.checked_at.toISOString(), error: undefined });
  } catch (e) {
    const msg = e instanceof OneDriveError ? e.message : "Could not reach OneDrive.";
    await sql`update onedrive_links set checked_at = now(), error = ${msg} where user_id = ${userId}`;
    return state({ error: msg, checkedAt: new Date().toISOString(), ...(e instanceof OneDriveError && e.code === "file" && /no longer/.test(msg) ? { needsFile: true } : {}) });
  }
}

/** The linked file, if there is one (drive and item ids). */
export async function linkedFile(userId: string) {
  if (!configured()) return null;
  const sql = await db();
  const [l] = await sql<{ drive_id: string | null; item_id: string | null }[]>`select drive_id, item_id from onedrive_links where user_id = ${userId}`;
  return l?.drive_id && l.item_id ? { driveId: l.drive_id, itemId: l.item_id } : null;
}

/**
 * Downloads the linked file, changes it with edit(), and uploads it only if nobody saved it in the
 * meantime (If-Match). Tries twice. Returns the new bytes and file name; also marks the copy as current.
 */
export async function editLinked(userId: string, edit: (buf: Buffer, name: string) => Uint8Array): Promise<{ buf: Buffer; name: string }> {
  const f = await linkedFile(userId);
  if (!f) throw new OneDriveError("file", "No OneDrive file is linked.");
  const base = `/drives/${encodeURIComponent(f.driveId)}/items/${encodeURIComponent(f.itemId)}`;
  for (let attempt = 0; ; attempt++) {
    const meta = (await (await graph(userId, `${base}?$select=id,name,size,eTag,cTag`)).json()) as Item;
    if ((meta.size ?? 0) > MAX_BYTES) throw new OneDriveError("file", "The file is larger than 5 MB.");
    const buf = Buffer.from(await (await graph(userId, `${base}/content`)).arrayBuffer());
    const next = edit(buf, meta.name);
    try {
      const r = await graph(userId, `${base}/content`, {
        method: "PUT",
        body: next,
        headers: { "Content-Type": "application/octet-stream", ...(meta.eTag ? { "If-Match": meta.eTag } : {}) },
      });
      const saved = (await r.json().catch(() => ({}))) as Item;
      const sql = await db();
      await sql`update onedrive_links set ctag = ${saved.cTag ?? null}, checked_at = now(), error = null where user_id = ${userId}`;
      return { buf: Buffer.from(next), name: meta.name };
    } catch (e) {
      if (e instanceof OneDriveError && e.code === "changed" && attempt === 0) continue;
      throw e;
    }
  }
}
