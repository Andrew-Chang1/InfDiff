import { OpError } from "./core";
import type { MapState, Space } from "./types";

/** These two always exist and can't be renamed or deleted. */
export const TEAM: Space = { id: "team", name: "Team space", kind: "team", at: 0 };
export const MINE: Space = { id: "mine", name: "My space", kind: "private", at: 0 };
export const isBuiltIn = (id: string) => id === TEAM.id || id === MINE.id;
export const MAX_SPACES = 20;
export const MAX_NAME = 32;

/** Cleans a new space name, or says why it can't be used. */
export function spaceName(raw: unknown, others: Space[]): string {
  const name = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim().slice(0, MAX_NAME).trim() : "";
  if (!name) throw new OpError("Give the space a name.");
  if ([TEAM, MINE, ...others].some((s) => s.name.toLowerCase() === name.toLowerCase()))
    throw new OpError(`There's already a space called ${name}.`);
  return name;
}

export interface Member {
  name: string;
  /** Pieces they shared, including as an extra source. */
  pieces: Set<string>;
  /** Pieces where they have something left to do. */
  todo: Set<string>;
  /** Their latest share or vote; 0 when they haven't done either. */
  last: number;
}

/** There are no accounts, so a space's members are the people who have shared, voted or been given a to-do in it. */
export function members({ pieces }: MapState, also: (string | undefined)[] = []): Member[] {
  const all = new Map<string, Member>();
  const get = (name: string) => {
    let m = all.get(name);
    if (!m) all.set(name, (m = { name, pieces: new Set(), todo: new Set(), last: 0 }));
    return m;
  };
  for (const n of also) if (n) get(n);
  for (const p of pieces) {
    for (const s of p.sources) get(s.sharedBy).pieces.add(p.id);
    for (const t of p.todos ?? []) {
      const m = get(t.to);
      if (!t.done) m.todo.add(p.id);
    }
    for (const { by, at } of [...p.sources.map((s) => ({ by: s.sharedBy, at: s.at })), ...p.useful]) get(by).last = Math.max(get(by).last, at);
  }
  return [...all.values()].sort((a, b) => b.last - a.last || a.name.localeCompare(b.name));
}
