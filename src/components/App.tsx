"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { track, useLocal, useMap, useMedia, useVisit } from "@/lib/client";
import type { Draft, Patch } from "@/lib/types";
import { Icon, LinkMark } from "./bits";
import { Leaderboard, NameDialog, Settings, ShareDialog, type Clip } from "./Dialogs";
import { MapEngine, type Hit } from "./engine";
import { LinkPanel, matchPieces, PiecePanel, type Run } from "./Panels";

const INKS = {
  light: ["#1f5fa8", "#7c4a21", "#2c6e49", "#7a3e9d", "#7d5600", "#a8287a", "#0b6771", "#4b5563"],
  dark: ["#7fb2ee", "#d9a47c", "#7cc79a", "#c69be6", "#d8b04f", "#ee8cc8", "#63c4ce", "#a9b4c0"],
};

type Open = { type: "piece" | "link"; id: string } | null;
interface Toast { text: string; pieceId?: string; key: number }

export default function App() {
  const map = useMap();
  const { state, status, mode } = map;
  const ready = status === "ready";
  const visit = useVisit(ready, mode === "demo");
  const [name, setName] = useLocal("infdiff.name", "");
  const [follows, setFollows] = useLocal<string[]>("infdiff.follows", []);
  const [open, setOpen] = useState<Open>(null);
  const [dialog, setDialog] = useState<"share" | "board" | "settings" | null>(null);
  const [clip, setClip] = useState<Clip | null>(null);
  const [askName, setAskName] = useState<((n: string | null) => void) | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [tip, setTip] = useState<{ x: number; y: number; id: string } | null>(null);
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const [searching, setSearching] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const mini = useRef<HTMLCanvasElement>(null);
  const searchBox = useRef<HTMLInputElement>(null);
  const engine = useRef<MapEngine | null>(null);
  const [engineReady, setEngineReady] = useState(false);
  const dark = useMedia("(prefers-color-scheme: dark)");
  const phone = useMedia("(max-width: 760px)");

  const colors = useMemo(() => {
    const inks = dark ? INKS.dark : INKS.light;
    const topics = [...new Set(state.pieces.map((p) => p.topic))];
    return new Map(topics.map((t, i) => [t, inks[i % inks.length]]));
  }, [state.pieces, dark]);

  const fresh = useMemo(() => {
    const seen = new Set(visit.seen);
    return new Set(
      state.pieces
        .filter((p) => p.sources[0].sharedBy !== name && !seen.has(p.id) && p.createdAt > visit.since)
        .map((p) => p.id),
    );
  }, [state.pieces, visit.seen, visit.since, name]);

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
  const linksRef = useRef(state.links);
  linksRef.current = state.links;

  const openPiece = useCallback(
    (id: string, fly = true) => {
      const from = openRef.current;
      if (from?.type === "piece" && from.id !== id && linksRef.current.some((l) => (l.a === id && l.b === from.id) || (l.b === id && l.a === from.id)))
        track("traverse");
      setOpen({ type: "piece", id });
      visit.markSeen([id]);
      if (fly) requestAnimationFrame(() => engine.current?.flyTo(id));
    },
    [visit.markSeen], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const onTap = useCallback(
    (hit: Hit) => {
      setTip(null);
      if (!hit) setOpen(null);
      else if (hit.type === "node") openPiece(hit.id, matchMedia("(max-width: 760px)").matches);
      else if (hit.type === "link") setOpen({ type: "link", id: hit.id });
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

  useEffect(() => {
    const e = engine.current;
    if (!e || !engineReady) return;
    e.inset = phone
      ? { left: 0, right: 0, top: 70, bottom: open ? Math.round(innerHeight * 0.52) : 130 }
      : { left: 215, right: open ? 390 : 0, top: 80, bottom: 30 };
  }, [phone, open, engineReady]);
  useEffect(() => {
    if (ready && engineReady) engine.current?.setData(state.pieces, state.links, colors);
  }, [state, colors, ready, engineReady]);
  useEffect(() => {
    engine.current?.setView({
      selected: open?.type === "piece" ? open.id : null,
      selectedLink: open?.type === "link" ? open.id : null,
      fresh,
    });
  }, [open, fresh, engineReady]);

  /* ----- people and changes ----- */

  const me = useCallback(
    () =>
      name
        ? Promise.resolve(name)
        : new Promise<string | null>((resolve) =>
            setAskName(() => (n: string | null) => {
              setAskName(null);
              if (n) setName(n);
              resolve(n);
            }),
          ),
    [name, setName],
  );

  const run: Run = async (op) => {
    const patch = await map.run(op);
    if (op.type === "setLink" || op.type === "removeLink") track("link_edit");
    if (patch.focus) openPiece(patch.focus);
    return patch;
  };

  const shared = (patch: Patch, by: string) => {
    if (by !== name) setName(by);
    track("share");
    setDialog(null);
    setClip(null);
    const n = patch.links.length;
    setToast({
      key: Date.now(),
      text:
        patch.outcome === "merged"
          ? "Already on the map, so it was added as another source."
          : n
            ? `On the map, with ${n} ${n === 1 ? "connection" : "connections"}.`
            : "On the map. Nothing related yet.",
    });
    if (patch.focus) openPiece(patch.focus);
  };

  /* ----- followed topics ----- */

  const known = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!ready) return;
    const before = known.current;
    known.current = new Set(state.pieces.map((p) => p.id));
    if (!before) return;
    const landed = state.pieces.find((p) => !before.has(p.id) && follows.includes(p.topic) && p.sources[0].sharedBy !== name);
    if (!landed) return;
    const text = `New in ${landed.topic}: ${landed.title}`;
    setToast({ key: Date.now(), text, pieceId: landed.id });
    if (document.visibilityState === "hidden" && "Notification" in window && Notification.permission === "granted") {
      try {
        new Notification(`New in ${landed.topic}`, { body: landed.title });
      } catch {
        /* some phones only allow these from a service worker */
      }
    }
  }, [state.pieces, ready, follows, name]);

  const toggleFollow = (topic: string) => {
    const on = follows.includes(topic);
    setFollows(on ? follows.filter((t) => t !== topic) : [...follows, topic]);
    setToast({ key: Date.now(), text: on ? `Stopped following ${topic}.` : `Following ${topic}. You'll hear when something lands while InfDiff is open.` });
    if (!on && "Notification" in window && Notification.permission === "default") void Notification.requestPermission();
  };

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.pieceId ? 12_000 : 6000);
    return () => clearTimeout(t);
  }, [toast]);

  /* ----- arriving, and keyboard ----- */

  const counted = useRef(false);
  useEffect(() => {
    if (!ready || counted.current) return;
    counted.current = true;
    const q = new URLSearchParams(location.search);
    const url = q.get("clip");
    if (url) {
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
        setOpen(null);
        setQuery("");
        searchBox.current?.blur();
      } else if (!typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (e.key === "/") {
          e.preventDefault();
          searchBox.current?.focus();
        } else if (e.key === "s" && ready) setDialog("share");
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [ready]);

  const nextNew = () => {
    const list = state.pieces.filter((p) => fresh.has(p.id) && p.id !== open?.id);
    const next = list[0];
    if (next) openPiece(next.id);
  };

  const results = useMemo(() => matchPieces(state.pieces, query).slice(0, 8), [state.pieces, query]);
  const pick = (id: string) => {
    setQuery("");
    setSearching(false);
    searchBox.current?.blur();
    openPiece(id);
  };

  const piece = open?.type === "piece" ? state.pieces.find((p) => p.id === open.id) : undefined;
  const link = open?.type === "link" ? state.links.find((l) => l.id === open.id) : undefined;
  const tipLink = tip && state.links.find((l) => l.id === tip.id);
  const common = { state, colors, run, me, name, onClose: () => setOpen(null) };
  const showResults = searching && query.trim().length > 0;

  return (
    <main className={piece || link ? "app has-panel" : "app"}>
      <canvas ref={canvas} className="map" tabIndex={0} role="application"
        aria-label={`Knowledge map with ${state.pieces.length} pieces. Arrow keys move, plus and minus zoom. Use search to open a piece.`} />

      <header className="bar">
        <h1>InfDiff</h1>
        <div className="search">
          <Icon name="search" />
          <input ref={searchBox} type="search" value={query} placeholder={phone ? "Search" : "Search the map"} aria-label="Search the map" role="combobox"
            aria-expanded={showResults} aria-controls="results" aria-activedescendant={showResults && results[cursor] ? `r-${results[cursor].id}` : undefined}
            onFocus={() => setSearching(true)} onBlur={() => setTimeout(() => setSearching(false), 150)}
            onChange={(e) => { setQuery(e.target.value); setCursor(0); }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                setCursor((c) => Math.max(0, Math.min(results.length - 1, c + (e.key === "ArrowDown" ? 1 : -1))));
              } else if (e.key === "Enter" && results[cursor]) pick(results[cursor].id);
            }} />
          {showResults && (
            <ul id="results" role="listbox">
              {results.map((p, i) => (
                <li key={p.id} id={`r-${p.id}`} role="option" aria-selected={i === cursor} onPointerDown={(e) => { e.preventDefault(); pick(p.id); }}>
                  <i style={{ background: colors.get(p.topic) }} />
                  <span>{p.title}<small>{p.topic}, shared by {p.sources[0].sharedBy}</small></span>
                </li>
              ))}
              {!results.length && <li className="meta">Nothing on the map matches “{query}”.</li>}
            </ul>
          )}
        </div>
        <div className="actions">
          {fresh.size > 0 && <button className="button new" onClick={nextNew}>{fresh.size} new</button>}
          <button className="icon" onClick={() => { setDialog("board"); track("leaderboard"); }} aria-label="Leaderboard" title="Leaderboard"><Icon name="trophy" /></button>
          <button className="icon" onClick={() => setDialog("settings")} aria-label="Settings" title="Settings"><Icon name="gear" /></button>
          <button className="button primary" disabled={!ready} onClick={() => setDialog("share")}><Icon name="plus" /><span>Share</span></button>
        </div>
      </header>

      {topics.length > 0 && (
        <nav className="topics" aria-label="Topics">
          {topics.map((t) => (
            <div key={t.topic}>
              <button className="jump" onClick={() => { setOpen(null); requestAnimationFrame(() => engine.current?.flyToTopic(t.topic)); }}>
                <i style={{ background: t.color }} />
                <span>{t.topic}</span>
                <small>{t.count}</small>
                {t.fresh > 0 && <b aria-label={`${t.fresh} new`}>{t.fresh}</b>}
              </button>
              <button className="follow" aria-pressed={follows.includes(t.topic)} aria-label={`Follow ${t.topic}`} title={follows.includes(t.topic) ? "Following" : "Follow"} onClick={() => toggleFollow(t.topic)}>
                <Icon name="bell" filled={follows.includes(t.topic)} />
              </button>
            </div>
          ))}
        </nav>
      )}

      <div className="corner">
        <ul className="key" aria-label="Line styles">
          <li><LinkMark link={{ strength: 3, kind: "Shared topic" }} />Strong</li>
          <li><LinkMark link={{ strength: 2, kind: "Shared topic" }} />Medium</li>
          <li><LinkMark link={{ strength: 1, kind: "Shared topic" }} />Weak, shown when selected</li>
          <li><LinkMark link={{ strength: 3, kind: "Opposing view" }} />Opposing view</li>
        </ul>
        {mode === "demo" && ready && <p className="demo">Demo map, saved only in this browser</p>}
      </div>

      <div className="overview">
        <canvas ref={mini} aria-hidden />
        <div className="zoom">
          <button className="icon" onClick={() => engine.current?.zoomBy(1.4)} aria-label="Zoom in"><Icon name="plus" /></button>
          <button className="icon" onClick={() => engine.current?.zoomBy(1 / 1.4)} aria-label="Zoom out"><Icon name="minus" /></button>
          <button className="icon" onClick={() => engine.current?.fit()} aria-label="Show the whole map"><Icon name="fit" /></button>
        </div>
      </div>

      {tip && tipLink && (
        <div className="tip" style={{ left: Math.min(tip.x, (canvas.current?.clientWidth ?? 9999) - 260), top: tip.y + 16 }}>
          <b>{tipLink.kind}</b>
          {tipLink.label}
        </div>
      )}

      {piece && <PiecePanel key={piece.id} piece={piece} {...common} onOpen={openPiece} onOpenLink={(id) => setOpen({ type: "link", id })} />}
      {link && <LinkPanel key={link.id} link={link} {...common} onOpen={openPiece} />}

      {ready && !state.pieces.length && (
        <div className="center">
          <h2>Nothing on the map yet</h2>
          <p>Share the first link. Each one after that finds its own place next to what it relates to.</p>
          <button className="button primary big" onClick={() => setDialog("share")}>Share a piece</button>
        </div>
      )}
      {status === "error" && (
        <div className="center" role="alert">
          <h2>The map didn't load</h2>
          <p>{map.problem}</p>
          <button className="button primary big" onClick={() => void map.refresh()}>Try again</button>
        </div>
      )}
      {status === "locked" && <Lock onUnlock={map.unlock} />}

      <div className="toasts" role="status">
        {toast && (
          <div className="toast" key={toast.key}>
            <span>{toast.text}</span>
            {toast.pieceId && <button className="text" onClick={() => { openPiece(toast.pieceId!); setToast(null); }}>Open</button>}
          </div>
        )}
      </div>

      {dialog === "share" && ready && (
        <ShareDialog clip={clip} name={name} claude={map.claude && mode === "shared"} onShare={(d: Draft) => map.share(d)} onDone={shared} onClose={() => { setDialog(null); setClip(null); }} />
      )}
      {dialog === "board" && <Leaderboard state={state} name={name} onClose={() => setDialog(null)} />}
      {dialog === "settings" && (
        <Settings name={name} setName={setName} mode={mode} claude={map.claude} stats={map.stats} onReplace={(k) => { setOpen(null); map.replaceDemo(k); }} onClose={() => setDialog(null)} />
      )}
      {askName && <NameDialog onDone={askName} />}
    </main>
  );
}

function Lock({ onUnlock }: { onUnlock(code: string): Promise<void> }) {
  const [code, setCode] = useState("");
  const [tried, setTried] = useState(false);
  return (
    <form className="center form" onSubmit={async (e) => { e.preventDefault(); await onUnlock(code); setTried(true); }}>
      <h2>Open your team's map</h2>
      <label>Team passcode<input autoFocus type="password" value={code} onChange={(e) => { setCode(e.target.value); setTried(false); }} required /></label>
      {tried && <p className="error" role="alert">That passcode isn't right.</p>}
      <button className="button primary big">Open the map</button>
    </form>
  );
}
