"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { forgetDrafts, track, useBack, useLocal, useMedia, useSpaces, useVisit } from "@/lib/client";
import { findSame } from "@/lib/copies";
import { UNSORTED } from "@/lib/core";
import { members, TEAM } from "@/lib/spaces";
import type { Draft, MapState, Op, Patch, Piece, Space } from "@/lib/types";
import { Icon } from "./bits";
import { Leaderboard, NameDialog, Settings, ShareDialog, type Clip } from "./Dialogs";
import { DEFAULT_LINES, MapEngine, type Hit } from "./engine";
import { LinkPanel, PiecePanel, type Run } from "./Panels";
import { Activity, Dock, LineSwitches, Members, Overview, Search, SpaceArea, SpaceDialog, Topics } from "./Side";

const INKS = ["#7fb2ee", "#d9a47c", "#7cc79a", "#c69be6", "#d8b04f", "#ee8cc8", "#63c4ce", "#a9b4c0"];
const NOTHING = { pieces: [], links: [] };

type Open = { type: "piece" | "link"; id: string; at?: "todo" } | null;
interface Toast { text: string; pieceId?: string; space?: string; undo?: () => void; key: number }

export default function App() {
  const [asked, setSpace] = useLocal("infdiff.where", TEAM.id);
  const all = useSpaces(asked);
  const { status, mode, spaces, maps } = all;
  // Falls back to the team map if this space was deleted, or isn't known yet.
  const space = spaces.find((s) => s.id === asked) ?? TEAM;
  const personal = space.kind === "private";
  const state = maps[space.id] ?? NOTHING;
  const teamReady = status === "ready";
  const ready = !!maps[space.id] && (personal || teamReady);
  const visit = useVisit(teamReady, mode === "demo");
  const [name, setName] = useLocal("infdiff.name", "");
  const [follows, setFollows] = useLocal<string[]>("infdiff.follows", []);
  const [open, setOpen] = useState<Open>(null);
  const [dialog, setDialog] = useState<"share" | "board" | "settings" | "space" | null>(null);
  const [clip, setClip] = useState<Clip | null>(null);
  const [shareTo, setShareTo] = useState<string | null>(null);
  const [askName, setAskName] = useState<((n: string | null) => void) | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [tip, setTip] = useState<{ x: number; y: number; id: string } | null>(null);
  const [person, setPerson] = useState<string | null>(null);
  const [justAdded, setJustAdded] = useState<string | null>(null);
  const [slow, setSlow] = useState(false);
  const [lines, setLines] = useLocal("infdiff.lines", DEFAULT_LINES);
  const [drawer, setDrawer] = useState<"controls" | "activity" | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const mini = useRef<HTMLCanvasElement>(null);
  const searchBox = useRef<HTMLInputElement>(null);
  const engine = useRef<MapEngine | null>(null);
  const [engineReady, setEngineReady] = useState(false);
  const compact = useMedia("(max-width: 1100px)");

  const colors = useMemo(() => {
    const topics = [...new Set(state.pieces.map((p) => p.topic))];
    return new Map(topics.map((t, i) => [t, INKS[i % INKS.length]]));
  }, [state.pieces]);

  const fresh = useMemo(() => {
    const seen = new Set(visit.seen);
    return new Set(
      spaces
        .filter((s) => s.kind === "team")
        .flatMap((s) => maps[s.id]?.pieces ?? [])
        .filter((p) => p.sources[0].sharedBy !== name && !seen.has(p.id) && p.createdAt > visit.since)
        .map((p) => p.id),
    );
  }, [spaces, maps, visit.seen, visit.since, name]);
  const freshIn = useMemo(
    () => new Map(spaces.map((s) => [s.id, s.kind === "team" ? (maps[s.id]?.pieces ?? []).filter((p) => fresh.has(p.id)).length : 0])),
    [spaces, maps, fresh],
  );

  const people = useMemo(() => (personal ? [] : members(state, [name, space.by])), [state, personal, name, space.by]);
  const focus = useMemo(() => {
    const m = people.find((x) => x.name === person);
    return m ? (m.pieces.size ? m.pieces : m.todo) : null;
  }, [people, person]);

  const topics = useMemo(
    () =>
      [...colors].map(([topic, color]) => {
        const list = state.pieces.filter((p) => p.topic === topic);
        return { topic, color, count: list.length, fresh: list.filter((p) => fresh.has(p.id)).length };
      }),
    [colors, state.pieces, fresh],
  );

  /* ----- opening things ----- */

  const openRef = useRef(open);
  openRef.current = open;
  const personalRef = useRef(personal);
  personalRef.current = personal;
  const linksRef = useRef(state.links);
  linksRef.current = state.links;

  /** What had focus before the details opened, so closing them can give it back. */
  const opener = useRef<HTMLElement | null>(null);
  const remember = () => {
    if (openRef.current) return;
    const a = document.activeElement as HTMLElement | null;
    opener.current = a && a !== document.body && !a.closest("dialog") ? a : null;
  };

  const openPiece = useCallback(
    (id: string, fly = true, at?: "todo") => {
      remember();
      const from = openRef.current;
      if (!personalRef.current && from?.type === "piece" && from.id !== id && linksRef.current.some((l) => (l.a === id && l.b === from.id) || (l.b === id && l.a === from.id)))
        track("traverse");
      setOpen({ type: "piece", id, at });
      setDrawer(null);
      visit.markSeen([id]);
      if (fly) requestAnimationFrame(() => engine.current?.flyTo(id));
    },
    [visit.markSeen], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const onTap = useCallback(
    (hit: Hit) => {
      setTip(null);
      if (!hit) setOpen(null);
      else if (hit.type === "node") openPiece(hit.id, matchMedia("(max-width: 1100px)").matches);
      else if (hit.type === "link") {
        remember();
        setOpen({ type: "link", id: hit.id });
      }
      else engine.current?.flyToTopic(hit.topic);
    },
    [openPiece],
  );
  const tapRef = useRef(onTap);
  tapRef.current = onTap;

  useEffect(() => {
    if (!canvas.current) return;
    const e = new MapEngine(canvas.current, mini.current, {
      onTap: (h) => tapRef.current(h),
      onHover: (h, x, y) => setTip((old) => (h?.type === "link" ? { id: h.id, x, y } : old && null)),
    });
    engine.current = e;
    setEngineReady(true);
    return () => {
      e.destroy();
      engine.current = null;
      setEngineReady(false);
    };
  }, []);

  const drawn = useRef<string | null>(null);
  useEffect(() => {
    const e = engine.current;
    if (!e || !engineReady) return;
    e.inset = compact
      ? { left: 0, right: 0, top: 66, bottom: open ? Math.round(innerHeight * 0.52) : 84 }
      : { left: 0, right: 0, top: 8, bottom: 76 };
  }, [compact, open, engineReady]);
  useEffect(() => {
    if (!ready || !engineReady || !engine.current) return;
    if (drawn.current !== space.id) engine.current.reset();
    drawn.current = space.id;
    engine.current.setData(state.pieces, state.links, colors);
  }, [state, colors, ready, engineReady, space.id]);
  useEffect(() => {
    engine.current?.setView({
      selected: open?.type === "piece" ? open.id : null,
      selectedLink: open?.type === "link" ? open.id : null,
      fresh,
      focus,
      lines,
    });
  }, [open, fresh, focus, lines, engineReady]);

  /* ----- people and changes ----- */

  const me = useCallback(
    () =>
      personal || name
        ? Promise.resolve(personal ? "You" : name)
        : new Promise<string | null>((resolve) =>
            setAskName(() => (n: string | null) => {
              setAskName(null);
              if (n) setName(n);
              resolve(n);
            }),
          ),
    [name, setName, personal],
  );

  const go = (to: string) => {
    if (to === space.id) return;
    setOpen(null);
    setTip(null);
    setPerson(null);
    setSpace(to);
  };

  const say = (text: string, more: Partial<Toast> = {}) => setToast({ key: Date.now(), text, ...more });

  /** Makes a change and offers to take it back. Only spaces kept in this browser can be put back whole. */
  const undoable = async <T,>(id: string, text: string, change: () => T | Promise<T>): Promise<T> => {
    const before = all.peek(id);
    const result = await change();
    const after = JSON.stringify(all.peek(id));
    say(text, all.isLocal(id) && before ? {
      undo: () => {
        if (JSON.stringify(all.peek(id)) !== after) return say("This space has changed since, so that can't be undone.");
        all.replace(id, before);
        say("Put back.");
      },
    } : {});
    return result;
  };
  const undoText = (op: Op) =>
    op.type === "removeTodo" ? "To-do removed."
    : op.type === "removeLink" ? "Connection removed."
    : op.type === "splitSource" ? "Source separated."
    : op.type === "removePiece" ? `“${state.pieces.find((p) => p.id === op.pieceId)?.title}” removed.`
    : null;

  const run: Run = async (op) => {
    const text = undoText(op);
    const change = () => all.apply(space.id, op);
    const patch = await (text ? undoable(space.id, text, change) : change());
    if (!personal && (op.type === "setLink" || op.type === "removeLink")) track("link_edit");
    if (patch.focus) openPiece(patch.focus);
    return patch;
  };
  const replaceMap = (id: string, text: string, next: () => void) => {
    setOpen(null);
    setDrawer(null);
    undoable(id, text, next).catch((e: Error) => say(e.message));
  };

  const closeShare = () => {
    setDialog(null);
    setClip(null);
    setShareTo(null);
  };
  const shared = (patch: Patch, by: string, to: string) => {
    const target = spaces.find((s) => s.id === to) ?? space;
    if (by && by !== name) setName(by);
    if (target.kind === "team") track("share");
    closeShare();
    go(to);
    setPerson(null);
    const n = patch.links.length;
    const added = patch.outcome === "added" ? patch.pieces[0] : undefined;
    setJustAdded(added?.id ?? null);
    say(
      !added
        ? `Already in ${target.name}, so it was added as another source.`
        : added.topic === UNSORTED
          ? `Added to ${target.name}. Choose a topic for it.`
          : `Added to ${target.name}, under ${added.topic}${n ? `, with ${n} ${n === 1 ? "connection" : "connections"}` : ""}.`,
    );
    if (patch.focus) openPiece(patch.focus);
  };

  /** Copies a piece to another space, or opens it there if it already exists. */
  const copyTo = async (p: Piece, to: Space) => {
    const same = findSame(maps[to.id]?.pieces ?? [], p);
    const s = p.sources[0];
    if (same) {
      go(to.id);
      openPiece(same.id);
    } else if (to.kind === "team") {
      // Goes through the share form, so the person sees what the team will. Private notes stay behind.
      forgetDrafts("share:");
      setClip({ url: s.url ?? "", title: p.title, note: "" });
      setShareTo(to.id);
      setDialog("share");
    } else {
      await all.share(to.id, { url: s.url, title: p.title, site: s.site, text: p.summary, note: "", by: "You", topic: p.topic });
      say(`Copied to ${to.name}. Only you can see it there.`);
    }
  };

  /* ----- followed topics ----- */

  const known = useRef(new Map<string, Set<string>>());
  useEffect(() => {
    for (const s of spaces) {
      const pieces = s.kind === "team" && teamReady ? maps[s.id]?.pieces : undefined;
      if (!pieces) continue;
      const before = known.current.get(s.id);
      known.current.set(s.id, new Set(pieces.map((p) => p.id)));
      const landed = before && pieces.find((p) => !before.has(p.id) && follows.includes(p.topic) && p.sources[0].sharedBy !== name);
      if (!landed) continue;
      setToast({ key: Date.now(), text: `New in ${landed.topic}: ${landed.title}`, pieceId: landed.id, space: s.id });
      if (document.visibilityState === "hidden" && "Notification" in window && Notification.permission === "granted") {
        try {
          new Notification(`New in ${landed.topic}`, { body: landed.title });
        } catch {
          /* some phones only allow these from a service worker */
        }
      }
    }
  }, [spaces, maps, teamReady, follows, name]);

  const toggleFollow = (topic: string) => {
    const on = follows.includes(topic);
    setFollows(on ? follows.filter((t) => t !== topic) : [...follows, topic]);
    say(
      on ? `Stopped following ${topic}.`
      : mode === "demo" ? `Following ${topic}. In this demo, teammates can't add to it, so nothing new will arrive.`
      : `Following ${topic}. You'll hear when something lands while InfDiff is open.`,
    );
    if (!on && mode === "shared" && "Notification" in window && Notification.permission === "default") void Notification.requestPermission();
  };

  const [hold, setHold] = useState(false); // reading or reaching for the message keeps it up
  useEffect(() => {
    if (!toast || hold) return;
    const t = setTimeout(() => setToast(null), toast.pieceId || toast.undo ? 12_000 : 6000);
    return () => clearTimeout(t);
  }, [toast, hold]);
  useEffect(() => setHold(false), [toast]);

  useEffect(() => {
    if (ready || status === "error") return setSlow(false);
    const t = setTimeout(() => setSlow(true), 400);
    return () => clearTimeout(t);
  }, [ready, status, space.id]);

  /* ----- arriving, and keyboard ----- */

  const counted = useRef(false);
  useEffect(() => {
    if (!ready || counted.current) return;
    counted.current = true;
    const q = new URLSearchParams(location.search);
    const url = q.get("clip");
    if (url) {
      forgetDrafts("share:");
      setClip({ url, title: q.get("title") ?? "", note: q.get("note") ?? "" });
      setDialog("share");
      history.replaceState(null, "", location.pathname);
    }
    track(url ? "open_prompted" : "open_unprompted");
  }, [ready]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest?.("input, textarea, select, dialog");
      if (e.key === "Escape" && !document.querySelector("dialog[open]")) {
        // One layer at a time, nearest first.
        if (openRef.current) setOpen(null);
        else if (drawer) setDrawer(null);
        else setPerson(null);
      } else if (!typing && (e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === "z" && toast?.undo) {
        e.preventDefault();
        toast.undo();
      } else if (!typing && !e.metaKey && !e.ctrlKey && !e.altKey && e.key === "/") {
        e.preventDefault();
        searchBox.current?.focus();
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [drawer, toast]);

  const nextNew = () => {
    const next = state.pieces.find((p) => fresh.has(p.id) && p.id !== open?.id);
    if (next) openPiece(next.id);
  };
  const pickPerson = (who: string | null) => {
    setPerson(who);
    setOpen(null);
    if (!who) return;
    setDrawer(null);
    requestAnimationFrame(() => engine.current?.fit());
  };

  /* ----- drawers on small screens ----- */

  const drawerOpener = useRef<HTMLElement | null>(null);
  const openDrawer = (which: "controls" | "activity") => {
    drawerOpener.current = document.activeElement as HTMLElement;
    setOpen(null);
    setDrawer(which);
  };
  useEffect(() => {
    if (!compact) return setDrawer(null);
    if (drawer) document.querySelector<HTMLElement>(`#${drawer} .drawer-close`)?.focus();
    else if (!openRef.current) drawerOpener.current?.focus();
  }, [drawer, compact]);


  const piece = open?.type === "piece" ? state.pieces.find((p) => p.id === open.id) : undefined;
  const link = open?.type === "link" ? state.links.find((l) => l.id === open.id) : undefined;
  const tipLink = tip && state.links.find((l) => l.id === tip.id);

  /* ----- focus follows the details, and comes back ----- */

  const shown = piece || link ? `${open!.type}:${open!.id}:${open!.at ?? ""}` : null;
  const wasShown = useRef<string | null>(null);
  useEffect(() => {
    const before = wasShown.current;
    wasShown.current = shown;
    if (shown === before) return;
    if (shown) {
      const target = document.querySelector<HTMLElement>(shown.endsWith(":todo") ? "#todos" : ".panel h2");
      target?.focus({ preventScroll: true });
      if (shown.endsWith(":todo")) target?.scrollIntoView({ block: "start" });
      return;
    }
    setJustAdded(null);
    const now = document.activeElement;
    if ((now && now !== document.body) || document.querySelector("dialog[open]")) return;
    const back = opener.current;
    // On phones, going back to the search box would bring up the keyboard.
    const usable = back?.isConnected && back.checkVisibility() && !(compact && back === searchBox.current);
    (usable ? back : canvas.current)?.focus({ preventScroll: true });
  }, [shown, compact]);

  useBack({
    on: !!(open || drawer || dialog || askName),
    keep: open ? JSON.stringify({ space: space.id, open }) : null,
    ready,
    closeTop: () => {
      if (askName) askName(null);
      else if (dialog === "share") closeShare();
      else if (dialog) setDialog(null);
      else if (open) setOpen(null);
      else setDrawer(null);
    },
    restore: (kept) => {
      const was = JSON.parse(kept) as { space: string; open: NonNullable<Open> };
      if (was.space !== space.id) return;
      if (was.open.type === "piece" && state.pieces.some((p) => p.id === was.open.id)) openPiece(was.open.id);
      else if (was.open.type === "link" && state.links.some((l) => l.id === was.open.id)) setOpen(was.open);
    },
  });

  const common = { state, colors, run, me, name: personal ? "You" : name, onClose: () => setOpen(null), personal };
  const search = <Search key={space.id} pieces={state.pieces} colors={colors} personal={personal} box={searchBox} onPick={(id, at) => openPiece(id, true, at)} />;
  const addLabel = personal ? "Add a link or idea" : "Share a link or idea";
  const closer = compact && <button className="icon drawer-close" onClick={() => setDrawer(null)} aria-label="Close"><Icon name="close" /></button>;

  return (
    <main className="app">
      <aside id="controls" className={drawer === "controls" ? "side left shown" : "side left"} aria-label="Control panel">
        <div className="brand"><h1>InfDiff</h1>{mode === "demo" && teamReady && !personal && <small title="Saved in this browser only. Teammates won't see it.">Demo, this browser only</small>}{closer}</div>
        {!compact && search}
        <button className="button primary big" disabled={!ready} onClick={() => { setDrawer(null); setDialog("share"); }}><Icon name="plus" />{addLabel}</button>
        <div className="areas">
          <Topics ready={ready} topics={topics} follows={follows} onFollow={personal ? null : toggleFollow}
            onJump={(t) => { setOpen(null); setDrawer(null); requestAnimationFrame(() => engine.current?.flyToTopic(t)); }} />
          <LineSwitches lines={lines} onChange={setLines} />
          <Overview mini={mini} onZoom={(f) => engine.current?.zoomBy(f)} onFit={() => engine.current?.fit()} />
          <SpaceArea key={space.id} space={space} state={state} demo={mode === "demo"}
            onReplace={(m) => replaceMap(space.id, `Loaded ${m.pieces.length} ${m.pieces.length === 1 ? "piece" : "pieces"}.`, () => all.replace(space.id, m))}
            onRename={(n) => all.renameSpace(space, n)}
            onRemove={async () => { await all.removeSpace(space); go(TEAM.id); say(`${space.name} was deleted.`); }} />
        </div>
        <div className="side-foot">
          {!personal && <button className="text" onClick={() => { setDialog("board"); track("leaderboard"); }}><Icon name="trophy" />Leaderboard</button>}
          <button className="text" onClick={() => setDialog("settings")}><Icon name="gear" />Settings</button>
        </div>
      </aside>

      <div className="stage">
        <canvas ref={canvas} className="map" tabIndex={0} role="application"
          aria-label={ready ? `${space.name}, a knowledge map with ${state.pieces.length} pieces. Arrow keys move, plus and minus zoom. Use search to open a piece.` : `${space.name}, opening`} />
        {compact && (
          <div className="bar">
            <button className="icon" onClick={() => openDrawer("controls")} aria-label="Control panel"><Icon name="gear" /></button>
            {search}
            <button className="icon" onClick={() => openDrawer("activity")} aria-label={`Members, recent additions and to-dos${freshIn.get(space.id) ? `, ${freshIn.get(space.id)} new` : ""}`}>
              <Icon name="people" />{!!freshIn.get(space.id) && <b className="dot" />}
            </button>
            <button className="icon solid" disabled={!ready} onClick={() => setDialog("share")} aria-label={addLabel}><Icon name="plus" /></button>
          </div>
        )}

        {tip && tipLink && (
          <div className="tip" style={{ left: Math.max(8, Math.min(tip.x, (canvas.current?.clientWidth ?? 9999) - 260)), top: tip.y + 16 }}>
            <b>{tipLink.kind}</b>
            {tipLink.label}
          </div>
        )}

        {slow && <p className="opening" role="status">Opening {space.name}…</p>}
        {ready && !state.pieces.length && (
          <div className="center">
            <h2>{personal ? "A space of your own" : `Nothing in ${space.name} yet`}</h2>
            <p>{personal ? "Keep links, ideas and notes that only you can see. Related ones connect, and you can copy any of them to a team space later." : "Share the first link. Each one after that finds its own place next to what it relates to."}</p>
            <button className="button primary big" onClick={() => setDialog("share")}>{addLabel}</button>
          </div>
        )}
        {!personal && status === "error" && (
          <div className="center" role="alert">
            <h2>The map didn&apos;t load</h2>
            <p>{all.problem}</p>
            <button className="button primary big" onClick={() => void all.refresh()}>Try again</button>
          </div>
        )}

        <div className="toasts" role="status">
          {toast && (
            <div className="toast" key={toast.key} onPointerEnter={() => setHold(true)} onPointerLeave={() => setHold(false)} onFocus={() => setHold(true)} onBlur={() => setHold(false)}>
              <span>{toast.text}</span>
              {toast.undo && <button className="text" onClick={toast.undo}>Undo</button>}
              {toast.pieceId && <button className="text" onClick={() => { go(toast.space!); openPiece(toast.pieceId!); setToast(null); }}>Open</button>}
            </div>
          )}
        </div>
        <Dock spaces={spaces} active={space.id} fresh={freshIn} onGo={go} onAdd={() => setDialog("space")} />
      </div>

      <aside id="activity" className={drawer === "activity" ? "side right shown" : "side right"} aria-label="Members, recent additions and to-dos" inert={!!shown}>
        {closer}
        <Members ready={ready} list={people} me={name} picked={person} onPick={pickPerson} personal={personal} />
        <Activity key={space.id} ready={ready} pieces={state.pieces} colors={colors} fresh={fresh} by={person} me={personal ? "You" : name} personal={personal} open={piece?.id ?? null}
          onOpen={(id, at) => openPiece(id, true, at)} onNext={nextNew} onClear={() => setPerson(null)}
          onTick={async (pieceId, todoId, done) => {
            const by = await me();
            if (by) await run({ type: "setTodo", pieceId, todoId, by, done }).catch((e: Error) => say(e.message));
          }} />
      </aside>
      {drawer && <button className="scrim" aria-hidden tabIndex={-1} onClick={() => setDrawer(null)} />}

      {piece && <PiecePanel key={piece.id} piece={piece} {...common} justAdded={justAdded === piece.id} people={people.map((m) => m.name)} others={spaces.filter((s) => s.id !== space.id).map((s) => ({ space: s, has: !!findSame(maps[s.id]?.pieces ?? [], piece) }))} onCopy={(to) => copyTo(piece, to)} onOpen={openPiece} onOpenLink={(id) => setOpen({ type: "link", id })} />}
      {link && <LinkPanel key={link.id} link={link} {...common} onOpen={openPiece} />}

      {dialog === "share" && ready && (
        <ShareDialog clip={clip} spaces={spaces} start={shareTo ?? space.id} name={name} claude={all.claude && mode === "shared"} onShare={(d: Draft, to: string) => all.share(to, d)} onDone={shared} onClose={closeShare} />
      )}
      {dialog === "space" && (
        <SpaceDialog demo={mode === "demo"} onClose={() => setDialog(null)} onCreate={async (n, kind) => {
          const made = await all.addSpace(n, kind, name);
          setDialog(null);
          go(made.id);
        }} />
      )}
      {dialog === "board" && <Leaderboard state={state} space={space.name} name={name} onClose={() => setDialog(null)} />}
      {dialog === "settings" && (
        <Settings name={name} setName={setName} mode={mode} claude={all.claude} stats={all.stats} pieces={maps[TEAM.id]?.pieces.length ?? 0} onReplace={(k) => replaceMap(TEAM.id, k === "sample" ? "Samples restored." : "Team space emptied.", () => all.replaceDemo(k))} onClose={() => setDialog(null)} />
      )}
      {askName && <NameDialog onDone={askName} />}
    </main>
  );
}
