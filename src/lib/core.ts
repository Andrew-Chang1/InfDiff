import type { Analysis, Draft, Link, MapState, Op, Patch, Piece, Source, Strength } from "./types";
import { LINK_KINDS } from "./types";
import { brief, canonicalUrl, idfOf, isCommon, similarity, stem, termVector, titleOverlap, words } from "./text";

export const linkId = (a: string, b: string) => (a < b ? `${a}~${b}` : `${b}~${a}`);
export const newId = () => crypto.randomUUID().replaceAll("-", "").slice(0, 12);

const DAY = 86_400_000;
const MAX_AUTO_LINKS = 6;
/** Where a piece goes when its words don't clearly fit a topic. Better than a wrong guess. */
export const UNSORTED = "Unsorted";
export const MAX_TODOS = 50;
export const THRESHOLDS = { duplicate: 0.7, strong: 0.34, medium: 0.19, weak: 0.09, topic: 0.11 };

export class OpError extends Error {}

const clip = (s: unknown, n: number) => (typeof s === "string" ? s.trim().slice(0, n) : "");
const empty = (): Patch => ({ pieces: [], links: [], dropPieces: [], dropLinks: [] });

/** Pieces most like the draft, best first. */
export function nearest(state: MapState, draft: Pick<Draft, "title" | "text" | "note">) {
  const terms = termVector(draft.title, `${draft.text} ${draft.note}`);
  const idf = idfOf([...state.pieces.map((p) => p.terms), terms]);
  const ranked = state.pieces
    .map((piece) => ({ piece, ...similarity(terms, piece.terms, idf) }))
    .sort((x, y) => y.score - x.score);
  return { terms, ranked };
}

/**
 * Keeps the matches that say something about the subject. One shared word isn't enough, unless the match
 * is strong, or that word names the topic or runs through several of its pieces.
 */
function related(state: MapState, draft: Pick<Draft, "title" | "text" | "note">) {
  const { terms, ranked } = nearest(state, draft);
  const names = new Map([...new Set(state.pieces.map((p) => p.topic))].map((t) => [t, new Set(words(t).map(stem))]));
  const spread = (term: string, topic: string) => state.pieces.filter((p) => p.topic === topic && term in p.terms).length;
  const matches = ranked.flatMap((r) => {
    const shared = r.shared.filter((t) => !isCommon(t));
    const topic = r.piece.topic;
    const solid =
      (shared.length > 1 && r.score >= THRESHOLDS.weak) ||
      (shared.length === 1 &&
        (r.score >= THRESHOLDS.strong ||
          (r.score >= THRESHOLDS.topic && (names.get(topic)!.has(shared[0]) || spread(shared[0], topic) > 1))));
    return solid ? [{ ...r, shared }] : [];
  });
  // Using the topic's own name, in the title or often in the text, is the clearest sign of all.
  const often = Math.max(1.6, Math.max(0, ...Object.values(terms)) / 2);
  const named = [...names].filter(([t, n]) => t !== UNSORTED && [...n].some((w) => (terms[w] ?? 0) >= often && !isCommon(w))).map(([t]) => t);
  const best = matches.find((m) => named.includes(m.piece.topic)) ?? matches[0];
  return { ranked, matches, topic: named.length && !named.includes(best?.piece.topic ?? "") ? named[0] : best?.piece.topic ?? UNSORTED };
}

/** Stems are not readable, so look the word back up in the text it came from. */
function readable(shared: string[], text: string): string[] {
  const seen = words(text);
  return shared
    .map((s) => seen.find((w) => stem(w) === s))
    .filter((w): w is string => !!w)
    .slice(0, 3);
}

