import "server-only";
import { isShared } from "./store";
import { OpError } from "./core";
import { COOKIE, validSession, wall } from "./session";

/** Returns a response when the request must stop here, or null to continue. */
export function gate(req: Request): Response | null {
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return Response.json({ error: "Not allowed." }, { status: 403 });
  // The login wall in proxy.ts already checks this; checking again means one mistake there can't expose data.
  const state = wall();
  const token = req.headers.get("cookie")?.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`))?.[1];
  if (state === "open" ? isShared() : state === "unset" || !validSession(token))
    return Response.json({ error: "login" }, { status: 401 });
  return null;
}

/** Claude calls cost money, so they need a passcode in front of them. */
export const mayUseClaude = () => !!process.env.TEAM_PASSCODE && !!process.env.ANTHROPIC_API_KEY;

export function failure(e: unknown): Response {
  if (e instanceof OpError) return Response.json({ error: e.message }, { status: 400 });
  if (e instanceof SyntaxError || e instanceof URIError) return Response.json({ error: "Malformed request." }, { status: 400 });
  console.error(e);
  return Response.json({ error: "Something went wrong on the server. Try again." }, { status: 500 });
}
