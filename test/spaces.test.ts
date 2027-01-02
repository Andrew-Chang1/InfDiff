import { expect, it } from "vitest";
import { sampleMap } from "@/lib/seed";
import { members, spaceName } from "@/lib/spaces";

it("lists everyone who shared or voted, latest first", () => {
  const list = members(sampleMap(), ["Newcomer", undefined, "Maya"]);
  expect(list.map((m) => m.name).sort()).toEqual(["Jun", "Leah", "Maya", "Newcomer", "Priya", "Tomas"]);
  const lasts = list.map((m) => m.last);
  expect(lasts).toEqual([...lasts].sort((a, b) => b - a));
  expect(list.at(-1)).toMatchObject({ name: "Newcomer", last: 0 });
  // Jun shared four pieces and added a source to another.
  expect(list.find((m) => m.name === "Jun")!.pieces.size).toBe(5);
});

it("cleans space names and refuses blanks and repeats", () => {
  const have = [{ id: "x", name: "Research", kind: "team" as const, at: 1 }];
  expect(spaceName("  Q3   plans ", have)).toBe("Q3 plans");
  expect(() => spaceName("  ", have)).toThrow(/name/);
  expect(() => spaceName("research", have)).toThrow(/already/);
  expect(() => spaceName("my space", have)).toThrow(/already/);
});
