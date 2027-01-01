import { NextResponse, type NextRequest } from "next/server";
import { COOKIE, validSession, wall } from "@/lib/session";

/** The login wall. Everything needs a session except the login page and the files it uses. */
export function proxy(req: NextRequest) {
  const state = wall();
  if (state === "open" || (state === "on" && validSession(req.cookies.get(COOKIE)?.value))) return NextResponse.next();
  const { pathname, search } = req.nextUrl;
  if (pathname.startsWith("/api/")) return NextResponse.json({ error: "login" }, { status: 401 });
  const to = req.nextUrl.clone();
  to.pathname = "/login";
  to.search = "";
  if (pathname + search !== "/") to.searchParams.set("next", pathname + search);
  return NextResponse.redirect(to);
}

export const config = { matcher: ["/((?!login$|api/login$|_next/static/|icon\\.svg$).*)"] };
