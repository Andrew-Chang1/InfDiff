import { expect, it } from "vitest";
import { applyPatch, computePatch } from "@/lib/core";
import { readCopy } from "@/lib/copies";
import { sampleMap } from "@/lib/seed";
import { members } from "@/lib/spaces";
import type { MapState, Op } from "@/lib/types";

const pieceId = "sample-w1"; // starts with no to-dos
const run = (s: MapState, op: Op) => applyPatch(s, computePatch(s, op));
const todos = (s: MapState) => s.pieces.find((p) => p.id === pieceId)!.todos ?? [];

it("adds, ticks off, reassigns and removes a to-do", () => {
  let s = run(sampleMap(), { type: "addTodo", pieceId, by: "Ann", text: " Try it ", to: "Zed" });
  const [{ id: todoId }] = todos(s);
  expect(todos(s)[0]).toMatchObject({ text: "Try it", to: "Zed", done: false, by: "Ann" });
  expect(members(s).map((m) => m.name)).toContain("Zed");
  s = run(s, { type: "setTodo", pieceId, todoId, by: "Ann", done: true });
  expect(todos(s)[0]).toMatchObject({ to: "Zed", done: true });
  s = run(s, { type: "setTodo", pieceId, todoId, by: "Ann", to: "Jun" });
  expect(todos(s)[0]).toMatchObject({ to: "Jun", done: true });
  expect(readCopy(JSON.stringify(s)).pieces.find((p) => p.id === pieceId)!.todos).toEqual(todos(s));
  s = run(s, { type: "removeTodo", pieceId, todoId, by: "Ann" });
  expect(todos(s)).toEqual([]);
  expect(() => run(s, { type: "setTodo", pieceId, todoId, by: "Ann", done: true })).toThrow(/removed/);
});

it("needs something to do and someone to do it", () => {
  const s = sampleMap();
  expect(() => run(s, { type: "addTodo", pieceId, by: "Ann", text: " ", to: "Jun" })).toThrow(/needs doing/);
  expect(() => run(s, { type: "addTodo", pieceId, by: "Ann", text: "x", to: "" })).toThrow(/who/);
});
