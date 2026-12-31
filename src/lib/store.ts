import "server-only";
import type { Link, MapState, Op, Patch, Piece } from "./types";
import { computePatch } from "./core";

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

const K = { pieces: "infdiff:pieces", links: "infdiff:links", lock: "infdiff:lock", stats: "infdiff:stats" };

export async function load(): Promise<MapState> {
  const [p, l] = await redis<string[]>([["HVALS", K.pieces], ["HVALS", K.links]]);
  return {
    pieces: p.map((x) => JSON.parse(x) as Piece).sort((a, b) => a.createdAt - b.createdAt),
    links: l.map((x) => JSON.parse(x) as Link),
  };
}

async function write(patch: Patch) {
  const cmds: Cmd[] = [];
  if (patch.pieces.length) cmds.push(["HSET", K.pieces, ...patch.pieces.flatMap((p) => [p.id, JSON.stringify(p)])]);
  if (patch.links.length) cmds.push(["HSET", K.links, ...patch.links.flatMap((l) => [l.id, JSON.stringify(l)])]);
  if (patch.dropPieces.length) cmds.push(["HDEL", K.pieces, ...patch.dropPieces]);
  if (patch.dropLinks.length) cmds.push(["HDEL", K.links, ...patch.dropLinks]);
  if (cmds.length) await redis(cmds, true);
}

/** Applies one change at a time across all servers, so simultaneous votes and merges aren't lost. */
export async function mutate(op: Op): Promise<Patch> {
  const token = crypto.randomUUID();
  let held = false;
  for (let i = 0; i < 40 && !held; i++) {
    const [r] = await redis<string | null>([["SET", K.lock, token, "NX", "PX", 8000]]);
    held = r === "OK";
    if (!held) await new Promise((f) => setTimeout(f, 60 + Math.random() * 90));
  }
  if (!held) throw new Error("The map is busy. Try again in a moment.");
  try {
    const patch = computePatch(await load(), op);
    await write(patch);
    return patch;
  } finally {
    await redis([
      ["EVAL", "if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('del',KEYS[1]) end return 0", 1, K.lock, token],
    ]).catch(() => {});
  }
}

export const count = (field: string) => redis([["HINCRBY", K.stats, field, 1]]);

export async function stats(): Promise<Record<string, number>> {
  const [flat] = await redis<string[]>([["HGETALL", K.stats]]);
  const out: Record<string, number> = {};
  for (let i = 0; i < flat.length; i += 2) out[flat[i]] = Number(flat[i + 1]);
  return out;
}
