import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const COOKIE = "infdiff_session";
export const SESSION_SECONDS = 30 * 24 * 60 * 60;

const digest = (s: string) => createHash("sha256").update(s).digest();
const same = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));

/** "open" exists for local development only: a deployed site without a password stays shut. */
export function wall(env: Record<string, string | undefined> = process.env): "on" | "open" | "unset" {
  if (env.TEAM_PASSCODE) return "on";
  return env.NODE_ENV === "production" ? "unset" : "open";
}

export const isPassword = (given: string, real = process.env.TEAM_PASSCODE) => !!real && same(given, real);

// Signed with the password itself, so changing the password signs everyone out.
const sign = (expires: string, secret: string) =>
  createHmac("sha256", digest(`infdiff session ${secret}`)).update(expires).digest("base64url");

export function createSession(secret = process.env.TEAM_PASSCODE!, now = Date.now()) {
  const expires = String(now + SESSION_SECONDS * 1000);
  return `${expires}.${sign(expires, secret)}`;
}

export function validSession(token: string | undefined, secret = process.env.TEAM_PASSCODE, now = Date.now()) {
  const m = /^(\d{1,15})\.([\w-]{43})$/.exec(token ?? "");
  return !!secret && !!m && Number(m[1]) > now && same(m[2], sign(m[1], secret));
}

/** Only ever return people to a page on this site. */
export function safeNext(next: unknown): string {
  if (typeof next !== "string" || !next.startsWith("/")) return "/";
  try {
    const u = new URL(next, "http://self.invalid");
    return u.origin === "http://self.invalid" && !u.pathname.startsWith("//") ? u.pathname + u.search : "/";
  } catch {
    return "/";
  }
}
