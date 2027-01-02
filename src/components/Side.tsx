"use client";
import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { ago } from "@/lib/client";
import { readCopy } from "@/lib/copies";
import type { Member } from "@/lib/spaces";
import { isBuiltIn, MAX_NAME } from "@/lib/spaces";
import type { MapState, Piece, Space } from "@/lib/types";
import { Dialog, Icon, LinkMark } from "./bits";
import type { Lines } from "./engine";
import { matchPieces } from "./Panels";

/* ----- search ----- */

export function Search({ pieces, colors, personal, box, onPick }: {
  pieces: Piece[]; colors: Map<string, string>; personal: boolean; box: RefObject<HTMLInputElement | null>; onPick(id: string): void;
}) {
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const [active, setActive] = useState(false);
  const results = useMemo(() => matchPieces(pieces, query).slice(0, 8), [pieces, query]);
  const show = active && query.trim().length > 0;
  const pick = (id: string) => {
    setQuery("");
    setActive(false);
    box.current?.blur();
    onPick(id);
  };
  return (
    <div className="search">
      <Icon name="search" />
      <input ref={box} type="search" value={query} placeholder="Search this space" aria-label="Search this space" role="combobox"
        aria-expanded={show} aria-controls="results" aria-activedescendant={show && results[cursor] ? `r-${results[cursor].id}` : undefined}
        onFocus={() => setActive(true)} onBlur={() => setTimeout(() => setActive(false), 150)}
        onChange={(e) => { setQuery(e.target.value); setCursor(0); setActive(true); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setCursor((c) => Math.max(0, Math.min(results.length - 1, c + (e.key === "ArrowDown" ? 1 : -1))));
          } else if (e.key === "Enter" && results[cursor]) pick(results[cursor].id);
          else if (e.key === "Escape") { setQuery(""); box.current?.blur(); }
        }} />
      {show && (
        <ul id="results" role="listbox">
          {results.map((p, i) => (
            <li key={p.id} id={`r-${p.id}`} role="option" aria-selected={i === cursor} onPointerDown={(e) => { e.preventDefault(); pick(p.id); }}>
              <i style={{ background: colors.get(p.topic) }} />
              <span>{p.title}<small>{p.topic}{personal ? "" : `, shared by ${p.sources[0].sharedBy}`}</small></span>
            </li>
          ))}
          {!results.length && <li className="meta">Nothing here matches “{query}”.</li>}
        </ul>
      )}
    </div>
  );
}

/* ----- left: the control panel ----- */

function Area({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="area" open>
      <summary>{title}<Icon name="down" /></summary>
      <div className="area-body">{children}</div>
    </details>
  );
}

export interface Topic { topic: string; color: string; count: number; fresh: number }

export function Topics({ topics, follows, onJump, onFollow }: {
  topics: Topic[]; follows: string[]; onJump(t: string): void; onFollow: ((t: string) => void) | null;
}) {
  return (
    <Area title="Topics">
      {!topics.length && <p className="meta">Topics appear as pieces are added.</p>}
      <nav className="topics" aria-label="Topics">
        {topics.map((t) => (
          <div key={t.topic}>
            <button className="jump" onClick={() => onJump(t.topic)}>
              <i style={{ background: t.color }} />
              <span>{t.topic}</span>
              <small>{t.count}</small>
              {t.fresh > 0 && <b className="count" aria-label={`${t.fresh} new`}>{t.fresh}</b>}
            </button>
            {onFollow && (
              <button className="follow" aria-pressed={follows.includes(t.topic)} aria-label={`Follow ${t.topic}`} title={follows.includes(t.topic) ? "Following" : "Follow"} onClick={() => onFollow(t.topic)}>
                <Icon name="bell" filled={follows.includes(t.topic)} />
              </button>
            )}
          </div>
        ))}
      </nav>
    </Area>
  );
}

const LINE_ROWS = [
  ["strong", "Strong", { strength: 3, kind: "Shared topic" }],
  ["medium", "Medium", { strength: 2, kind: "Shared topic" }],
  ["weak", "Weak", { strength: 1, kind: "Shared topic" }],
  ["opposing", "Opposing view", { strength: 3, kind: "Opposing view" }],
] as const;

export function LineSwitches({ lines, onChange }: { lines: Lines; onChange(l: Lines): void }) {
  return (
    <Area title="Connections">
      {LINE_ROWS.map(([key, label, link]) => (
        <label key={key} className="switch">
          <LinkMark link={link} />
          <span>{label}</span>
          <input type="checkbox" role="switch" checked={lines[key]} onChange={(e) => onChange({ ...lines, [key]: e.target.checked })} />
        </label>
      ))}
      <p className="meta">Opening a piece always shows all of its connections.</p>
    </Area>
  );
}

