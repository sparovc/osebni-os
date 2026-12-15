import { NextResponse, type NextRequest } from "next/server";

// Only a quick check that a session cookie exists; every API route checks the session in the database.
export function middleware(req: NextRequest) {
  if (req.cookies.get("oos_s")?.value) return NextResponse.next();
  const url = req.nextUrl.clone();
  url.pathname = "/prijava";
  url.search = "";
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/", "/nastavitve"],
};
