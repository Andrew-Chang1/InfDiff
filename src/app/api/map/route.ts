import { failure, gate, mayUseClaude } from "@/lib/access";
import { databaseNames } from "@/lib/database";
import { isShared, load, spaces, stats } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const stop = gate(req);
    if (stop) return stop;
    if (!isShared()) return Response.json({ mode: "demo", claude: mayUseClaude(), found: databaseNames(process.env) });
    const list = await spaces();
    const asked = new URL(req.url).searchParams.get("space");
    // A deleted space falls back to the team map; the reply says which one this is.
    const space = list.find((s) => s.id === asked)?.id ?? list[0].id;
    const [state, counts] = await Promise.all([load(space), stats()]);
    return Response.json({ mode: "shared", claude: mayUseClaude(), space, spaces: list, ...state, stats: counts });
  } catch (e) {
    return failure(e);
  }
}
