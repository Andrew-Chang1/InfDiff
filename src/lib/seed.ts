import type { Link, LinkKind, MapState, Piece, Strength } from "./types";
import { linkId } from "./core";
import { termVector } from "./text";

/** A made-up team and made-up pieces, so the map has something to explore. No real articles. */
type Row = [id: string, topic: string, who: string, daysAgo: number, title: string, summary: string, note: string, usefulBy?: string[]];

const S = "Search";
const P = "Pricing";
const O = "Onboarding";
const W = "How we work";
const C = "Competitors";

const ROWS: Row[] = [
  ["s1", S, "Priya", 74, "Keyword search still wins on part numbers and names", "Exact-match lookups beat meaning-based search when people already know the code or name they want.", "Explains the complaints we get from warehouse users.", ["Maya", "Jun"]],
  ["s2", S, "Jun", 41, "Blending keyword and meaning-based search", "Running both searches and merging the rankings fixes most misses without retraining anything.", "This is the approach I'd prototype first.", ["Priya", "Maya", "Leah"]],
  ["s3", S, "Priya", 19, "What people type when search fails them", "Two thirds of failed searches are retried with fewer words, not different ones.", "We should show partial matches before saying 'no results'."],
  ["s4", S, "Tomas", 9, "Answers above results: helpful or in the way?", "Generated answers cut clicks, but people trust them less once they've seen one mistake.", "Worth reading before we commit to the answer box.", ["Priya"]],
  ["s5", S, "Jun", 1, "Search latency budget: where 400 ms goes", "Most of the wait is in ranking, and caching the top queries removes nearly half of it.", "Numbers from our own traces, so they apply directly."],
  ["p1", P, "Leah", 88, "Per-seat pricing punishes your best customers", "Seat pricing discourages the wide rollout that makes a team product valuable.", "The core argument for changing our model.", ["Maya", "Tomas"]],
  ["p2", P, "Leah", 46, "Usage pricing and the surprise invoice", "Customers like paying for use until the first bill they can't predict.", "The counterweight to the seat-pricing piece.", ["Jun"]],
  ["p3", P, "Maya", 22, "Three plans, one obvious choice", "A clear middle plan converts better than a long comparison table.", "Our pricing page has eleven rows. Eleven."],
  ["p4", P, "Tomas", 6, "Free tiers that lead somewhere", "Free plans work when the limit is reached by succeeding, not by waiting.", "Our limit is a 14-day timer, which is the wrong kind.", ["Leah", "Maya"]],
  ["o1", O, "Maya", 63, "The first five minutes decide the first month", "Teams that finish one real task on day one are far likelier to still be active in week four.", "Day-one task should be our main onboarding metric.", ["Leah", "Priya"]],
  ["o2", O, "Maya", 31, "Empty screens are the worst screens", "Starting with sample content teaches the product faster than a tour does.", "Let's ship a sample project."],
  ["o3", O, "Leah", 15, "Invites are onboarding too", "People who join by invite skip setup, so they need their own first task.", "Half our signups arrive this way and see nothing useful.", ["Maya"]],
  ["o4", O, "Jun", 4, "Checklists: finish rates across 40 products", "Short checklists get finished; anything past five steps is abandoned at step three.", "Ours has nine steps."],
  ["w1", W, "Tomas", 97, "Write the decision down, not the meeting", "A one-line record of what was decided outlives any set of minutes.", "Could replace our notes doc."],
  ["w2", W, "Leah", 52, "Why shared links die in chat", "Links posted in chat are opened mostly within an hour, then never found again.", "The reason this map exists.", ["Maya", "Jun", "Tomas"]],
  ["w3", W, "Priya", 27, "Fewer meetings, longer documents", "Teams that swapped status meetings for written updates recovered about four hours a week.", "Interesting next to the decision-log idea."],
  ["w4", W, "Jun", 8, "The case for keeping the weekly meeting", "Written updates move facts well but hide hesitation, which is what the meeting was for.", "Disagrees with Priya's piece, and I think it's right.", ["Tomas"]],
  ["c1", C, "Tomas", 35, "Rival suite adds a built-in knowledge graph", "A large workspace vendor now links documents automatically for all paid plans.", "Watch this one. Same buyers as us.", ["Leah"]],
  ["c2", C, "Tomas", 13, "Smaller rival drops per-seat pricing", "A competitor moved to a flat team price and reports faster rollouts.", "A live test of the argument Leah has been making.", ["Leah", "Maya"]],
  ["c3", C, "Priya", 2, "Rival's answer box quietly rolled back", "The feature was limited to a few customers after complaints about wrong answers.", "Useful evidence for our own answer-box debate."],
];

