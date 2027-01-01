import { expect, it } from "vitest";
import { applyPatch, computePatch } from "@/lib/core";
import { findSame, readCopy } from "@/lib/personal";
import { sampleMap } from "@/lib/seed";

it("round-trips a downloaded copy", () => {
  const m = sampleMap();
  const back = readCopy(JSON.stringify(m));
  expect(back.pieces.map((p) => [p.id, p.title, p.terms])).toEqual(m.pieces.map((p) => [p.id, p.title, p.terms]));
  expect(back.links).toHaveLength(m.links.length);
});

it("drops unsafe links and broken records from a copy", () => {
  const src = (url: string) => [{ id: "s", url, title: "t" }];
  const got = readCopy(JSON.stringify({
    pieces: [{ id: "a", title: "A", sources: src("javascript:alert(1)") }, { id: "b", title: "B", sources: [] }, null, 7],
    links: [{ a: "a", b: "gone", strength: 3, kind: "Supports" }],
  }));
  expect(got.pieces).toHaveLength(1);
  expect(got.pieces[0].sources[0].url).toBeNull();
  expect(got.links).toHaveLength(0);
  for (const bad of ["", "null", "[]", '{"pieces":1}']) expect(() => readCopy(bad)).toThrow(/isn't an InfDiff map/);
});

it("keeps a saved piece's topic and recognises it on the other map", () => {
  const team = sampleMap();
  const piece = team.pieces.find((p) => p.id === "sample-o2")!;
  const none = { pieces: [], links: [] };
  const mine = applyPatch(none, computePatch(none, { type: "add", draft: { url: null, title: piece.title, site: "", text: piece.summary, note: "", by: "You", topic: piece.topic } }));
  expect(mine.pieces[0].topic).toBe("Onboarding");
  expect(findSame(mine.pieces, piece)?.id).toBe(mine.pieces[0].id);
  expect(findSame(mine.pieces, team.pieces[0])).toBeUndefined();
});
