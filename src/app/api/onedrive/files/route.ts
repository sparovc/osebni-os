import { requireUser } from "@/lib/auth";
import { bad, body, str } from "@/lib/http";
import { chooseFile, OneDriveError, searchFiles } from "@/lib/onedrive";

/** ?q= : spreadsheets in the user's OneDrive to choose from. */
export async function GET(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  try {
    return Response.json(await searchFiles(u.id, new URL(req.url).searchParams.get("q") ?? ""));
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
