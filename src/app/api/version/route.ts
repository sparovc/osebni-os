// The build the server runs now. An open page that runs an older build offers a reload (UpdateNotice).
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json({ build: process.env.BUILD_ID ?? "" }, { headers: { "Cache-Control": "no-store" } });
}
