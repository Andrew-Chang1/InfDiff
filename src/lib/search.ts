import { isFiller, stem } from "./text";
import type { Piece } from "./types";

export interface Found {
  piece: Piece;
  /** The matching text, when it isn't in the title. */
  why?: string;
  /** The match is in a to-do. */
  todo?: boolean;
}

const split = (s: string) => s.toLowerCase().normalize("NFKC").match(/[\p{L}\p{N}]+/gu) ?? [];
// Twice, because one pass turns "meetings" into "meeting" but "meeting" into "meet".
const root = (w: string) => stem(stem(w));
const hits = (text: string, term: string) => split(text).some((w) => w.startsWith(term) || root(w) === root(term));

/**
 * Finds pieces by word, whatever its ending. `all` match every word typed; `some` match at least half,
 * and are only worth showing below the others.
 */
export function search(pieces: Piece[], query: string): { all: Found[]; some: Found[] } {
  const typed = [...new Set(split(query))];
  const useful = typed.filter((w) => !isFiller(w));
  const terms = useful.length ? useful : typed;
  if (!terms.length) return { all: [], some: [] };
  const ranked = pieces
    .map((piece) => {
      const rest: { text: string; todo?: boolean }[] = [
        { text: piece.summary },
        ...piece.sources.flatMap((s) => [
          ...(s.note ? [{ text: `${s.sharedBy}'s note: ${s.note}` }] : [{ text: `Shared by ${s.sharedBy}` }]),
          ...(s.title === piece.title ? [] : [{ text: s.title }]),
          ...(s.site ? [{ text: s.site }] : []),
        ]),
        ...(piece.todos ?? []).map((t) => ({ text: `To-do for ${t.to}: ${t.text}`, todo: true })),
      ];
      let score = 0;
      let found = 0;
      for (const term of terms) {
        const inTitle = hits(piece.title, term);
        const inTopic = hits(piece.topic, term);
        if (!inTitle && !inTopic && !rest.some((r) => hits(r.text, term))) continue;
        found++;
        score += inTitle ? 4 : inTopic ? 3 : 1;
      }
      // When the title doesn't explain the match, show the text that does.
      const hidden = terms.filter((t) => !hits(piece.title, t) && !hits(piece.topic, t));
      const count = (r: (typeof rest)[number]) => hidden.filter((t) => hits(r.text, t)).length;
      const why = hidden.length ? rest.filter(count).sort((a, b) => count(b) - count(a))[0] : undefined;
      return { piece, score, found, why: why?.text, todo: why?.todo };
    })
    .filter((r) => r.found * 2 >= terms.length && r.found > 0)
    .sort((a, b) => b.score - a.score || b.piece.createdAt - a.piece.createdAt);
  const strip = ({ piece, why, todo }: (typeof ranked)[number]): Found => ({ piece, why, todo });
  return { all: ranked.filter((r) => r.found === terms.length).map(strip), some: ranked.filter((r) => r.found < terms.length).map(strip) };
}
