"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { type ApiError, forgetDrafts, readPage, useDraft } from "@/lib/client";
import { EVENTS } from "@/lib/events";
import { DAILY_SHARE_CAP, leaderboard, POINTS } from "@/lib/leaderboard";
import type { Draft, MapState, Patch, Space } from "@/lib/types";
import { Dialog } from "./bits";

export interface Clip { url: string; title: string; note: string }

/** Works out whether the box holds a web address or an idea. */
export function readBox(text: string): { url: string | null; title: string; help: string } {
  const t = text.trim();
  const found = t.match(/https?:\/\/\S+/i)?.[0].replace(/[),.;]+$/, "") ?? (/^(www\.\S+\.\S+|[^\s/@]+\.[a-z]{2,}\/\S*)$/i.test(t) ? `https://${t}` : null);
  let host = "";
  try {
    host = found ? new URL(found).hostname.replace(/^www\./, "") : "";
  } catch { /* not an address after all */ }
  if (found && host) return { url: found, title: "", help: `Link to ${host}. We'll fetch its title.${t.replace(/^https?:\/\//i, "") === found.replace(/^https?:\/\//i, "") ? "" : " The other text is left out."}` };
  if (!t) return { url: null, title: "", help: "For a link, we'll fetch the title for you." };
  return { url: null, title: t, help: /^\S+\.[a-z]{2,}$/i.test(t) ? "This will be the title. For a web page, paste its full address." : "This will be the title." };
}

export function ShareDialog({ clip, spaces, start, name, claude, onShare, onDone, onClose }: {
  clip: Clip | null; spaces: Space[]; start: string; name: string; claude: boolean;
  onShare(d: Draft, to: string): Promise<Patch>; onDone(p: Patch, by: string, to: string): void; onClose(): void;
}) {
  const [box, setBox] = useDraft("share:box", clip?.url || clip?.title || "");
  const [note, setNote] = useDraft("share:note", clip?.note ?? "");
  const [to, setTo] = useState(start);
  const space = spaces.find((s) => s.id === to) ?? spaces[0];
  const mine = space.kind === "private";
  const [title, setTitle] = useState("");
  const [by, setBy] = useState(name);
  const [askTitle, setAskTitle] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const askName = useRef(!name);
  const read = readBox(box);

  const submit = async () => {
    setError("");
    const link = read.url;
    if (!link && !read.title) return setError("Paste a link or type an idea first.");
    if (read.title.length > 240) return setError("Keep the idea under 240 characters. Details can go in the note.");
    const needTitle = (why: string) => {
      setAskTitle(true);
      setBusy("");
      setError(why);
    };
    try {
      let page = { title: read.title || title.trim(), site: "", text: "" };
      if (link) {
        page.site = new URL(link).hostname.replace(/^www\./, "");
        setBusy("Reading the page…");
        try {
          const got = await readPage(link);
          page = { title: page.title || got.title, site: got.site, text: got.text };
        } catch (e) {
          if (!(e as ApiError).unreadable) throw e;
          page.title ||= clip?.url === link ? clip.title : "";
          if (!page.title) return needTitle(`${(e as Error).message} Type its title to share it anyway.`);
        }
        if (!page.title) return needTitle("That page has no title. Type one to share it.");
      }
      setBusy(claude && !mine ? "Finding connections…" : "Placing it on the map…");
      const who = mine ? "You" : by.trim();
      const patch = await onShare({ url: link, ...page, note: note.trim(), by: who }, space.id);
      forgetDrafts("share:");
      onDone(patch, by.trim(), space.id);
    } catch (e) {
      setBusy("");
      setError((e as Error).message);
    }
  };

  return (
    <Dialog title={mine ? "Add a link or idea" : "Share a link or idea"} onClose={onClose}>
      <form className="form" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <label>
          Link or idea
          <input data-first={clip ? undefined : ""} type="text" autoComplete="off" value={box} onChange={(e) => { setBox(e.target.value); setAskTitle(false); setTitle(""); }} placeholder="Paste a link, or type an idea" aria-describedby="box-help" required />
          <span id="box-help" className="optional" aria-live="polite">{read.help}</span>
        </label>
        {askTitle && <label>Title<input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} maxLength={240} /></label>}
        <label>
          {mine ? "My note" : "Why this matters"} <span className="optional">{mine ? "optional, only you see it" : "optional, but it earns points"}</span>
          <textarea data-first={clip ? "" : undefined} rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={600} placeholder={mine ? "What do you want to remember?" : "What should the team take from it?"} />
        </label>
        <label>Space
          <select value={space.id} onChange={(e) => setTo(e.target.value)}>
            {spaces.map((s) => <option key={s.id} value={s.id}>{s.name}{s.kind === "private" ? " (only you)" : ""}</option>)}
          </select>
        </label>
        {askName.current && !mine && <label>Your name<input value={by} onChange={(e) => setBy(e.target.value)} required maxLength={40} autoComplete="given-name" /></label>}
        {error && <p className="error" role="alert">{error}</p>}
        <button className="button primary big" disabled={!!busy}>{busy || (mine ? `Add to ${space.name}` : `Share to ${space.name}`)}</button>
      </form>
    </Dialog>
  );
}

