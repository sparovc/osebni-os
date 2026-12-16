import { requireUser } from "@/lib/auth";
import { bad, body, str } from "@/lib/http";
import { browseFolder, chooseFile, OneDriveError, searchFiles } from "@/lib/onedrive";

/**
 * ?q= : spreadsheets anywhere in the user's OneDrive whose name matches.
 * Otherwise one folder (?drive=&id=, root when left out): { folders, files }.
 */
export async function GET(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const p = new URL(req.url).searchParams;
  try {
    const q = p.get("q")?.trim();
    if (q) return Response.json({ folders: [], files: await searchFiles(u.id, q) });
    return Response.json(await browseFolder(u.id, p.get("drive") || undefined, p.get("id") || undefined));
  } catch (e) {
    return bad(e instanceof OneDriveError ? e.message : "Could not reach OneDrive.", 502);
  }
}

/** { driveId, id }: link this file and read it now. */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  const driveId = str(b.driveId, 200);
  const id = str(b.id, 200);
  if (!/^[\w!.-]+$/.test(driveId) || !/^[\w!.-]+$/.test(id)) return bad("Choose a file.");
  return Response.json(await chooseFile(u.id, driveId, id));
}
