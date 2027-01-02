"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { ApiError, readPage } from "@/lib/client";
import { EVENTS } from "@/lib/events";
import { DAILY_SHARE_CAP, leaderboard, POINTS } from "@/lib/leaderboard";
import type { Draft, MapState, Patch, Space } from "@/lib/types";
import { Dialog } from "./bits";

export interface Clip { url: string; title: string; note: string }

export function ShareDialog({ clip, spaces, start, name, claude, onShare, onDone, onClose }: {
  clip: Clip | null; spaces: Space[]; start: string; name: string; claude: boolean;
  onShare(d: Draft, to: string): Promise<Patch>; onDone(p: Patch, by: string, to: string): void; onClose(): void;
}) {
  const [url, setUrl] = useState(clip?.url ?? "");
  const [to, setTo] = useState(start);
  const space = spaces.find((s) => s.id === to) ?? spaces[0];
  const mine = space.kind === "private";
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
      onDone(await onShare({ url: link || null, ...page, note: note.trim(), by: who }, space.id), by.trim(), space.id);
    } catch (e) {
      setBusy("");
      setError(e instanceof TypeError ? "That doesn't look like a web link. Paste the full address." : (e as Error).message);
    }
  };

  return (
    <Dialog title={mine ? "Add a piece" : "Share a piece"} onClose={onClose}>
      <form className="form" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <label>Space
          <select value={space.id} onChange={(e) => setTo(e.target.value)}>
            {spaces.map((s) => <option key={s.id} value={s.id}>{s.name}{s.kind === "private" ? " (only you)" : ""}</option>)}
          </select>
        </label>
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
        <button className="button primary big" disabled={!!busy}>{busy || (mine ? "Add piece" : "Share piece")}</button>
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

export function Leaderboard({ state, space, name, onClose }: { state: MapState; space: string; name: string; onClose(): void }) {
  const [range, setRange] = useState<(typeof RANGES)[number][0]>("month");
  const days = RANGES.find((r) => r[0] === range)![2];
  const rows = useMemo(() => leaderboard(state, days ? Date.now() - days * 86_400_000 : 0), [state, days]);
  const totals = useMemo(() => new Map(leaderboard(state).map((r) => [r.name, r.score])), [state]);
  return (
    <Dialog title={`Leaderboard: ${space}`} onClose={onClose} wide>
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

export function Settings({ name, setName, mode, claude, stats, found, onReplace, onClose }: {
  name: string; setName(n: string): void; mode: "demo" | "shared"; claude: boolean; stats: Record<string, number>; found: string[];
  onReplace(k: "sample" | "empty"): void; onClose(): void;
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
        <h3>Team spaces</h3>
        <p>
          {mode === "shared"
            ? "Shared. Everyone with the password sees the same pieces."
            : "Only in this browser. Teammates won't see what you add until a shared database is connected."}{" "}
          {claude && mode === "shared" ? "Claude writes the summaries and links." : "Links are found by comparing wording."}
        </p>
        {mode === "demo" && (
          <p className="meta" style={{ overflowWrap: "anywhere" }}>
            {found.length
              ? `This deployment can see ${found.join(", ")}, but not a matching KV_REST_API_URL and KV_REST_API_TOKEN.`
              : "This deployment can't see any database variables. Connect an Upstash Redis database in Vercel, then redeploy."}
          </p>
        )}
        {mode === "demo" && (
          <div className="row">
            {sure ? (
              <>
                <button className="button danger" onClick={() => { onReplace("empty"); onClose(); }}>Clear everything</button>
                <button className="button" onClick={() => setSure(false)}>Keep it</button>
              </>
            ) : (
              <>
                <button className="button" onClick={() => setSure(true)}>Empty the team map</button>
                <button className="button" onClick={() => { onReplace("sample"); onClose(); }}>Restore the sample pieces</button>
              </>
            )}
          </div>
        )}
      </section>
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
