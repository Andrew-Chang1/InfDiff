import { failure, gate } from "@/lib/access";
import { count, isShared } from "@/lib/store";
import { EVENTS } from "@/lib/events";

/** Pilot counters only: no names, no content. */
export async function POST(req: Request) {
  try {
    const stop = gate(req);
    if (stop) return stop;
    const { name } = await req.json();
    if (isShared() && typeof name === "string" && Object.hasOwn(EVENTS, name)) await count(name);
    return new Response(null, { status: 204 });
  } catch (e) {
    return failure(e);
  }
}
