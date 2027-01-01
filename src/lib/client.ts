"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { applyPatch, computePatch } from "./core";
import type { EventName } from "./events";
import type { Extracted } from "./extract";
import { sampleMap } from "./seed";
import type { Draft, MapState, Op, Patch } from "./types";

const KEY = { demo: "infdiff.demo", mine: "infdiff.mine" };
const EMPTY: MapState = { pieces: [], links: [] };

export function readLocal<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}
export function writeLocal(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false; // storage is full or blocked; the session still works
  }
}

export class ApiError extends Error {
  constructor(message: string, public status: number, public unreadable = false) {
    super(message);
  }
}

async function api<T>(path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: body ? "POST" : "GET",
      headers: body ? { "content-type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
    });
  } catch {
    throw new ApiError("Can't reach the server. Check your connection and try again.", 0);
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    // The session ended or the password changed: back to the login page.
    location.assign(`/login?next=${encodeURIComponent(location.pathname + location.search)}`);
    throw new ApiError("Log in again to continue.", 401);
  }
  if (!res.ok) throw new ApiError(data.error ?? "Something went wrong. Try again.", res.status, data.unreadable);
  return data as T;
}

export const readPage = (url: string) => api<Extracted>("/api/extract", { url });
export const track = (name: EventName) => void api("/api/event", { name }).catch(() => {});

type Status = "loading" | "ready" | "error";

/** The map, wherever it lives: this browser in demo mode, or the team's database. */
export function useMap() {
  const [state, setState] = useState<MapState>({ pieces: [], links: [] });
  const [status, setStatus] = useState<Status>("loading");
  const [mode, setMode] = useState<"demo" | "shared">("demo");
  const [claude, setClaude] = useState(false);
  const [stats, setStats] = useState<Record<string, number>>({});
  const [problem, setProblem] = useState("");
  const ref = useRef(state);
  const modeRef = useRef(mode);
  const writes = useRef(0);

  const set = useCallback((next: MapState) => {
    ref.current = next;
    setState(next);
  }, []);

  const refresh = useCallback(async () => {
    const before = writes.current;
    try {
      const r = await api<{ mode: "demo" | "shared"; claude: boolean; stats?: Record<string, number> } & MapState>("/api/map");
      modeRef.current = r.mode;
      setMode(r.mode);
      setClaude(r.claude);
      if (r.mode === "shared") {
        setStats(r.stats ?? {});
        // Skip a reading that started before our own change landed.
        if (before === writes.current) {
          const next = { pieces: r.pieces, links: r.links };
          if (JSON.stringify(next) !== JSON.stringify(ref.current)) set(next);
        }
      } else if (!ref.current.pieces.length) {
        set(readLocal<MapState | null>(KEY.demo, null) ?? sampleMap());
      }
      setProblem("");
      setStatus("ready");
    } catch (e) {
      const err = e as ApiError;
      if (err.status === 401) return;
      setProblem(err.message);
      setStatus((s) => (s === "ready" ? s : "error"));
    }
  }, [set]);

  useEffect(() => {
    void refresh();
    const poll = setInterval(() => {
      if (modeRef.current === "shared" && document.visibilityState === "visible") void refresh();
    }, 6000);
    const wake = () => document.visibilityState === "visible" && modeRef.current === "shared" && void refresh();
    // Demo mode: keep two tabs (or the clipper window) in step.
    const sync = (e: StorageEvent) => {
      if (e.key === KEY.demo && e.newValue && modeRef.current === "demo") set(JSON.parse(e.newValue));
    };
    document.addEventListener("visibilitychange", wake);
    addEventListener("storage", sync);
    return () => {
      clearInterval(poll);
      document.removeEventListener("visibilitychange", wake);
      removeEventListener("storage", sync);
    };
  }, [refresh, set]);

  const commit = useCallback(
    (patch: Patch) => {
      writes.current++;
      const next = applyPatch(ref.current, patch);
      set(next);
      if (modeRef.current === "demo") writeLocal(KEY.demo, next);
      return patch;
    },
    [set],
  );

  const run = useCallback(
    async (op: Exclude<Op, { type: "add" }>) =>
      commit(modeRef.current === "demo" ? computePatch(ref.current, op) : await api<Patch>("/api/op", op)),
    [commit],
  );
  const share = useCallback(
    async (draft: Draft) =>
      commit(
        modeRef.current === "demo" ? computePatch(ref.current, { type: "add", draft }) : await api<Patch>("/api/share", draft),
      ),
    [commit],
  );
  const replaceDemo = useCallback(
    (kind: "sample" | "empty") => {
      const next = kind === "sample" ? sampleMap() : { pieces: [], links: [] };
      set(next);
      writeLocal(KEY.demo, next);
    },
    [set],
  );

  return { state, status, mode, claude, stats, problem, run, share, refresh, replaceDemo };
}

