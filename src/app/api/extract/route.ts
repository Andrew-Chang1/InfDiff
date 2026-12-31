import { failure, gate } from "@/lib/access";
import { extract, ExtractError } from "@/lib/extract";

export const maxDuration = 15;

/** Reads a page's title and opening text. */
export async function POST(req: Request) {
  try {
    const stop = gate(req);
    if (stop) return stop;
    const { url } = await req.json();
    try {
      return Response.json(await extract(String(url).slice(0, 2000)));
    } catch (e) {
      const why = e instanceof ExtractError ? e.message : "That page couldn't be read.";
      return Response.json({ error: why, unreadable: true }, { status: 422 });
    }
  } catch (e) {
    return failure(e);
  }
}
