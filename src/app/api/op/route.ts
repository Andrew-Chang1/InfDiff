import { failure, gate } from "@/lib/access";
import { isShared, mutate } from "@/lib/store";
import type { Op } from "@/lib/types";

export async function POST(req: Request) {
  try {
    const stop = gate(req);
    if (stop) return stop;
    if (!isShared()) return Response.json({ error: "No shared map is configured." }, { status: 409 });
    const op = (await req.json()) as Op;
    if (op?.type === "add") return Response.json({ error: "Use /api/share to add pieces." }, { status: 400 });
    return Response.json(await mutate(new URL(req.url).searchParams.get("space") || "team", op));
  } catch (e) {
    return failure(e);
  }
}
