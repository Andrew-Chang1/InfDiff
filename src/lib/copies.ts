import { MAX_TODOS } from "./core";
import { canonicalUrl } from "./text";
import { LINK_KINDS, type Link, type MapState, type Piece } from "./types";

/** Finds the same piece on another map, by link or, for pieces without one, by title. */
export function findSame(pieces: Piece[], piece: Piece): Piece | undefined {
  const urls = new Set(piece.sources.flatMap((s) => (s.url ? [canonicalUrl(s.url)] : [])));
  const title = piece.title.trim().toLowerCase();
  return pieces.find((p) =>
    urls.size
      ? p.sources.some((s) => s.url && urls.has(canonicalUrl(s.url)))
      : p.title.trim().toLowerCase() === title,
  );
}

const str = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Date.now());
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : []);

/** Reads a downloaded copy back in. The file could come from anywhere, so every field is rebuilt. */
export function readCopy(text: string): MapState {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("That file isn't an InfDiff map.");
  }
  const o = (raw ?? {}) as Record<string, unknown>;
  if (!Array.isArray(o.pieces) || !Array.isArray(o.links)) throw new Error("That file isn't an InfDiff map.");
  const pieces: Piece[] = list(o.pieces).flatMap((p) => {
    const id = str(p.id, 60);
    const title = str(p.title, 240);
    const sources = list(p.sources).map((s, i) => {
      const url = str(s.url, 2000);
      return {
        id: str(s.id, 60) || `${id}-${i}`,
        url: /^https?:\/\//i.test(url) ? url : null,
        title: str(s.title, 240) || title,
        site: str(s.site, 80),
        sharedBy: str(s.sharedBy, 40) || "You",
        note: str(s.note, 600),
        at: num(s.at),
      };
    });
    if (!id || !title || !sources.length) return [];
    const terms = Object.fromEntries(
      Object.entries((p.terms ?? {}) as object).filter((e): e is [string, number] => Number.isFinite(e[1])).slice(0, 40),
    );
    const todos = list(p.todos).flatMap((t, i) => {
      const text = str(t.text, 200);
      return text ? [{ id: str(t.id, 60) || `${id}-t${i}`, text, to: str(t.to, 40) || "You", done: t.done === true, by: str(t.by, 40) || "You", at: num(t.at) }] : [];
    });
    return [{ id, title, summary: str(p.summary, 600), topic: str(p.topic, 40) || "General", terms, createdAt: num(p.createdAt), sources, useful: [], todos: todos.slice(0, MAX_TODOS) }];
  });
  const ids = new Set(pieces.map((p) => p.id));
  const links: Link[] = list(o.links).flatMap((l) => {
    const [a, b] = [str(l.a, 60), str(l.b, 60)];
    const kind = LINK_KINDS.find((k) => k === l.kind);
    const strength = ([1, 2, 3] as const).find((s) => s === l.strength);
    if (!ids.has(a) || !ids.has(b) || a === b || !kind || !strength) return [];
    return [{ id: a < b ? `${a}~${b}` : `${b}~${a}`, a, b, strength, kind, label: str(l.label, 140) || kind, by: str(l.by, 40) || "auto", at: num(l.at) }];
  });
  return { pieces, links };
}