export function NameDialog({ onDone }: { onDone(name: string | null): void }) {
  const [v, setV] = useState("");
  return (
    <Dialog title="What's your name?" onClose={() => onDone(null)}>
      <form className="form" onSubmit={(e) => { e.preventDefault(); if (v.trim()) onDone(v.trim()); }}>
        <label>Name your teammates know you by<input data-first="" value={v} onChange={(e) => setV(e.target.value)} required maxLength={40} autoComplete="given-name" /></label>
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
        A useful vote from a teammate earns {POINTS.useful} points. When a teammate later shares something strongly connected to your piece,
        you sparked it: {POINTS.sparked} points. A note on why it matters earns {POINTS.note}, and sharing earns {POINTS.share}, for up to {DAILY_SHARE_CAP} pieces a day.
      </p>
    </Dialog>
  );
}

export function Settings({ name, setName, mode, claude, stats, pieces, onReplace, onClose }: {
  name: string; setName(n: string): void; mode: "demo" | "shared"; claude: boolean; stats: Record<string, number>;
  /** How many pieces the team space holds. */
  pieces: number;
  onReplace(k: "sample" | "empty"): void; onClose(): void;
}) {
  const clip = useRef<HTMLAnchorElement>(null);
  const [draft, setDraft] = useState(name);
  const [sure, setSure] = useState<"sample" | "empty" | null>(null);
  const all = pieces === 1 ? "the 1 piece" : `all ${pieces} pieces`;
  const ask = (k: "sample" | "empty") => {
    if (pieces) return setSure(k);
    onReplace(k);
    onClose();
  };
  useEffect(() => {
    // React strips javascript: links, and a bookmarklet has to be one.
    const code = `(()=>{const e=encodeURIComponent,s=String(getSelection()).slice(0,500);open(${JSON.stringify(location.origin)}+"/?clip="+e(location.href)+"&title="+e(document.title)+"&note="+e(s),"_blank","width=520,height=720")})()`;
    clip.current?.setAttribute("href", `javascript:${encodeURIComponent(code)}`);
  }, []);
  return (
    <Dialog title="Settings" onClose={onClose}>
      <form className="form" onSubmit={(e) => { e.preventDefault(); setName(draft.trim()); onClose(); }}>
        <label>Your name<input data-first="" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={40} /></label>
        <button className="button" disabled={!draft.trim() || draft.trim() === name}>Save name</button>
      </form>
      <section>
        <h3>Share from any page</h3>
        <p>Drag this button to your bookmarks bar. Click it on any page to share that page here. Text you've selected becomes the note.</p>
        <a ref={clip} className="button clip" onClick={(e) => e.preventDefault()}>Share to InfDiff</a>
      </section>
      {mode === "demo" ? (
        <section>
          <h3>Demo</h3>
          <p>What you add is saved in this browser only. Teammates won&apos;t see it.</p>
          {sure ? (
            <div className="form" role="group" aria-label="Are you sure?">
              <p>{sure === "sample" ? `Replace ${all} in the team space with the samples?` : `Remove ${all} from the team space?`} Their notes and to-dos go too.</p>
              <div className="row">
                <button className="button danger" onClick={() => { onReplace(sure); onClose(); }}>{sure === "sample" ? "Replace with samples" : "Empty the team space"}</button>
                <button className="text" autoFocus onClick={() => setSure(null)}>Keep it</button>
              </div>
            </div>
          ) : (
            <div className="row">
              <button className="text" onClick={() => ask("empty")}>Empty the team space</button>
              <button className="text" onClick={() => ask("sample")}>Restore the sample pieces</button>
            </div>
          )}
        </section>
      ) : (
        <section>
          <h3>Team spaces</h3>
          <p>Shared. Everyone with the password sees the same pieces. {claude ? "Claude writes the summaries and finds the connections." : "Connections are found by comparing wording."}</p>
        </section>
      )}
      <section>
        <h3>Log out</h3>
        <p>You&apos;ll need the shared password to get back in.{mode === "demo" ? " What you've added stays in this browser." : ""}</p>
        <form method="post" action="/api/logout"><button className="button">Log out</button></form>
      </section>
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