const TODOS: [piece: string, text: string, to: string, done: boolean][] = [
  ["s5", "Cache the 100 most common searches", "Jun", false],
  ["s5", "Measure ranking time again afterwards", "Priya", false],
  ["p4", "Draft a free plan with a usage limit", "Leah", false],
  ["p4", "List what customers do in their first 14 days", "Maya", true],
  ["o4", "Cut our checklist to five steps", "Maya", false],
];

const LINKS: [string, string, Strength, LinkKind, string][] = [
  ["s1", "s2", 3, "Follow-up", "Blending is the fix for the exact-match gap"],
  ["s2", "s5", 2, "Follow-up", "Blended ranking is where the latency goes"],
  ["s1", "s3", 2, "Supports", "Failed searches are often exact lookups"],
  ["s3", "s4", 2, "Shared topic", "What to show when results fall short"],
  ["s2", "s4", 1, "Shared topic", "Both change what appears first"],
  ["p1", "p2", 3, "Opposing view", "Usage pricing swaps one problem for another"],
  ["p1", "p4", 2, "Supports", "Both want price to follow success"],
  ["p2", "p3", 1, "Shared topic", "Predictability matters at the choice, too"],
  ["p3", "p4", 2, "Shared topic", "How the free plan points to the paid one"],
  ["o1", "o2", 3, "Supports", "Sample content gets people to a first task"],
  ["o1", "o3", 3, "Follow-up", "Applies the first-task idea to invited people"],
  ["o1", "o4", 2, "Supports", "Short checklists are one route to a first win"],
  ["o2", "o4", 1, "Shared topic", "Alternatives to the guided tour"],
  ["w1", "w3", 2, "Supports", "Written records in place of meetings"],
  ["w3", "w4", 3, "Opposing view", "Disagree on what the meeting was for"],
  ["w1", "w2", 2, "Shared topic", "Knowledge that is lost because of where it was put"],
  ["c1", "w2", 3, "Example of", "A rival solving the same lost-links problem"],
  ["c2", "p1", 3, "Example of", "A real company acting on the seat-pricing argument"],
  ["c3", "s4", 3, "Supports", "Shows the trust problem happening in public"],
  ["c1", "c2", 1, "Shared topic", "Two rivals after the same buyers"],
  ["c1", "s2", 1, "Shared topic", "Automatic linking relies on similar search methods"],
  ["p4", "o1", 2, "Shared topic", "Free limits and first wins are the same design problem"],
  ["o3", "p1", 1, "Shared topic", "Invites are what seat pricing discourages"],
];

export function sampleMap(now = Date.now()): MapState {
  const day = 86_400_000;
  const pieces: Piece[] = ROWS.map(([id, topic, who, ago, title, summary, note, usefulBy = []]) => {
    const at = now - ago * day;
    return {
      id: `sample-${id}`,
      title,
      summary,
      topic,
      terms: termVector(title, `${summary} ${note}`),
      createdAt: at,
      sources: [{ id: `${id}-1`, url: null, title, site: "Sample piece", sharedBy: who, note, at }],
      useful: usefulBy.map((by, i) => ({ by, at: Math.min(now, at + (i + 1) * 0.6 * day) })),
    };
  });
  const rollback = pieces.find((p) => p.id === "sample-c1")!;
  rollback.sources.push(
    { id: "c1-2", url: null, title: "Workspace giant links your documents for you", site: "Sample newsletter", sharedBy: "Jun", note: "", at: now - 34 * day },
    { id: "c1-3", url: null, title: "Hands-on with the new automatic graph", site: "Sample review", sharedBy: "Leah", note: "Has screenshots of the setup.", at: now - 33 * day },
  );
  TODOS.forEach(([id, text, to, done], i) => {
    const p = pieces.find((x) => x.id === `sample-${id}`)!;
    p.todos = [...(p.todos ?? []), { id: `sample-todo-${i}`, text, to, done, by: p.sources[0].sharedBy, at: p.createdAt }];
  });
  const links: Link[] = LINKS.map(([x, y, strength, kind, label]) => {
    const a = `sample-${x}`;
    const b = `sample-${y}`;
    return { id: linkId(a, b), a, b, strength, kind, label, by: "auto", at: now };
  });
  return { pieces: pieces.sort((a, b) => a.createdAt - b.createdAt), links };
}
