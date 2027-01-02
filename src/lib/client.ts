"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { applyPatch, computePatch, newId } from "./core";
import type { EventName } from "./events";
import type { Extracted } from "./extract";
import { sampleMap } from "./seed";
import { isBuiltIn, MAX_SPACES, MINE, spaceName, TEAM } from "./spaces";
import type { Draft, MapState, Op, Patch, Space } from "./types";

const FULL = "This browser won't save any more. Free up its storage, then try again.";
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
type Loaded = { mode: "demo" | "shared"; claude: boolean; stats?: Record<string, number>; space?: string; spaces?: Space[] } & Partial<MapState>;

const LISTS = { private: "infdiff.private", demo: "infdiff.demo-spaces" };
const keyOf = (id: string) => (id === TEAM.id ? "infdiff.demo" : id === MINE.id ? "infdiff.mine" : `infdiff.space.${id}`);

/**
 * Every space this person can open. Private spaces live only in this browser.
 * Team spaces live in the team's database, or in this browser while there isn't one (demo mode).
 */
export function useSpaces(active: string) {
  const [maps, setMaps] = useState<Record<string, MapState>>({});
  const [team, setTeam] = useState<Space[]>([TEAM]);
  const [own, setOwn] = useState<Space[]>([MINE]);
  const [status, setStatus] = useState<Status>("loading");
  const [mode, setMode] = useState<"demo" | "shared">("demo");
  const [claude, setClaude] = useState(false);
  const [stats, setStats] = useState<Record<string, number>>({});
  const [problem, setProblem] = useState("");
  const now = useRef({ maps, team, own, mode, active, ready: false, writes: 0 });
  now.current.active = active;

  const put = useCallback((id: string, next: MapState) => {
    const all = { ...now.current.maps, [id]: next };
    now.current.maps = all;
    setMaps(all);
  }, []);
  const putTeam = useCallback((list: Space[]) => {
    if (JSON.stringify(list) === JSON.stringify(now.current.team)) return;
    now.current.team = list;
    setTeam(list);
  }, []);
  const putOwn = useCallback((list: Space[]) => {
    now.current.own = list;
    setOwn(list);
  }, []);
  const isLocal = (id: string) => now.current.mode === "demo" || now.current.own.some((s) => s.id === id);

  /** Reads what this browser holds: private spaces, and team ones in demo mode. */
  const readBrowser = useCallback(() => {
    putOwn([MINE, ...readLocal<Space[]>(LISTS.private, [])]);
    const ids = now.current.own.map((s) => s.id);
    if (now.current.ready && now.current.mode === "demo") {
      putTeam([TEAM, ...readLocal<Space[]>(LISTS.demo, [])]);
      ids.push(...now.current.team.map((s) => s.id));
    }
    for (const id of ids)
      put(id, readLocal<MapState | null>(keyOf(id), null) ?? (id === TEAM.id ? now.current.maps[id] ?? sampleMap() : EMPTY));
  }, [put, putOwn, putTeam]);

  const fetchSpace = useCallback(
    async (id: string) => {
      const before = now.current.writes;
      try {
        const r = await api<Loaded>(`/api/map?space=${encodeURIComponent(id)}`);
        now.current.mode = r.mode;
        setMode(r.mode);
        setClaude(r.claude);
        if (r.mode === "shared") {
          setStats(r.stats ?? {});
          // Skip a reading that started before our own change landed.
          if (before === now.current.writes) {
            putTeam(r.spaces!);
            const next = { pieces: r.pieces!, links: r.links! };
            if (JSON.stringify(next) !== JSON.stringify(now.current.maps[r.space!])) put(r.space!, next);
          }
        }
        if (!now.current.ready) {
          now.current.ready = true;
          readBrowser();
        }
        setProblem("");
        setStatus("ready");
      } catch (e) {
        const err = e as ApiError;
        if (err.status === 401) return;
        setProblem(err.message);
        setStatus((s) => (s === "ready" ? s : "error"));
      }
    },
    [put, putTeam, readBrowser],
  );

  /** The team space on screen, or the team map while a private one is open. */
  const onScreen = () => (now.current.own.some((s) => s.id === now.current.active) ? TEAM.id : now.current.active);
  const refresh = useCallback(() => fetchSpace(onScreen()), [fetchSpace]);
  const fetchRest = useCallback(async () => {
    if (now.current.mode !== "shared") return;
    const shown = onScreen();
    await Promise.all(now.current.team.filter((s) => s.id !== shown).map((s) => fetchSpace(s.id)));
  }, [fetchSpace]);

  useEffect(() => {
    readBrowser();
    void refresh().then(fetchRest);
    let beat = 0;
    const live = () => now.current.mode === "shared" && document.visibilityState === "visible";
    const poll = setInterval(() => {
      if (!live()) return;
      void refresh();
      // Other spaces only need their "new" counts, so they are read less often.
      if (++beat % 10 === 0) void fetchRest();
    }, 6000);
    const wake = () => live() && void refresh().then(fetchRest);
    // Keeps two tabs, or the clipper window, in step.
    const sync = (e: StorageEvent) => {
      if (e.key && [...Object.values(LISTS), ...Object.keys(now.current.maps).map(keyOf)].includes(e.key)) readBrowser();
    };
    document.addEventListener("visibilitychange", wake);
    addEventListener("storage", sync);
    return () => {
      clearInterval(poll);
      document.removeEventListener("visibilitychange", wake);
      removeEventListener("storage", sync);
    };
  }, [refresh, fetchRest, readBrowser]);

  // Opening a team space shows what we have, then catches up.
  useEffect(() => {
    if (now.current.ready && now.current.mode === "shared") void refresh();
  }, [active, refresh]);

  const save = useCallback(
    (id: string, next: MapState) => {
      // There is no other copy, so a failed save must be said out loud.
      if (!writeLocal(keyOf(id), next)) throw new Error(FULL);
      put(id, next);
    },
    [put],
  );
  const apply = useCallback(
    async (id: string, op: Op) => {
      if (isLocal(id)) {
        // Reads storage each time so two open tabs don't overwrite each other.
        const was = readLocal<MapState | null>(keyOf(id), null) ?? now.current.maps[id] ?? EMPTY;
        const patch = computePatch(was, op);
        save(id, applyPatch(was, patch));
        return patch;
      }
      const at = `?space=${encodeURIComponent(id)}`;
      const patch = op.type === "add" ? await api<Patch>(`/api/share${at}`, op.draft) : await api<Patch>(`/api/op${at}`, op);
      now.current.writes++;
      put(id, applyPatch(now.current.maps[id] ?? EMPTY, patch));
      return patch;
    },
    [put, save],
  );
  const share = useCallback((id: string, draft: Draft) => apply(id, { type: "add", draft }), [apply]);

  /* ----- adding, renaming and deleting spaces ----- */

  const saveList = (kind: Space["kind"], list: Space[]) => {
    const extra = list.filter((s) => !isBuiltIn(s.id));
    if (!writeLocal(kind === "private" ? LISTS.private : LISTS.demo, extra)) throw new Error(FULL);
    (kind === "private" ? putOwn : putTeam)(list);
  };
  const everyone = () => [...now.current.team, ...now.current.own];

  const addSpace = async (name: string, kind: Space["kind"], by: string): Promise<Space> => {
    const clean = spaceName(name, everyone());
    let space: Space;
    if (kind === "private" || now.current.mode === "demo") {
      const list = kind === "private" ? now.current.own : now.current.team;
      if (list.length >= MAX_SPACES) throw new Error(`You can have up to ${MAX_SPACES} of these. Delete one to make room.`);
      space = { id: newId(), name: clean, kind, at: Date.now(), ...(kind === "team" && by ? { by } : {}) };
      saveList(kind, [...list, space]);
    } else {
      space = await api<Space>("/api/spaces", { type: "add", name: clean, by });
      now.current.writes++;
      putTeam([...now.current.team, space]);
    }
    put(space.id, EMPTY);
    return space;
  };
  const renameSpace = async (space: Space, name: string) => {
    const clean = spaceName(name, everyone().filter((s) => s.id !== space.id));
    const swap = (list: Space[]) => list.map((s) => (s.id === space.id ? { ...s, name: clean } : s));
    if (isLocal(space.id)) return saveList(space.kind, swap(space.kind === "private" ? now.current.own : now.current.team));
    await api("/api/spaces", { type: "rename", id: space.id, name: clean });
    now.current.writes++;
    putTeam(swap(now.current.team));
  };
  const removeSpace = async (space: Space) => {
    const without = (list: Space[]) => list.filter((s) => s.id !== space.id);
    if (isLocal(space.id)) {
      saveList(space.kind, without(space.kind === "private" ? now.current.own : now.current.team));
      localStorage.removeItem(keyOf(space.id));
    } else {
      await api("/api/spaces", { type: "remove", id: space.id });
      now.current.writes++;
      putTeam(without(now.current.team));
    }
    const { [space.id]: _gone, ...rest } = now.current.maps;
    now.current.maps = rest;
    setMaps(rest);
  };

  const replaceDemo = (kind: "sample" | "empty") => save(TEAM.id, kind === "sample" ? sampleMap() : EMPTY);

  /** The space as it is right now, and whether only this browser holds it. */
  const peek = (id: string) => now.current.maps[id];

  return { spaces: [...team, ...own], peek, isLocal, maps, status, mode, claude, stats, problem, apply, share, refresh, replace: save, replaceDemo, addSpace, renameSpace, removeSpace };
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

/** Text someone has typed but not saved, kept until it is, so closing a panel by accident doesn't lose it. */
const drafts = new Map<string, string>();
export function useDraft(key: string, initial: string) {
  const [value, setValue] = useState(() => drafts.get(key) ?? initial);
  const update = (v: string) => {
    setValue(v);
    if (v === initial) drafts.delete(key);
    else drafts.set(key, v);
  };
  const clear = () => {
    setValue(initial);
    drafts.delete(key);
  };
  return [value, update, clear] as const;
}
export const forgetDrafts = (prefix: string) => {
  for (const k of drafts.keys()) if (k.startsWith(prefix)) drafts.delete(k);
};

/**
 * Gives whatever is open one step in the browser's history, so Back closes it instead of leaving the page.
 * `keep` survives a refresh. Nothing starts until `ready`, when `restore` gets what was kept.
 */
export function useBack({ on, keep, ready, closeTop, restore }: {
  on: boolean; keep: string | null; ready: boolean; closeTop(): void; restore(kept: string): void;
}) {
  const r = useRef({ on, keep, closeTop, started: false, pushed: false, leaving: false });
  Object.assign(r.current, { on, keep, closeTop });
  const sync = useCallback(() => {
    const s = r.current;
    if (!s.started || s.leaving) return;
    const mine = { ...history.state, infdiff: { keep: s.keep } };
    if (s.on && !s.pushed) {
      s.pushed = true;
      history.pushState(mine, "");
    } else if (s.on && history.state?.infdiff?.keep !== s.keep) history.replaceState(mine, "");
    else if (!s.on && s.pushed) {
      s.pushed = false;
      s.leaving = true;
      history.back();
    }
  }, []);
  useEffect(() => {
    if (!ready || r.current.started) return;
    const was = history.state?.infdiff as { keep: string | null } | undefined;
    r.current.pushed = !!was;
    if (was?.keep) restore(was.keep);
    // Lets the restored state settle before comparing it with the history.
    const t = setTimeout(() => {
      r.current.started = true;
      sync();
    });
    return () => clearTimeout(t);
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(sync);
  useEffect(() => {
    const pop = () => {
      const s = r.current;
      if (s.leaving) s.leaving = false;
      else if (s.pushed) {
        s.pushed = false;
        s.closeTop();
      }
      setTimeout(sync);
    };
    addEventListener("popstate", pop);
    return () => removeEventListener("popstate", pop);
  }, [sync]);
}
