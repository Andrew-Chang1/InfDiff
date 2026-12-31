import type { MapState } from "./types";

export interface Row {
  name: string;
  score: number;
  shared: number;
  useful: number;
  notes: number;
  sparked: number;
}

export const POINTS = { useful: 5, sparked: 3, note: 2, share: 1 };
/** Shares past this many per day earn nothing, so posting in bulk doesn't pay. */
export const DAILY_SHARE_CAP = 3;

/**
 * Rewards what helped others: useful votes from teammates, and pieces that a
 * teammate's later piece links back to. Raw volume is worth little and is capped.
 */
export function leaderboard({ pieces, links }: MapState, since = 0): Row[] {
  const rows = new Map<string, Row>();
  const row = (name: string) => {
    let r = rows.get(name);
    if (!r) rows.set(name, (r = { name, score: 0, shared: 0, useful: 0, notes: 0, sparked: 0 }));
    return r;
  };
  const perDay = new Map<string, number>();
  for (const p of pieces) {
    const owner = p.sources[0]?.sharedBy;
    for (const s of p.sources) {
      if (s.at < since) continue;
      const r = row(s.sharedBy);
      r.shared++;
      const day = `${s.sharedBy}|${Math.floor(s.at / 86_400_000)}`;
      const n = (perDay.get(day) ?? 0) + 1;
      perDay.set(day, n);
      if (n > DAILY_SHARE_CAP) continue;
      r.score += POINTS.share;
      if (s.note.length >= 15) {
        r.notes++;
        r.score += POINTS.note;
      }
    }
    if (!owner) continue;
    for (const u of p.useful) {
      if (u.at < since || u.by === owner) continue;
      row(owner).useful++;
      row(owner).score += POINTS.useful;
    }
  }
  const byId = new Map(pieces.map((p) => [p.id, p]));
  const sparked = new Set<string>();
  for (const l of links) {
    const a = byId.get(l.a);
    const b = byId.get(l.b);
    if (!a || !b || l.strength < 3) continue;
    const [first, later] = a.createdAt <= b.createdAt ? [a, b] : [b, a];
    const from = first.sources[0]?.sharedBy;
    const to = later.sources[0]?.sharedBy;
    // One credit per earlier piece and teammate, however many links there are.
    const key = `${first.id}|${to}`;
    if (!from || !to || from === to || later.createdAt < since || sparked.has(key)) continue;
    sparked.add(key);
    row(from).sparked++;
    row(from).score += POINTS.sparked;
  }
  return [...rows.values()].sort((x, y) => y.score - x.score || x.name.localeCompare(y.name));
}
