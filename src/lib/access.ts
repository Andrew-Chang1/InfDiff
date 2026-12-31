import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { isShared } from "./store";
import { OpError } from "./core";

const hash = (s: string) => createHash("sha256").update(s).digest();

/** Returns a response when the request must stop here, or null to continue. */
export function gate(req: Request): Response | null {
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return Response.json({ error: "Not allowed." }, { status: 403 });
  const code = process.env.TEAM_PASSCODE;
  if (!code) {
    // A shared map on a public URL must never be open to everyone by accident.
    return isShared()
      ? Response.json({ error: "Set TEAM_PASSCODE in the project's settings to open the shared map." }, { status: 503 })
      : null;
  }
  const given = decodeURIComponent(req.headers.get("x-passcode") ?? "");
  return timingSafeEqual(hash(given), hash(code)) ? null : Response.json({ error: "passcode" }, { status: 401 });
}

/** Claude calls cost money, so they need a passcode in front of them. */
export const mayUseClaude = () => !!process.env.TEAM_PASSCODE && !!process.env.ANTHROPIC_API_KEY;

export function failure(e: unknown): Response {
  if (e instanceof OpError) return Response.json({ error: e.message }, { status: 400 });
  if (e instanceof SyntaxError || e instanceof URIError) return Response.json({ error: "Malformed request." }, { status: 400 });
  console.error(e);
  return Response.json({ error: "Something went wrong on the server. Try again." }, { status: 500 });
}