function autoAnalysis(state: MapState, draft: Draft): Analysis {
  const { ranked, matches, topic } = related(state, draft);
  const key = draft.url && canonicalUrl(draft.url);
  const sameUrl =
    key && state.pieces.find((p) => p.sources.some((s) => s.url && canonicalUrl(s.url) === key));
  const now = Date.now();
  const near = ranked.find(
    (r) =>
      now - r.piece.createdAt < 21 * DAY &&
      (titleOverlap(r.piece.title, draft.title) >= 0.6 ||
        (r.score >= THRESHOLDS.duplicate && titleOverlap(r.piece.title, draft.title) >= 0.35)),
  );
  const body = `${draft.title} ${draft.text} ${draft.note}`;
  const links = matches
    .slice(0, MAX_AUTO_LINKS)
    .map((r) => {
      const common = readable(r.shared, body);
      const strength: Strength = r.score >= THRESHOLDS.strong ? 3 : r.score >= THRESHOLDS.medium ? 2 : 1;
      return {
        to: r.piece.id,
        strength,
        kind: LINK_KINDS[0],
        label: common.length ? `Both cover ${common.join(", ")}` : "Similar wording",
      };
    });
  return {
    title: draft.title,
    summary: brief(draft.text),
    topic,
    duplicateOf: (sameUrl || near?.piece)?.id ?? null,
    links,
  };
}

