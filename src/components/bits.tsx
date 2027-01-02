"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Link, Strength } from "@/lib/types";

const PATHS = {
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm5 12 4 4",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  down: "m7 10 5 5 5-5",
  lock: "M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6v-9Z",
  people: "M9 5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7ZM3 20c0-3.5 2.5-5.5 6-5.5s6 2 6 5.5M16 5.3a3.5 3.5 0 0 1 0 6.4M17.5 14.8c2.2.7 3.5 2.5 3.5 5.2",
  close: "M6 6l12 12M18 6 6 18",
  fit: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
  bell: "M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15L6 16Zm4 4.5h4",
  trophy: "M8 4h8v6a4 4 0 0 1-8 0V4Zm0 2H4.5c0 3 1.5 4.5 3.7 4.8M16 6h3.5c0 3-1.5 4.5-3.7 4.8M12 14v4M8.5 20h7",
  gear: "M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5",
} as const;

export function Icon({ name, filled }: { name: keyof typeof PATHS; filled?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={PATHS[name]} />
    </svg>
  );
}

const OTHER = "\u0000other";

/** A dropdown that also takes something that isn't on the list yet. */
export function Pick({ value, options, label, prompt, other, hint, quiet, max = 40, onChange }: {
  value: string; options: string[]; label: string; prompt: string; other: string; hint: string; quiet?: boolean; max?: number; onChange(v: string): void;
}) {
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState("");
  const list = value && !options.includes(value) ? [value, ...options] : options;
  const keep = () => {
    setTyping(false);
    if (draft.trim()) onChange(draft.trim());
    setDraft("");
  };
  if (typing || !list.length)
    return (
      <input autoFocus={typing} className="pick-other" aria-label={label} placeholder={hint} value={draft} maxLength={max} onChange={(e) => setDraft(e.target.value)} onBlur={keep}
        onKeyDown={(e) => {
          if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); }
        }} />
    );
  return (
    <select className={quiet ? "quiet" : undefined} aria-label={label} title={quiet ? value : undefined} value={value} onChange={(e) => (e.target.value === OTHER ? setTyping(true) : onChange(e.target.value))}>
      {!value && <option value="" disabled>{prompt}</option>}
      {list.map((n) => <option key={n}>{n}</option>)}
      <option value={OTHER}>{other}</option>
    </select>
  );
}

export const STRENGTH_NAME: Record<Strength, string> = { 3: "Strong", 2: "Medium", 1: "Weak" };

export function LinkMark({ link }: { link: Pick<Link, "strength" | "kind"> }) {
  const { strength: s } = link;
  return (
    <svg className="mark" viewBox="0 0 30 12" width="30" height="12" role="img" aria-label={`${STRENGTH_NAME[s]} connection`}>
      <line x1="3" x2="27" y1="6" y2="6" strokeLinecap="round" stroke={link.kind === "Opposing view" ? "var(--oppose)" : "currentColor"} strokeWidth={s === 3 ? 4.6 : s === 2 ? 1.6 : 2.2} strokeDasharray={s === 1 ? "0.1 5.9" : undefined} />
    </svg>
  );
}

export function Dialog({ title, onClose, children, wide }: { title: string; onClose(): void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    d.querySelector<HTMLElement>("[data-first]")?.focus(); // showModal would pick the Close button
  }, []);
  return (
    <dialog
      ref={ref}
      className={wide ? "dialog wide" : "dialog"}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onPointerDown={(e) => e.target === ref.current && onClose()}
    >
      <div className="dialog-body">
        <header>
          <h2>{title}</h2>
          <button className="icon" onClick={onClose} aria-label="Close">
            <Icon name="close" />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
