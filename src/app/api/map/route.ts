import { failure, gate, mayUseClaude } from "@/lib/access";
import { isShared, load, stats } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const stop = gate(req);
    if (stop) return stop;
    if (!isShared()) return Response.json({ mode: "demo", claude: mayUseClaude() });
    const [state, counts] = await Promise.all([load(), stats()]);
    return Response.json({ mode: "shared", claude: mayUseClaude(), ...state, stats: counts });
  } catch (e) {
    return failure(e);
  }
}
