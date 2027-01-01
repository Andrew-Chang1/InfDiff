import { expect, it } from "vitest";
import { createSession, isPassword, safeNext, SESSION_SECONDS, validSession, wall } from "@/lib/session";

it("accepts only its own unexpired sessions", () => {
  const t = createSession("right", 1000);
  expect(validSession(t, "right", 2000)).toBe(true);
  expect(validSession(t, "changed", 2000)).toBe(false);
  expect(validSession(t, "right", 1000 + SESSION_SECONDS * 1000)).toBe(false);
  expect(validSession(`9${t}`, "right", 2000)).toBe(false);
  for (const bad of [undefined, "", ".", "9999999999999.", t.slice(0, -1)]) expect(validSession(bad, "right", 2000)).toBe(false);
  expect(validSession(createSession("", 1000), "", 2000)).toBe(false);
});

it("compares passwords exactly and never accepts an unset one", () => {
  expect(isPassword("a^#&+ b", "a^#&+ b")).toBe(true);
  expect(isPassword("A^#&+ b", "a^#&+ b")).toBe(false);
  expect(isPassword("", "")).toBe(false);
});

it("stays locked in production until a password is set", () => {
  expect(wall({ NODE_ENV: "production" })).toBe("unset");
  expect(wall({ NODE_ENV: "development" })).toBe("open");
  expect(wall({ NODE_ENV: "development", TEAM_PASSCODE: "x" })).toBe("on");
});

it("only sends people to pages on this site", () => {
  expect(safeNext("/?clip=https%3A%2F%2Fa.com")).toBe("/?clip=https%3A%2F%2Fa.com");
  for (const bad of ["//evil.com", "/\\evil.com", "https://evil.com", "/..//evil.com", "/\t/evil.com", null]) expect(safeNext(bad)).toBe("/");
});
