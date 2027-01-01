import { NextResponse } from "next/server";
import { gate } from "@/lib/access";
import { COOKIE } from "@/lib/session";

export async function POST(req: Request) {
  const stop = gate(req);
  if (stop) return stop;
  const res = new NextResponse(null, { status: 303, headers: { location: "/login" } });
  res.cookies.delete(COOKIE);
  return res;
}
