import "server-only";
import type { Link, MapState, Op, Patch, Piece, Space } from "./types";
import { computePatch, newId, OpError } from "./core";
import { MAX_SPACES, spaceName, TEAM } from "./spaces";

const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
export const isShared = () => !!(URL_ && TOKEN);

type Cmd = (string | number)[];

async function redis<T = unknown>(cmds: Cmd[], atomic = false): Promise<T[]> {
  const res = await fetch(`${URL_!.replace(/\/$/, "")}/${atomic ? "multi-exec" : "pipeline"}`, {
    method: "POST",
    headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify(cmds),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Redis responded ${res.status}`);
  const out = (await res.json()) as { result?: T; error?: string }[];
  return out.map((r) => {
    if (r.error) throw new Error(r.error);
    return r.result as T;
  });
}

const K = { spaces: "infdiff:spaces", lock: "infdiff:lock", stats: "infdiff:stats" };
/** The first map keeps the keys it had before there were spaces. */
const at = (space: string) =>
  space === TEAM.id
    ? { pieces: "infdiff:pieces", links: "infdiff:links" }
    : { pieces: `infdiff:space:${space}:pieces`, links: `infdiff:space:${space}:links` };

export async function load(space: string): Promise<MapState> {
  const k = at(space);
  const [p, l] = await redis<string[]>([["HVALS", k.pieces], ["HVALS", k.links]]);
  return {
    pieces: p.map((x) => JSON.parse(x) as Piece).sort((a, b) => a.createdAt - b.createdAt),
    links: l.map((x) => JSON.parse(x) as Link),
  };
}

async function write(space: string, patch: Patch) {
  const k = at(space);
  const cmds: Cmd[] = [];
  if (patch.pieces.length) cmds.push(["HSET", k.pieces, ...patch.pieces.flatMap((p) => [p.id, JSON.stringify(p)])]);
  if (patch.links.length) cmds.push(["HSET", k.links, ...patch.links.flatMap((l) => [l.id, JSON.stringify(l)])]);
  if (patch.dropPieces.length) cmds.push(["HDEL", k.pieces, ...patch.dropPieces]);
  if (patch.dropLinks.length) cmds.push(["HDEL", k.links, ...patch.dropLinks]);
  if (cmds.length) await redis(cmds, true);
}

/** One change at a time across all servers, so simultaneous votes and merges aren't lost. */
async function locked<T>(work: () => Promise<T>): Promise<T> {
  const token = crypto.randomUUID();
  let held = false;
  for (let i = 0; i < 40 && !held; i++) {
    const [r] = await redis<string | null>([["SET", K.lock, token, "NX", "PX", 8000]]);
    held = r === "OK";
    if (!held) await new Promise((f) => setTimeout(f, 60 + Math.random() * 90));
  }
  if (!held) throw new Error("The map is busy. Try again in a moment.");
  try {
    return await work();
  } finally {
    await redis([
      ["EVAL", "if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('del',KEYS[1]) end return 0", 1, K.lock, token],
    ]).catch(() => {});
  }
}

export const mutate = (space: string, op: Op) =>
  locked(async () => {
    if (!(await spaces()).some((s) => s.id === space)) throw new OpError("That space has been deleted.");
    const patch = computePatch(await load(space), op);
    await write(space, patch);
    return patch;
  });

/** Every team space, the first map included. */
export async function spaces(): Promise<Space[]> {
  const [list] = await redis<string[]>([["HVALS", K.spaces]]);
  return [TEAM, ...list.map((x) => JSON.parse(x) as Space).sort((a, b) => a.at - b.at)];
}

export const addSpace = (name: unknown, by: string) =>
  locked(async () => {
    const have = await spaces();
    if (have.length >= MAX_SPACES) throw new OpError(`A team can have up to ${MAX_SPACES} spaces. Delete one to make room.`);
    const space: Space = { id: newId(), name: spaceName(name, have), kind: "team", at: Date.now(), ...(by ? { by } : {}) };
    await redis([["HSET", K.spaces, space.id, JSON.stringify(space)]]);
    return space;
  });

const own = async (id: string) => {
  const have = await spaces();
  const space = have.find((s) => s.id === id);
  if (id === TEAM.id) throw new OpError("The team map can't be renamed or deleted.");
  if (!space) throw new OpError("That space has been deleted.");
  return { space, others: have.filter((s) => s.id !== id) };
};
export const renameSpace = (id: string, name: unknown) =>
  locked(async () => {
    const { space, others } = await own(id);
    const next = { ...space, name: spaceName(name, others) };
    await redis([["HSET", K.spaces, id, JSON.stringify(next)]]);
    return next;
  });
export const removeSpace = (id: string) =>
  locked(async () => {
    await own(id);
    await redis([["HDEL", K.spaces, id], ["DEL", at(id).pieces, at(id).links]], true);
  });

export const count = (field: string) => redis([["HINCRBY", K.stats, field, 1]]);

export async function stats(): Promise<Record<string, number>> {
  const [flat] = await redis<string[]>([["HGETALL", K.stats]]);
  const out: Record<string, number> = {};
  for (let i = 0; i < flat.length; i += 2) out[flat[i]] = Number(flat[i + 1]);
  return out;
}
