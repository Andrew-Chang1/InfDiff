import { expect, it } from "vitest";
import { databaseNames, findDatabase } from "@/lib/database";

const url = "https://x.upstash.io/";
it("finds the database with or without a prefix", () => {
  const want = { url: "https://x.upstash.io", token: "t" };
  expect(findDatabase({ KV_REST_API_URL: url, KV_REST_API_TOKEN: "t" })).toEqual(want);
  expect(findDatabase({ STORAGE_KV_REST_API_URL: url, STORAGE_KV_REST_API_TOKEN: "t", STORAGE_KV_REST_API_READ_ONLY_TOKEN: "r" })).toEqual(want);
  expect(findDatabase({ UPSTASH_REDIS_REST_URL: url, UPSTASH_REDIS_REST_TOKEN: "t" })).toEqual(want);
});
it("never mixes two databases or uses half a pair", () => {
  expect(findDatabase({ A_KV_REST_API_URL: url, B_KV_REST_API_TOKEN: "t" })).toBeNull();
  expect(findDatabase({ KV_REST_API_URL: url, KV_REST_API_TOKEN: "" })).toBeNull();
  expect(findDatabase({ REDIS_URL: "redis://x" })).toBeNull();
});
it("lists database variable names without values or other secrets", () => {
  expect(databaseNames({ REDIS_URL: "redis://secret", SECRET_KEY: "s", MY_KV_URL: "u", KV_REST_API_URL: "" })).toEqual(["MY_KV_URL", "REDIS_URL"]);
});
