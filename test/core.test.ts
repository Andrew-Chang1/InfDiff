import { describe, expect, it } from "vitest";
import { applyPatch, computePatch, linkId, OpError } from "@/lib/core";
import { leaderboard, POINTS } from "@/lib/leaderboard";
import { sampleMap } from "@/lib/seed";
import { canonicalUrl, stem } from "@/lib/text";
import type { Draft, MapState, Op } from "@/lib/types";

const draft = (d: Partial<Draft>): Draft => ({ url: null, title: "", site: "", text: "", note: "", by: "Ana", ...d });
const doOp = (s: MapState, op: Op) => {
  const patch = computePatch(s, op);
  return { patch, state: applyPatch(s, patch) };
};
const none: MapState = { pieces: [], links: [] };

const seat = draft({ url: "https://a.com/seat", title: "Why seat pricing slows software rollout", text: "Per-seat pricing makes customers limit licences. Pricing by seat slows rollout across software teams." });
const usage = draft({ url: "https://b.com/usage", title: "Usage pricing for software teams", text: "Usage pricing charges customers for what they use rather than per seat. Pricing software this way helps rollout.", by: "Ben" });
const bread = draft({ url: "https://c.com/bread", title: "Sourdough hydration explained", text: "Wetter dough gives an open crumb. Flour absorbs water slowly." });

describe("adding pieces", () => {
  it("links related pieces with a reason and leaves unrelated ones alone", () => {
    const one = doOp(none, { type: "add", draft: seat }).state;
    const two = doOp(one, { type: "add", draft: usage });
    expect(two.patch.links).toHaveLength(1);
    expect(two.patch.links[0].strength).toBeGreaterThanOrEqual(2);
    expect(two.patch.links[0].label).toMatch(/pricing/);
    expect(two.patch.pieces[0].topic).toBe(one.pieces[0].topic);
    expect(doOp(two.state, { type: "add", draft: bread }).patch.links).toHaveLength(0);
  });

  it("nests the same page under one piece whatever tracking the link carries", () => {
    const one = doOp(none, { type: "add", draft: seat }).state;
    const again = doOp(one, { type: "add", draft: { ...seat, url: "http://www.a.com/seat/?utm_source=x#top", by: "Ben" } });
    expect(again.patch.outcome).toBe("merged");
    expect(again.state.pieces).toHaveLength(1);
    expect(again.state.pieces[0].sources).toHaveLength(2);
  });

  it("nests other coverage of the same event, and can separate it again", () => {
    const one = doOp(none, { type: "add", draft: draft({ url: "https://x.com/1", title: "Acme acquires Globex for $2 billion", text: "Acme will buy Globex." }) }).state;
    const two = doOp(one, { type: "add", draft: draft({ url: "https://y.com/2", title: "Acme acquires rival Globex for 2 billion", text: "The Globex deal closes in spring.", by: "Ben" }) });
    expect(two.patch.outcome).toBe("merged");
    const split = doOp(two.state, { type: "splitSource", pieceId: one.pieces[0].id, sourceId: two.state.pieces[0].sources[1].id, by: "Ana" });
    expect(split.state.pieces).toHaveLength(2);
    expect(split.state.links).toHaveLength(1);
  });

  it("follows Claude's analysis but ignores ids that don't exist", () => {
    const one = doOp(none, { type: "add", draft: seat }).state;
    const id = one.pieces[0].id;
    const { patch } = doOp(one, {
      type: "add", draft: bread,
      analysis: { title: "Dough", summary: "s", topic: "Baking", duplicateOf: "made-up", links: [
        { to: id, strength: 1, kind: "Opposing view", label: "why" },
        { to: id, strength: 3, kind: "Supports", label: "twice" },
        { to: "made-up", strength: 3, kind: "Supports", label: "x" },
      ] },
    });
    expect(patch.outcome).toBe("added");
    expect(patch.links.map((l) => l.label)).toEqual(["why"]);
  });

  it("rejects script links and missing names", () => {
    expect(() => computePatch(none, { type: "add", draft: { ...seat, url: "javascript:alert(1)" } })).toThrow(OpError);
    expect(() => computePatch(none, { type: "add", draft: { ...seat, by: " " } })).toThrow(OpError);
  });
});

describe("editing", () => {
  const map = sampleMap();
  it("toggles a useful vote", () => {
    const op: Op = { type: "useful", pieceId: "sample-s5", by: "Ana" };
    const on = doOp(map, op).state;
    const votes = (s: MapState) => s.pieces.find((p) => p.id === "sample-s5")!.useful.length;
    expect(votes(on)).toBe(1);
    expect(votes(doOp(on, op).state)).toBe(0);
  });
  it("adjusts a link in place and removes links with their piece", () => {
    const { state } = doOp(map, { type: "setLink", a: "sample-s2", b: "sample-s1", by: "Ana", strength: 1, kind: "Opposing view", label: "Changed" });
    expect(state.links).toHaveLength(map.links.length);
    expect(state.links.find((l) => l.id === linkId("sample-s1", "sample-s2"))).toMatchObject({ strength: 1, by: "auto", editedBy: "Ana" });
    const gone = doOp(map, { type: "removePiece", pieceId: "sample-s1", by: "Ana" }).state;
    expect(gone.links.some((l) => l.a === "sample-s1" || l.b === "sample-s1")).toBe(false);
  });
});

describe("sample map", () => {
  it("has links that all point at real pieces", () => {
    const m = sampleMap();
    const ids = new Set(m.pieces.map((p) => p.id));
    expect(m.links.every((l) => ids.has(l.a) && ids.has(l.b))).toBe(true);
    expect(new Set(m.links.map((l) => l.id)).size).toBe(m.links.length);
  });
});

describe("leaderboard", () => {
  it("ranks one useful piece above a pile of ignored ones", () => {
    let s = none;
    for (let i = 0; i < 12; i++) s = doOp(s, { type: "add", draft: draft({ url: `https://spam.com/${i}`, title: `Zeta${i} qux${i} blort${i}`, by: "Spammer" }) }).state;
    const good = doOp(s, { type: "add", draft: { ...bread, by: "Cook" } });
    s = doOp(good.state, { type: "useful", pieceId: good.patch.focus!, by: "Ana" }).state;
    expect(leaderboard(s)[0].name).toBe("Cook");
  });
  it("ignores votes for your own piece", () => {
    const a = doOp(none, { type: "add", draft: seat });
    const s = doOp(a.state, { type: "useful", pieceId: a.patch.focus!, by: "Ana" }).state;
    expect(leaderboard(s)[0].score).toBe(POINTS.share);
  });
  it("counts only the chosen period", () => {
    expect(leaderboard(sampleMap(), Date.now() - 7 * 86_400_000).reduce((n, r) => n + r.shared, 0)).toBe(4);
  });
});

it("normalises text", () => {
  expect(new Set(["price", "prices", "pricing", "priced"].map(stem)).size).toBe(1);
  expect(canonicalUrl("https://m.site.com/a/?b=2&a=1&fbclid=9")).toBe("site.com/a?a=1&b=2");
});