export function Overview({ mini, onZoom, onFit }: { mini: RefObject<HTMLCanvasElement | null>; onZoom(f: number): void; onFit(): void }) {
  return (
    <Area title="Overview">
      <canvas ref={mini} className="mini" aria-hidden />
      <div className="zoom">
        <button className="icon" onClick={() => onZoom(1 / 1.4)} aria-label="Zoom out"><Icon name="minus" /></button>
        <button className="icon" onClick={() => onZoom(1.4)} aria-label="Zoom in"><Icon name="plus" /></button>
        <button className="button" onClick={onFit}>Show all</button>
      </div>
    </Area>
  );
}

export function SpaceArea({ space, state, demo, onReplace, onRename, onRemove }: {
  space: Space; state: MapState; demo: boolean;
  onReplace(m: MapState): void; onRename(name: string): Promise<void>; onRemove(): Promise<void>;
}) {
  const [step, setStep] = useState<"rename" | "delete" | null>(null);
  const [name, setName] = useState(space.name);
  const [error, setError] = useState("");
  const personal = space.kind === "private";
  const attempt = async (work: () => Promise<void>) => {
    setError("");
    try {
      await work();
      setStep(null);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const n = state.pieces.length;
  return (
    <Area title="This space">
      <p className="meta">
        {personal
          ? "Only you can see it. It's saved in this browser, so clearing the browser's data deletes it."
          : demo
            ? "Demo: saved only in this browser. Teammates won't see it until a shared database is connected."
            : "Everyone with the password can see it and add to it."}
      </p>
      {personal && <Copies space={space} state={state} onReplace={onReplace} />}
      {!isBuiltIn(space.id) && step === null && (
        <div className="row">
          <button className="text" onClick={() => { setName(space.name); setStep("rename"); }}>Rename</button>
          <button className="text" onClick={() => setStep("delete")}>Delete space</button>
        </div>
      )}
      {step === "rename" && (
        <form className="form" onSubmit={(e) => { e.preventDefault(); void attempt(() => onRename(name)); }}>
          <label>Space name<input autoFocus value={name} onChange={(e) => setName(e.target.value)} required maxLength={MAX_NAME} /></label>
          <div className="row"><button className="button primary">Save name</button><button type="button" className="text" onClick={() => setStep(null)}>Cancel</button></div>
        </form>
      )}
      {step === "delete" && (
        <div className="form">
          <p>Delete {space.name}{n ? ` and its ${n} ${n === 1 ? "piece" : "pieces"}` : ""}{personal || demo ? "" : " for everyone"}? This can&apos;t be undone.</p>
          <div className="row"><button className="button danger" onClick={() => void attempt(onRemove)}>Delete space</button><button className="text" onClick={() => setStep(null)}>Keep it</button></div>
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </Area>
  );
}

/** Private spaces have no server copy, so a file is the way to back one up or move it. */
function Copies({ space, state, onReplace }: { space: Space; state: MapState; onReplace(m: MapState): void }) {
  const file = useRef<HTMLInputElement>(null);
  const [incoming, setIncoming] = useState<MapState | null>(null);
  const [message, setMessage] = useState("");
  const download = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(state)], { type: "application/json" }));
    a.download = `infdiff-${space.name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-")}-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  };
  const use = (m: MapState) => {
    try {
      onReplace(m);
      setMessage(`Loaded ${m.pieces.length} ${m.pieces.length === 1 ? "piece" : "pieces"}.`);
    } catch (e) {
      setMessage((e as Error).message);
    }
    setIncoming(null);
  };
  return (
    <>
      {incoming ? (
        <div className="form">
          <p>Replace the {state.pieces.length} here with the {incoming.pieces.length} in this file?</p>
          <div className="row">
            <button className="button danger" onClick={() => use(incoming)}>Replace</button>
            <button className="text" onClick={() => setIncoming(null)}>Keep mine</button>
          </div>
        </div>
      ) : (
        <div className="row">
          <button className="text" disabled={!state.pieces.length} onClick={download}>Download a copy</button>
          <button className="text" onClick={() => file.current?.click()}>Load a copy</button>
        </div>
      )}
      <input ref={file} type="file" accept="application/json,.json" hidden onChange={async (e) => {
        const f = e.target.files?.[0];
        e.target.value = "";
        if (!f) return;
        setMessage("");
        try {
          const m = readCopy(await f.text());
          if (state.pieces.length) setIncoming(m);
          else use(m);
        } catch (err) {
          setMessage((err as Error).message);
        }
      }} />
      {message && <p className="meta" role="status">{message}</p>}
    </>
  );
}

/* ----- bottom: the spaces ----- */

export function Dock({ spaces, active, fresh, onGo, onAdd }: {
  spaces: Space[]; active: string; fresh: Map<string, number>; onGo(id: string): void; onAdd(): void;
}) {
  const tabs = useRef<HTMLDivElement>(null);
  useEffect(() => {
    tabs.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [active, spaces.length]);
  return (
    <div className="dock">
      <div ref={tabs} className="tabs" role="group" aria-label="Spaces">
        {spaces.map((s) => {
          const n = s.id === active ? 0 : fresh.get(s.id) ?? 0;
          return (
            <button key={s.id} aria-pressed={s.id === active} title={s.name} onClick={() => onGo(s.id)}>
              {s.kind === "private" && <Icon name="lock" />}
              <span>{s.name}</span>
              {s.kind === "private" && <span className="hidden">, private</span>}
              {n > 0 && <b className="count" aria-label={`${n} new`}>{n}</b>}
            </button>
          );
        })}
      </div>
      <button className="add-space" onClick={onAdd} aria-label="New space" title="New space"><Icon name="plus" /></button>
    </div>
  );
}

export function SpaceDialog({ onCreate, onClose }: { onCreate(name: string, kind: Space["kind"]): Promise<void>; onClose(): void }) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<Space["kind"]>("team");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Dialog title="New space" onClose={onClose}>
      <form className="form" onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        try {
          await onCreate(name, kind);
        } catch (err) {
          setError((err as Error).message);
          setBusy(false);
        }
      }}>
        <label>Name<input autoFocus value={name} onChange={(e) => setName(e.target.value)} required maxLength={MAX_NAME} placeholder="Customer research" /></label>
        <fieldset className="choice">
          <legend>Who can see it</legend>
          <label><input type="radio" name="kind" checked={kind === "team"} onChange={() => setKind("team")} /><span>The team<small>Everyone can see it and add to it</small></span></label>
          <label><input type="radio" name="kind" checked={kind === "private"} onChange={() => setKind("private")} /><span>Only me<small>Saved in this browser</small></span></label>
        </fieldset>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="button primary big" disabled={busy}>Create space</button>
      </form>
    </Dialog>
  );
}

/* ----- right: people, then what's new ----- */

const initials = (name: string) => name.split(/\s+/).slice(0, 2).map((w) => [...w][0]).join("").toUpperCase();

export function Members({ list, me, picked, onPick, personal }: {
  list: Member[]; me: string; picked: string | null; onPick(name: string | null): void; personal: boolean;
}) {
  return (
    <section className="members" aria-labelledby="members">
      <header><h2 id="members">Members</h2>{!personal && <small>{list.length}</small>}</header>
      {personal ? (
        <p className="meta">Only you. Teammates can&apos;t see this space, but you can copy any piece to a team space.</p>
      ) : (
        <>
          {!list.length && <p className="meta">People show up here once they share, vote or get a to-do.</p>}
          <ul>
            {list.map((m) => (
              <li key={m.name}>
                <button aria-pressed={picked === m.name} disabled={!m.pieces.size} title={m.pieces.size ? `Show ${m.name}'s pieces on the map` : undefined} onClick={() => onPick(picked === m.name ? null : m.name)}>
                  <span className="avatar" aria-hidden>{initials(m.name)}</span>
                  <span className="who">{m.name}{m.name === me ? " (you)" : ""}<small>{m.last ? `Active ${ago(m.last)}` : "Nothing shared yet"}</small></span>
                  <small>{m.pieces.size} {m.pieces.size === 1 ? "piece" : "pieces"}</small>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

const SHOWN = 30;

export function Recent({ pieces, colors, fresh, by, personal, open, onOpen, onNext, onClear }: {
  pieces: Piece[]; colors: Map<string, string>; fresh: Set<string>; by: string | null; personal: boolean; open: string | null;
  onOpen(id: string): void; onNext(): void; onClear(): void;
}) {
  const list = useMemo(
    () => pieces.filter((p) => !by || p.sources.some((s) => s.sharedBy === by)).sort((a, b) => b.createdAt - a.createdAt),
    [pieces, by],
  );
  const news = pieces.filter((p) => fresh.has(p.id)).length;
  return (
    <section className="recent" aria-labelledby="recent">
      <header>
        <h2 id="recent">{by ? `Added by ${by}` : "Recent additions"}</h2>
        {by ? <button className="text" onClick={onClear}>Show all</button> : news > 0 && <button className="button new" onClick={onNext}>{news} new</button>}
      </header>
      {!list.length && <p className="meta">New pieces are listed here, latest first.</p>}
      <ul>
        {list.slice(0, SHOWN).map((p) => (
          <li key={p.id}>
            <button aria-current={open === p.id || undefined} onClick={() => onOpen(p.id)}>
              <i style={{ background: colors.get(p.topic) }} />
              <span>{p.title}<small>{personal ? p.topic : p.sources[0].sharedBy}, {ago(p.createdAt)}</small></span>
              {fresh.has(p.id) && <b className="count">New</b>}
            </button>
          </li>
        ))}
      </ul>
      {list.length > SHOWN && <p className="meta">Showing the latest {SHOWN} of {list.length}. Search finds the rest.</p>}
    </section>
  );
}