function add(state: MapState, draftIn: Draft, given?: Analysis | null): Patch {
  const draft: Draft = {
    url: draftIn.url ? clip(draftIn.url, 2000) : null,
    title: clip(draftIn.title, 240),
    site: clip(draftIn.site, 80),
    text: clip(draftIn.text, 8000),
    note: clip(draftIn.note, 600),
    by: clip(draftIn.by, 40),
    topic: clip(draftIn.topic, 40),
  };
  if (!draft.title) throw new OpError("A piece needs a title.");
  if (!draft.by) throw new OpError("Add your name first.");
  if (draft.url && !/^https?:\/\//i.test(draft.url)) throw new OpError("Only web links can be shared.");

  const auto = autoAnalysis(state, draft);
  const known = new Map(state.pieces.map((p) => [p.id, p]));
  const an: Analysis = given
    ? { ...given, duplicateOf: auto.duplicateOf ?? given.duplicateOf }
    : auto;
  const at = Date.now();
  const source: Source = {
    id: newId(),
    url: draft.url,
    title: draft.title,
    site: draft.site,
    sharedBy: draft.by,
    note: draft.note,
    at,
  };

  const twin = an.duplicateOf ? known.get(an.duplicateOf) : undefined;
  if (twin) {
    const key = draft.url && canonicalUrl(draft.url);
    const already = twin.sources.some(
      (s) => s.sharedBy === draft.by && (key ? !!s.url && canonicalUrl(s.url) === key : s.title === draft.title),
    );
    if (already && !draft.note) return { ...empty(), focus: twin.id, outcome: "merged" };
    return {
      ...empty(),
      pieces: [{ ...twin, sources: [...twin.sources, source] }],
      focus: twin.id,
      outcome: "merged",
    };
  }

  const piece: Piece = {
    id: newId(),
    title: clip(an.title, 240) || draft.title,
    summary: clip(an.summary, 600),
    topic: draft.topic || clip(an.topic, 40) || "General",
    terms: termVector(draft.title, `${draft.text} ${draft.note}`),
    createdAt: at,
    sources: [source],
    useful: [],
  };
  const seen = new Set<string>();
  const links: Link[] = [];
  for (const l of an.links) {
    if (!known.has(l.to) || seen.has(l.to) || links.length >= MAX_AUTO_LINKS) continue;
    seen.add(l.to);
    links.push({
      id: linkId(piece.id, l.to),
      a: piece.id,
      b: l.to,
      strength: l.strength,
      kind: l.kind,
      label: clip(l.label, 140),
      by: "auto",
      at,
    });
  }
  return { ...empty(), pieces: [piece], links, focus: piece.id, outcome: "added" };
}

/** Works out what an operation changes. Pure, so the browser (demo) and server (shared) agree. */
export function computePatch(state: MapState, op: Op): Patch {
  if (op.type === "add") return add(state, op.draft, op.analysis);

  const by = clip(op.by, 40);
  if (!by) throw new OpError("Add your name first.");
  const find = (id: string) => {
    const p = state.pieces.find((x) => x.id === id);
    if (!p) throw new OpError("That piece is no longer on the map.");
    return p;
  };

  switch (op.type) {
    case "useful": {
      const p = find(op.pieceId);
      const mine = p.useful.some((u) => u.by === by);
      return {
        ...empty(),
        pieces: [
          { ...p, useful: mine ? p.useful.filter((u) => u.by !== by) : [...p.useful, { by, at: Date.now() }] },
        ],
      };
    }
    case "editPiece": {
      const p = find(op.pieceId);
      const next = { ...p };
      if (op.title !== undefined) next.title = clip(op.title, 240) || p.title;
      if (op.topic !== undefined) next.topic = clip(op.topic, 40) || p.topic;
      if (op.note !== undefined)
        next.sources = p.sources.map((s, i) =>
          i === p.sources.findIndex((x) => x.sharedBy === by) ? { ...s, note: clip(op.note, 600) } : s,
        );
      return { ...empty(), pieces: [next] };
    }
    case "addTodo": {
      const p = find(op.pieceId);
      const todos = p.todos ?? [];
      const text = clip(op.text, 200);
      const to = clip(op.to, 40);
      if (!text) throw new OpError("Write what needs doing.");
      if (!to) throw new OpError("Choose who will do it.");
      if (todos.length >= MAX_TODOS) throw new OpError(`A piece can have up to ${MAX_TODOS} to-dos. Remove one to make room.`);
      return { ...empty(), pieces: [{ ...p, todos: [...todos, { id: newId(), text, to, done: false, by, at: Date.now() }] }] };
    }
    case "setTodo":
    case "removeTodo": {
      const p = find(op.pieceId);
      const todos = p.todos ?? [];
      if (!todos.some((t) => t.id === op.todoId)) throw new OpError("That to-do has been removed.");
      const next =
        op.type === "removeTodo"
          ? todos.filter((t) => t.id !== op.todoId)
          : todos.map((t) => (t.id === op.todoId ? { ...t, done: typeof op.done === "boolean" ? op.done : t.done, to: clip(op.to, 40) || t.to } : t));
      return { ...empty(), pieces: [{ ...p, todos: next }] };
    }
    case "removePiece": {
      find(op.pieceId);
      return {
        ...empty(),
        dropPieces: [op.pieceId],
        dropLinks: state.links.filter((l) => l.a === op.pieceId || l.b === op.pieceId).map((l) => l.id),
      };
    }
    case "splitSource": {
      const p = find(op.pieceId);
      const s = p.sources.find((x) => x.id === op.sourceId);
      if (!s || p.sources.length < 2) throw new OpError("That source can't be separated.");
      const piece: Piece = {
        id: newId(),
        title: s.title,
        summary: "",
        topic: p.topic,
        terms: termVector(s.title, s.note),
        createdAt: s.at,
        sources: [s],
        useful: [],
      };
      const link: Link = {
        id: linkId(p.id, piece.id),
        a: piece.id,
        b: p.id,
        strength: 2,
        kind: "Shared topic",
        label: `Separated from the same story by ${by}`,
        by,
        at: Date.now(),
      };
      return {
        ...empty(),
        pieces: [{ ...p, sources: p.sources.filter((x) => x.id !== s.id) }, piece],
        links: [link],
        focus: piece.id,
      };
    }
    case "setLink": {
      find(op.a);
      find(op.b);
      if (op.a === op.b) throw new OpError("Pick a different piece to connect.");
      if (![1, 2, 3].includes(op.strength) || !LINK_KINDS.includes(op.kind)) throw new OpError("Unknown connection type.");
      const id = linkId(op.a, op.b);
      const old = state.links.find((l) => l.id === id);
      const label = clip(op.label, 140) || op.kind;
      return {
        ...empty(),
        links: [
          old
            ? { ...old, strength: op.strength, kind: op.kind, label, editedBy: by }
            : { id, a: op.a, b: op.b, strength: op.strength, kind: op.kind, label, by, at: Date.now() },
        ],
      };
    }
    case "removeLink":
      return { ...empty(), dropLinks: [op.linkId] };
    default:
      throw new OpError("Unknown change.");
  }
}

export function applyPatch(state: MapState, patch: Patch): MapState {
  const merge = <T extends { id: string }>(list: T[], changed: T[], drop: string[]) => {
    const m = new Map(list.map((x) => [x.id, x]));
    for (const x of changed) m.set(x.id, x);
    for (const id of drop) m.delete(id);
    return [...m.values()];
  };
  return {
    pieces: merge(state.pieces, patch.pieces, patch.dropPieces),
    links: merge(state.links, patch.links, patch.dropLinks),
  };
}
