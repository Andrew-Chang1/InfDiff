import { NextResponse } from "next/server";
import { COOKIE, createSession, isPassword, safeNext, SESSION_SECONDS, wall } from "@/lib/session";

const go = (to: string) => new NextResponse(null, { status: 303, headers: { location: to } });

export async function POST(req: Request) {
  if (wall() !== "on") return go("/");
  const form = await req.formData().catch(() => null);
  const next = safeNext(form?.get("next"));
  const given = form?.get("password");
  if (typeof given !== "string" || !isPassword(given)) {
    await new Promise((f) => setTimeout(f, 700)); // slows guessing
    return go(`/login?wrong=1${next === "/" ? "" : `&next=${encodeURIComponent(next)}`}`);
  }
  const res = go(next);
  res.cookies.set(COOKIE, createSession(), {
    httpOnly: true,
    secure: !!process.env.VERCEL,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_SECONDS,
  });
  return res;
}
