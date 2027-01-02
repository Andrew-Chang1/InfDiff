"use client";
import { useMemo, useRef, useState, type FormEvent } from "react";
import { ago, useDraft } from "@/lib/client";
import { linkId, UNSORTED } from "@/lib/core";
import { search } from "@/lib/search";
import { LINK_KINDS, type Link, type LinkKind, type MapState, type Op, type Piece, type Space, type Strength, type Todo } from "@/lib/types";
import { Icon, LinkMark, Pick, STRENGTH_NAME } from "./bits";

export type Run = (op: Exclude<Op, { type: "add" }>) => Promise<unknown>;
/** Resolves a name first, asking for one if needed. */
export type Me = () => Promise<string | null>;

interface Common {
  state: MapState;
  colors: Map<string, string>;
  run: Run;
  me: Me;
  name: string;
  onClose(): void;
  /** True on someone's own map, where there are no teammates to address. */
  personal: boolean;
}

export function PiecePanel({
  piece, state, colors, run, me, name, personal, onClose, onOpen, onOpenLink, others, people, justAdded, onCopy,
}: Common & { piece: Piece; onOpen(id: string): void; onOpenLink(id: string): void; others: { space: Space; has: boolean }[]; people: string[]; justAdded: boolean; onCopy(to: Space): Promise<void> | void }) {
  const [editing, setEditing] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [copying, setCopying] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState("");
  const byId = useMemo(() => new Map(state.pieces.map((p) => [p.id, p])), [state.pieces]);
  const linked = state.links
    .filter((l) => l.a === piece.id || l.b === piece.id)
    .map((l) => ({ link: l, other: byId.get(l.a === piece.id ? l.b : l.a) }))
    .filter((x): x is { link: Link; other: Piece } => !!x.other)
    .sort((a, b) => b.link.strength - a.link.strength);
  const notes = piece.sources.filter((s) => s.note);
  const voted = piece.useful.some((u) => u.by === name);
  const mine = piece.sources[0]?.sharedBy === name;
  const main = piece.sources[0];
  const openTodos = (piece.todos ?? []).filter((t) => !t.done).length;

  const act = async (make: (by: string) => Parameters<Run>[0]) => {
    setError("");
    const by = await me();
    if (!by) return false;
    try {
      await run(make(by));
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  };

  return (
    <aside className="panel" aria-label="Piece details">
      <div className="panel-top">
        <span className="topic" style={{ color: colors.get(piece.topic) }}>{piece.topic}</span>
        <button className="icon" onClick={onClose} aria-label="Close details"><Icon name="close" /></button>
      </div>
      {editing ? (
        <EditPiece piece={piece} personal={personal} topics={[...colors.keys()]} name={name} onCancel={() => setEditing(false)}
          onSave={async (v) => {
            const ok = await act((by) => ({ type: "editPiece", pieceId: piece.id, by, ...v }));
            if (ok) setEditing(false);
            return ok;
          }} />
      ) : (
        <>
          <h2 tabIndex={-1}>{piece.title}</h2>
          <p className="meta">{personal ? "Added" : `Shared by ${main.sharedBy},`} {ago(piece.createdAt)}</p>
          {openTodos > 0 && <button className="text to-todos" onClick={() => document.getElementById("todos")?.scrollIntoView({ block: "start" })}>{openTodos} open to-{openTodos === 1 ? "do" : "dos"}</button>}
          <Filing topic={piece.topic} options={[...colors.keys()]} fresh={justAdded} onPick={(topic) => act((by) => ({ type: "editPiece", pieceId: piece.id, by, topic }))} />
          {main.url && (
            <a className="button primary open" href={main.url} target="_blank" rel="noopener noreferrer">Read on {main.site || "the web"}</a>
          )}
          {piece.summary && <p className="summary">{piece.summary}</p>}
          {notes.length > 0 && (
            <section>
              <h3>{personal ? "My notes" : "Why this matters"}</h3>
              {notes.map((s) => (
                <blockquote key={s.id} style={{ borderColor: colors.get(piece.topic) }}>
                  {s.note}
                  {!personal && <cite>{s.sharedBy}</cite>}
                </blockquote>
              ))}
            </section>
          )}
          <div className="row">
            <button className="button" aria-expanded={copying} onClick={() => setCopying(!copying)}>Copy to a space</button>
            {!mine && !personal && <button className="button" aria-pressed={voted}
              onClick={() => act((by) => ({ type: "useful", pieceId: piece.id, by }))}>
              {voted ? "Marked useful" : "Mark as useful"}
            </button>}
            {piece.useful.length > 0 && <span className="meta">Useful to {piece.useful.map((u) => u.by).join(", ")}</span>}
          </div>
          {copying && (
            <ul className="list pick">
              {others.map(({ space, has }) => (
                <li key={space.id}>
                  <button onClick={async () => {
                    setError("");
                    try { await onCopy(space); setCopying(false); } catch (e) { setError((e as Error).message); }
                  }}>
                    {space.name}
                    <small>{has ? "Already there, open it" : space.kind === "private" ? "Only you" : "Review, then share"}</small>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <Todos id={piece.id} todos={piece.todos ?? []} people={people} name={name} personal={personal}
            onAdd={(text, to) => act((by) => ({ type: "addTodo", pieceId: piece.id, by, text, to }))}
            onSet={(todoId, change) => act((by) => ({ type: "setTodo", pieceId: piece.id, todoId, by, ...change }))}
            onRemove={(todoId) => act((by) => ({ type: "removeTodo", pieceId: piece.id, todoId, by }))} />
          {error && <p className="error" role="alert">{error}</p>}
        </>
      )}

      {piece.sources.length > 1 && (
        <section>
          <h3>{piece.sources.length} sources on this</h3>
          <ul className="list">
            {piece.sources.map((s, i) => (
              <li key={s.id} className="source">
                <div>
                  {s.url ? <a href={s.url} target="_blank" rel="noopener noreferrer">{s.title}</a> : <span>{s.title}</span>}
                  <small>{[s.site, personal ? "" : s.sharedBy].filter(Boolean).join(", ")}</small>
                </div>
                {i > 0 && (
                  <button className="text" title="Not the same story? Give it its own place on the map"
                    onClick={() => act((by) => ({ type: "splitSource", pieceId: piece.id, sourceId: s.id, by }))}>
                    Separate
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h3>Connected pieces</h3>
        {linked.length === 0 && <p className="meta">Nothing connected yet.</p>}
        <ul className="list">
          {linked.map(({ link, other }) => (
            <li key={link.id} className="linked">
              <button className="why" onClick={() => onOpenLink(link.id)} aria-label={`Edit connection: ${link.label}`}>
                <LinkMark link={link} />
                <span>{link.label}</span>
              </button>
              <button className="to" onClick={() => onOpen(other.id)}>
                <i style={{ background: colors.get(other.topic) }} />
                {other.title}
              </button>
            </li>
          ))}
        </ul>
        {connecting ? (
          <Connect piece={piece} state={state} onCancel={() => setConnecting(false)}
            onSave={async (v) => (await act((by) => ({ type: "setLink", a: piece.id, by, ...v }))) && setConnecting(false)} />
        ) : (
          <button className="text" onClick={() => setConnecting(true)}>Connect to another piece</button>
        )}
      </section>

      {!editing && (
        <footer className="row">
          <button className="text" onClick={() => setEditing(true)}>Edit title, topic{mine ? " or note" : ""}</button>
          {removing ? (
            <>
              <button className="text danger" onClick={async () => (await act((by) => ({ type: "removePiece", pieceId: piece.id, by }))) && onClose()}>
                {personal ? "Remove from this space" : "Remove for everyone"}
              </button>
              <button className="text" onClick={() => setRemoving(false)}>Keep it</button>
            </>
          ) : (
            <button className="text" onClick={() => setRemoving(true)}>Remove</button>
          )}
        </footer>
      )}
    </aside>
  );
}

/** Says where a new piece was filed, and lets people put that right. */
function Filing({ topic, options, fresh, onPick }: { topic: string; options: string[]; fresh: boolean; onPick(t: string): void }) {
  const unsure = topic === UNSORTED;
  const [picking, setPicking] = useState(false);
  if (!unsure && !fresh) return null;
  return (
    <div className="filing">
      {unsure || picking ? (
        <>
          <p>{unsure ? "We couldn't tell which topic this belongs to." : "Which topic fits better?"}</p>
          <Pick value="" options={options.filter((t) => t !== UNSORTED && t !== topic)} label="Topic" prompt="Choose a topic…" other="New topic…" hint="Name a new topic" onChange={(t) => { setPicking(false); onPick(t); }} />
        </>
      ) : (
        <p>Filed under <b>{topic}</b>. <button className="text" onClick={() => setPicking(true)}>Change</button></p>
      )}
    </div>
  );
}

const WHO = { prompt: "Assign to…", other: "Someone else…", hint: "Their name" };

function Todos({ id, todos, people, name, personal, onAdd, onSet, onRemove }: {
  id: string; todos: Todo[]; people: string[]; name: string; personal: boolean;
  onAdd(text: string, to: string): Promise<boolean>; onSet(id: string, change: { done?: boolean; to?: string }): void; onRemove(id: string): Promise<boolean>;
}) {
  const [text, setText, clearText] = useDraft(`todo:${id}`, "");
  const [to, setTo] = useState(name);
  const head = useRef<HTMLHeadingElement>(null);
  const done = todos.filter((t) => t.done).length;
  return (
    <section className="todos" aria-label="To-do list">
      <h3 id="todos" ref={head} tabIndex={-1}>To-do{todos.length > 0 && <small>{done} of {todos.length} done</small>}</h3>
      {todos.length > 0 && (
        <ul>
          {todos.map((t) => (
            <li key={t.id} className={t.done ? "done" : undefined}>
              <label><input type="checkbox" checked={t.done} onChange={(e) => onSet(t.id, { done: e.target.checked })} /><span>{t.text}</span></label>
              {!personal && (t.done ? <small>{t.to}</small> : <Pick quiet value={t.to} options={people} label={`Assigned to, for: ${t.text}`} {...WHO} onChange={(n) => n !== t.to && onSet(t.id, { to: n })} />)}
              <button className="icon" onClick={async () => { if (await onRemove(t.id)) head.current?.focus({ preventScroll: true }); }} aria-label={`Remove to-do: ${t.text}`} title="Remove"><Icon name="close" /></button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={async (e) => { e.preventDefault(); if (await onAdd(text, personal ? "You" : to)) clearText(); }}>
        <input aria-label="New to-do" placeholder="Add a to-do" value={text} onChange={(e) => setText(e.target.value)} required maxLength={200} />
        {!personal && <Pick value={to} options={people} label="Assign to" {...WHO} onChange={setTo} />}
        <button className="button" disabled={!text.trim()}>Add</button>
      </form>
    </section>
  );
}

function EditPiece({ piece, personal, topics, name, onSave, onCancel }: {
  piece: Piece; personal: boolean; topics: string[]; name: string; onCancel(): void;
  onSave(v: { title: string; topic: string; note?: string }): Promise<boolean>;
}) {
  const own = piece.sources.find((s) => s.sharedBy === name);
  const [title, setTitle, clearTitle] = useDraft(`edit:${piece.id}:title`, piece.title);
  const [topic, setTopic, clearTopic] = useDraft(`edit:${piece.id}:topic`, piece.topic);
  const [note, setNote, clearNote] = useDraft(`edit:${piece.id}:note`, own?.note ?? "");
  const clear = () => { clearTitle(); clearTopic(); clearNote(); };
  return (
    <form className="form" onSubmit={async (e) => { e.preventDefault(); if (await onSave({ title, topic, ...(own ? { note } : {}) })) clear(); }}>
      <label>Title<textarea autoFocus rows={2} value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={240} /></label>
      <label>Topic<input list="topics" value={topic} onChange={(e) => setTopic(e.target.value)} required maxLength={40} /></label>
      <datalist id="topics">{topics.map((t) => <option key={t} value={t} />)}</datalist>
      {own && <label>{personal ? "My note" : "Why this matters"}<textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={600} /></label>}
      <div className="row">
        <button className="button primary">Save</button>
        <button type="button" className="button" onClick={() => { clear(); onCancel(); }}>Cancel</button>
      </div>
    </form>
  );
}

function StrengthPicker({ value, onChange }: { value: Strength; onChange(s: Strength): void }) {
  return (
    <fieldset className="strength">
      <legend>Strength</legend>
      {([3, 2, 1] as Strength[]).map((s) => (
        <label key={s}>
          <input type="radio" name="strength" checked={value === s} onChange={() => onChange(s)} />
          <LinkMark link={{ strength: s, kind: "Shared topic" }} />
          {STRENGTH_NAME[s]}
        </label>
      ))}
    </fieldset>
  );
}
const KindPicker = ({ value, onChange }: { value: LinkKind; onChange(k: LinkKind): void }) => (
  <label>
    Type
    <select value={value} onChange={(e) => onChange(e.target.value as LinkKind)}>
      {LINK_KINDS.map((k) => <option key={k}>{k}</option>)}
    </select>
  </label>
);

type LinkValues = { b: string; strength: Strength; kind: LinkKind; label: string };

function Connect({ piece, state, onSave, onCancel }: { piece: Piece; state: MapState; onSave(v: LinkValues): void; onCancel(): void }) {
  const [q, setQ] = useState("");
  const [to, setTo] = useState<Piece | null>(null);
  const [strength, setStrength] = useState<Strength>(2);
  const [kind, setKind] = useState<LinkKind>("Shared topic");
  const [label, setLabel] = useState("");
  const have = new Set(state.links.map((l) => l.id));
  const free = state.pieces.filter((p) => p.id !== piece.id && !have.has(linkId(p.id, piece.id)));
  const found = q ? Object.values(search(free, q)).flat().map((f) => f.piece) : [...free].reverse();
  if (!to)
    return (
      <div className="form">
        <label>Find the other piece<input autoFocus type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Title, topic or person" /></label>
        <ul className="list pick">
          {found.slice(0, 6).map((p) => <li key={p.id}><button onClick={() => setTo(p)}>{p.title}</button></li>)}
          {!found.length && <li className="meta">No pieces match.</li>}
        </ul>
        <button className="text" onClick={onCancel}>Cancel</button>
      </div>
    );
  return (
    <form className="form" onSubmit={(e) => { e.preventDefault(); onSave({ b: to.id, strength, kind, label }); }}>
      <p className="meta">Connecting to “{to.title}”</p>
      <label>Why do they connect?<input autoFocus value={label} onChange={(e) => setLabel(e.target.value)} required maxLength={140} /></label>
      <KindPicker value={kind} onChange={setKind} />
      <StrengthPicker value={strength} onChange={setStrength} />
      <div className="row">
        <button className="button primary">Connect</button>
        <button type="button" className="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

export function LinkPanel({ link, state, colors, run, me, onClose, onOpen }: Common & { link: Link; onOpen(id: string): void }) {
  const [label, setLabel] = useState(link.label);
  const [kind, setKind] = useState(link.kind);
  const [strength, setStrength] = useState(link.strength);
  const [note, setNote] = useState("");
  const ends = [link.a, link.b].map((id) => state.pieces.find((p) => p.id === id)).filter((p): p is Piece => !!p);
  const changed = label !== link.label || kind !== link.kind || strength !== link.strength;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const by = await me();
    if (!by) return;
    try {
      await run({ type: "setLink", a: link.a, b: link.b, by, strength, kind, label });
      setNote("Connection saved.");
    } catch (err) {
      setNote((err as Error).message);
    }
  };
  return (
    <aside className="panel" aria-label="Connection details">
      <div className="panel-top">
        <span className="topic">{link.kind}</span>
        <button className="icon" onClick={onClose} aria-label="Close details"><Icon name="close" /></button>
      </div>
      <h2 tabIndex={-1}>{link.label}</h2>
      <p className="meta">
        {link.by === "auto" ? "Connected automatically" : `Connected by ${link.by}`}
        {link.editedBy ? `, adjusted by ${link.editedBy}` : ""}
      </p>
      <ul className="list">
        {ends.map((p) => (
          <li key={p.id} className="linked">
            <button className="to" onClick={() => onOpen(p.id)}><i style={{ background: colors.get(p.topic) }} />{p.title}</button>
          </li>
        ))}
      </ul>
      <form className="form" onSubmit={submit}>
        <h3>Adjust this connection</h3>
        <label>Why they connect<input value={label} onChange={(e) => setLabel(e.target.value)} required maxLength={140} /></label>
        <KindPicker value={kind} onChange={setKind} />
        <StrengthPicker value={strength} onChange={setStrength} />
        <div className="row">
          <button className="button primary" disabled={!changed}>Save</button>
          <button type="button" className="text danger" onClick={async () => {
            const by = await me();
            if (!by) return;
            try {
              await run({ type: "removeLink", linkId: link.id, by });
              onClose();
            } catch (err) {
              setNote((err as Error).message);
            }
          }}>Remove connection</button>
        </div>
        {note && <p className="meta" role="status">{note}</p>}
      </form>
    </aside>
  );
}
