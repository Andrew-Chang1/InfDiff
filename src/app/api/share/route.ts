import { failure, gate, mayUseClaude } from "@/lib/access";
import { analyze } from "@/lib/analyze";
import { isShared, load, mutate } from "@/lib/store";
import type { Draft } from "@/lib/types";

export const maxDuration = 60;

/** Places a piece on the shared map. Claude runs before the lock is taken, so nobody waits on it. */
export async function POST(req: Request) {
  try {
    const stop = gate(req);
    if (stop) return stop;
    if (!isShared()) return Response.json({ error: "No shared map is configured." }, { status: 409 });
    const space = new URL(req.url).searchParams.get("space") || "team";
    const b = await req.json();
    const s = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");
    const draft: Draft = {
      url: s(b.url, 2000) || null,
      title: s(b.title, 240),
      site: s(b.site, 80),
      text: s(b.text, 8000),
      note: s(b.note, 600),
      by: s(b.by, 40),
    };
    const analysis = mayUseClaude() && draft.title ? await analyze(await load(space), draft) : null;
    return Response.json(await mutate(space, { type: "add", draft, analysis }));
  } catch (e) {
    return failure(e);
  }
}
