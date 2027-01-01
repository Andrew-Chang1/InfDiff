"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { ApiError, readPage } from "@/lib/client";
import { EVENTS } from "@/lib/events";
import { DAILY_SHARE_CAP, leaderboard, POINTS } from "@/lib/leaderboard";
import type { Draft, MapState, Patch } from "@/lib/types";
import { readCopy } from "@/lib/personal";
import { Dialog } from "./bits";

export type Where = "team" | "mine";

export interface Clip { url: string; title: string; note: string }

export function WherePicker({ value, onChange, badge }: { value: Where; onChange(w: Where): void; badge?: number }) {
  return (
    <div className="segments" role="group" aria-label="Which map">
      <button type="button" aria-pressed={value === "team"} onClick={() => onChange("team")}>Team map{badge ? <b aria-label={`${badge} new`}>{badge}</b> : null}</button>
      <button type="button" aria-pressed={value === "mine"} onClick={() => onChange("mine")}>My map</button>
    </div>
  );
}

export function ShareDialog({ clip, start, name, claude, onShare, onDone, onClose }: {
  clip: Clip | null; start: Where; name: string; claude: boolean;
  onShare(d: Draft, to: Where): Promise<Patch>; onDone(p: Patch, by: string, to: Where): void; onClose(): void;
}) {
  const [url, setUrl] = useState(clip?.url ?? "");
  const [to, setTo] = useState(start);
  const mine = to === "mine";
  const [title, setTitle] = useState(clip && !clip.url ? clip.title : "");
  const [note, setNote] = useState(clip?.note ?? "");
  const [by, setBy] = useState(name);
  const [askTitle, setAskTitle] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const askName = useRef(!name);

  const submit = async () => {
    setError("");
    let link = url.trim();
    if (link && !/^https?:\/\//i.test(link)) link = /^[^\s/]+\.[^\s]+$/.test(link) ? `https://${link}` : "";
    if (url.trim() && !link) return setError("That doesn't look like a web link. Paste the full address.");
    if (!link && !title.trim()) return setError("Paste a link, or give your piece a title.");
    try {
      let page = { title: title.trim(), site: "", text: "" };
      if (link) {
        page.site = new URL(link).hostname.replace(/^www\./, "");
        setBusy("Reading the page…");
        try {
          const got = await readPage(link);
          page = { title: page.title || got.title, site: got.site, text: got.text };
        } catch (e) {
          if (!(e as ApiError).unreadable) throw e;
          page.title ||= clip?.url === url ? clip.title : "";
          if (!page.title) {
            setAskTitle(true);
            setBusy("");
            return setError(`${(e as Error).message} Type its title to share it anyway.`);
          }
        }
        if (!page.title) {
          setAskTitle(true);
          setBusy("");
          return setError("That page has no title. Type one to share it.");
        }
      }
      setBusy(claude && !mine ? "Finding connections…" : "Placing it on the map…");
      const who = mine ? "You" : by.trim();
      onDone(await onShare({ url: link || null, ...page, note: note.trim(), by: who }, to), by.trim(), to);
    } catch (e) {
      setBusy("");
      setError(e instanceof TypeError ? "That doesn't look like a web link. Paste the full address." : (e as Error).message);
    }
  };

  return (
    <Dialog title={mine ? "Add to my map" : "Share with the team"} onClose={onClose}>
      <form className="form" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <WherePicker value={to} onChange={setTo} />
        <label>Link<input autoFocus={!clip} type="text" inputMode="url" autoComplete="off" autoCapitalize="none" spellCheck={false} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" /></label>
        {askTitle || !url.trim() ? (
          <label>{askTitle ? "Title" : "Or, with no link, a title"}<input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={240} /></label>
        ) : null}
        <label>
          {mine ? "My note" : "Why this matters"} <span className="optional">{mine ? "optional, only you see it" : "optional, but it earns points"}</span>
          <textarea autoFocus={!!clip} rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={600} placeholder={mine ? "What do you want to remember?" : "What should the team take from it?"} />
        </label>
        {askName.current && !mine && <label>Your name<input value={by} onChange={(e) => setBy(e.target.value)} required maxLength={40} autoComplete="given-name" /></label>}
        {error && <p className="error" role="alert">{error}</p>}
        <button className="button primary big" disabled={!!busy}>{busy || (mine ? "Add to my map" : "Share")}</button>
      </form>
    </Dialog>
  );
}

export function NameDialog({ onDone }: { onDone(name: string | null): void }) {
  const [v, setV] = useState("");
  return (
    <Dialog title="What's your name?" onClose={() => onDone(null)}>
      <form className="form" onSubmit={(e) => { e.preventDefault(); if (v.trim()) onDone(v.trim()); }}>
        <label>Name your teammates know you by<input autoFocus value={v} onChange={(e) => setV(e.target.value)} required maxLength={40} autoComplete="given-name" /></label>
        <button className="button primary big">Continue</button>
      </form>
    </Dialog>
  );
}

const RANGES = [["week", "This week", 7], ["month", "This month", 30], ["all", "All time", 0]] as const;

export function Leaderboard({ state, name, onClose }: { state: MapState; name: string; onClose(): void }) {
  const [range, setRange] = useState<(typeof RANGES)[number][0]>("month");
  const days = RANGES.find((r) => r[0] === range)![2];
  const rows = useMemo(() => leaderboard(state, days ? Date.now() - days * 86_400_000 : 0), [state, days]);
  const totals = useMemo(() => new Map(leaderboard(state).map((r) => [r.name, r.score])), [state]);
  return (
    <Dialog title="Leaderboard" onClose={onClose} wide>
      <div className="segments" role="group" aria-label="Period">
        {RANGES.map(([id, label]) => <button key={id} aria-pressed={range === id} onClick={() => setRange(id)}>{label}</button>)}
      </div>
      {rows.length ? (
        <div className="scroll">
          <table>
            <thead><tr><th>Name</th><th>Points</th><th>Useful votes</th><th>Sparked</th><th>Notes</th><th>Shared</th>{days > 0 && <th>All-time points</th>}</tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.name} className={r.name === name ? "me" : undefined}>
                  <th scope="row">{r.name}{r.name === name ? " (you)" : ""}</th>
                  <td><b>{r.score}</b></td><td>{r.useful}</td><td>{r.sparked}</td><td>{r.notes}</td><td>{r.shared}</td>
                  {days > 0 && <td>{totals.get(r.name) ?? 0}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="meta">Nobody has shared anything in this period yet.</p>}
      <p className="meta">
        A useful vote from a teammate earns {POINTS.useful} points. When a teammate later shares something strongly linked to your piece,
        you sparked it: {POINTS.sparked} points. A note on why it matters earns {POINTS.note}, and sharing earns {POINTS.share}, for up to {DAILY_SHARE_CAP} pieces a day.
      </p>
    </Dialog>
  );
}

export function Settings({ name, setName, mode, claude, stats, onReplace, personal, onPersonal, onClose }: {
  name: string; setName(n: string): void; mode: "demo" | "shared"; claude: boolean; stats: Record<string, number>;
  onReplace(k: "sample" | "empty"): void; personal: MapState; onPersonal(m: MapState): void; onClose(): void;
}) {
  const clip = useRef<HTMLAnchorElement>(null);
  const [draft, setDraft] = useState(name);
  const [sure, setSure] = useState(false);
  useEffect(() => {
    // React strips javascript: links, and a bookmarklet has to be one.
    const code = `(()=>{const e=encodeURIComponent,s=String(getSelection()).slice(0,500);open(${JSON.stringify(location.origin)}+"/?clip="+e(location.href)+"&title="+e(document.title)+"&note="+e(s),"_blank","width=520,height=720")})()`;
    clip.current?.setAttribute("href", `javascript:${encodeURIComponent(code)}`);
  }, []);
  return (
    <Dialog title="Settings" onClose={onClose}>
      <form className="form" onSubmit={(e) => { e.preventDefault(); setName(draft.trim()); onClose(); }}>
        <label>Your name<input value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={40} /></label>
        <button className="button" disabled={!draft.trim() || draft.trim() === name}>Save name</button>
      </form>
      <section>
        <h3>Share from any page</h3>
        <p>Drag this button to your bookmarks bar. Click it on any page to share that page here. Text you've selected becomes the note.</p>
        <a ref={clip} className="button clip" onClick={(e) => e.preventDefault()}>Share to InfDiff</a>
      </section>
      <section>
        <h3>Team map</h3>
        <p>
          {mode === "shared"
            ? "On your team's shared map. Everyone with the password sees the same pieces."
            : "Only in this browser. Teammates won't see what you add until a shared database is connected."}{" "}
          {claude && mode === "shared" ? "Claude writes the summaries and links." : "Links are found by comparing wording."}
        </p>
        {mode === "demo" && (
          <div className="row">
            {sure ? (
              <>
                <button className="button danger" onClick={() => { onReplace("empty"); onClose(); }}>Clear everything</button>
                <button className="button" onClick={() => setSure(false)}>Keep it</button>
              </>
            ) : (
              <>
                <button className="button" onClick={() => setSure(true)}>Start with an empty map</button>
                <button className="button" onClick={() => { onReplace("sample"); onClose(); }}>Restore the sample map</button>
              </>
            )}
          </div>
        )}
      </section>
      <MyMap state={personal} onReplace={onPersonal} />
      <form method="post" action="/api/logout"><button className="button">Log out</button></form>
      {mode === "shared" && (
        <section>
          <h3>Pilot numbers</h3>
          <dl className="stats">
            {Object.entries(EVENTS).map(([k, label]) => <div key={k}><dt>{label}</dt><dd>{stats[k] ?? 0}</dd></div>)}
          </dl>
        </section>
      )}
    </Dialog>
  );
}

function MyMap({ state, onReplace }: { state: MapState; onReplace(m: MapState): void }) {
  const file = useRef<HTMLInputElement>(null);
  const [incoming, setIncoming] = useState<MapState | null>(null);
  const [message, setMessage] = useState("");
  const download = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(state)], { type: "application/json" }));
    a.download = `my-infdiff-map-${new Date().toISOString().slice(0, 10)}.json`;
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
    <section>
      <h3>My map</h3>
      <p>Saved only in this browser, and your teammates can't see it. Anyone who uses this browser can open it, and clearing its data deletes it. Download a copy to back it up or move it to another device.</p>
      {incoming ? (
        <>
          <p>Replace the {state.pieces.length} on your map with the {incoming.pieces.length} in this file?</p>
          <div className="row">
            <button className="button danger" onClick={() => use(incoming)}>Replace my map</button>
            <button className="button" onClick={() => setIncoming(null)}>Keep my map</button>
          </div>
        </>
      ) : (
        <div className="row">
          <button className="button" disabled={!state.pieces.length} onClick={download}>Download a copy</button>
          <button className="button" onClick={() => file.current?.click()}>Load a copy</button>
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
    </section>
  );
}
