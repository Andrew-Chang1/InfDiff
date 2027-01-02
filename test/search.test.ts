import { expect, it } from "vitest";
import { search } from "@/lib/search";
import { sampleMap } from "@/lib/seed";

const { pieces } = sampleMap();
const ids = (q: string, k: "all" | "some" = "all") => search(pieces, q)[k].map((f) => f.piece.id.replace("sample-", ""));

it("finds words whatever their ending", () => {
  for (const q of ["price", "prices", "pricing", "how do we price this"]) expect(ids(q)).toEqual(expect.arrayContaining(["p1", "p2", "p3", "p4"]));
  expect(ids("meetings")).toEqual(expect.arrayContaining(["w1", "w3", "w4"]));
  expect(ids("decisions")).toContain("w1");
});
it("finds people and half-typed words", () => {
  expect(ids("onb")).toContain("o3");
  expect(ids("Jun")).toEqual(expect.arrayContaining(["s2", "s5", "o4", "w4"]));
});
it("finds to-dos and says so", () => {
  const [first] = search(pieces, "ranking time afterwards").all;
  expect(first).toMatchObject({ todo: true, why: "To-do for Priya: Measure ranking time again afterwards" });
});
it("keeps partial matches apart, and finds nothing when there is nothing", () => {
  expect(ids("free trial")).toEqual([]);
  expect(ids("free trial", "some")).toContain("p4");
  expect(search(pieces, "parental leave")).toEqual({ all: [], some: [] });
  expect(search(pieces, " ")).toEqual({ all: [], some: [] });
});