/** A person's own map. It is stored only in this browser; the server just reads the pages it links to. */
export function usePersonal() {
  const [state, setState] = useState<MapState>(EMPTY);
  const load = useCallback(() => setState(readLocal(KEY.mine, EMPTY)), []);
  useEffect(() => {
    load();
    const sync = (e: StorageEvent) => e.key === KEY.mine && load();
    addEventListener("storage", sync);
    return () => removeEventListener("storage", sync);
  }, [load]);

  const replace = useCallback((next: MapState) => {
    // There is no other copy, so a failed save must be said out loud.
    if (!writeLocal(KEY.mine, next)) throw new Error("This browser won't save any more. Free up its storage, then try again.");
    setState(next);
  }, []);
  // Reads storage each time so two open tabs don't overwrite each other.
  const apply = useCallback(
    async (op: Op) => {
      const now = readLocal(KEY.mine, EMPTY);
      const patch = computePatch(now, op);
      replace(applyPatch(now, patch));
      return patch;
    },
    [replace],
  );
  const share = useCallback((draft: Draft) => apply({ type: "add", draft }), [apply]);
  return { state, run: apply, share, replace };
}

const VISIT_GAP = 30 * 60_000;

/** Tracks what landed since the last visit. A visit ends after half an hour away. */
export function useVisit(ready: boolean, demo: boolean) {
  const [since, setSince] = useState(Infinity);
  const [seen, setSeen] = useState<string[]>([]);
  useEffect(() => {
    if (!ready) return;
    const key = "infdiff.visit";
    const first = Date.now() - (demo ? 3 * 86_400_000 : 0); // so the sample map has something new in it
    const v = readLocal(key, { active: first, since: first, seen: [] as string[] });
    const isNew = Date.now() - v.active > VISIT_GAP;
    const cur = isNew ? { since: v.active, seen: [] as string[] } : { since: v.since, seen: v.seen };
    setSince(cur.since);
    setSeen(cur.seen);
    const beat = () =>
      document.visibilityState === "visible" &&
      writeLocal(key, { ...readLocal(key, cur), ...{ active: Date.now() } });
    writeLocal(key, { ...cur, active: Date.now() });
    const t = setInterval(beat, 30_000);
    return () => clearInterval(t);
  }, [ready, demo]);

  const markSeen = useCallback((ids: string[]) => {
    setSeen((old) => {
      const next = [...new Set([...old, ...ids])];
      if (next.length === old.length) return old;
      const key = "infdiff.visit";
      writeLocal(key, { ...readLocal(key, {}), seen: next });
      return next;
    });
  }, []);
  return { since, seen, markSeen };
}

export function useLocal<T>(key: string, initial: T) {
  const [value, setValue] = useState(initial);
  useEffect(() => setValue(readLocal(key, initial)), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const update = useCallback(
    (v: T) => {
      setValue(v);
      writeLocal(key, v);
    },
    [key],
  );
  return [value, update] as const;
}

export function useMedia(query: string) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const m = matchMedia(query);
    const f = () => setOn(m.matches);
    f();
    m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, [query]);
  return on;
}

export function ago(at: number, now = Date.now()) {
  const m = Math.round((now - at) / 60_000);
  if (m < 2) return "just now";
  if (m < 60) return `${m} minutes ago`;
  const h = Math.round(m / 60);
  if (h < 24) return h === 1 ? "an hour ago" : `${h} hours ago`;
  const d = Math.round(h / 24);
  if (d < 14) return d === 1 ? "yesterday" : `${d} days ago`;
  if (d < 60) return `${Math.round(d / 7)} weeks ago`;
  return `${Math.round(d / 30)} months ago`;
}
