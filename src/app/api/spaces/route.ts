import { failure, gate } from "@/lib/access";
import { addSpace, isShared, removeSpace, renameSpace } from "@/lib/store";

/** Adds, renames or deletes a team space. Private spaces never reach the server. */
export async function POST(req: Request) {
  try {
    const stop = gate(req);
    if (stop) return stop;
    if (!isShared()) return Response.json({ error: "No shared map is configured." }, { status: 409 });
    const b = await req.json();
    const id = String(b.id ?? "");
    if (b.type === "add") return Response.json(await addSpace(b.name, typeof b.by === "string" ? b.by.trim().slice(0, 40) : ""));
    if (b.type === "rename") return Response.json(await renameSpace(id, b.name));
    if (b.type === "remove") {
      await removeSpace(id);
      return new Response(null, { status: 204 });
    }
    return Response.json({ error: "Unknown change." }, { status: 400 });
  } catch (e) {
    return failure(e);
  }
}
