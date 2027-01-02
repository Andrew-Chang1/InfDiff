const STOP = new Set(
  `a about above after again against all also am an and any are as at be because been before being below between both but by can could did do does doing down during each few for from further get gets got had has have having he her here hers him his how i if in into is it its itself just like make makes made many may me might more most much must my new no nor not now of off on once one only or other our out over own per same say says said she should so some such than that the their them then there these they this those through to too two under until up us use used using very via was we were what when where which while who whom why will with without would you your yours www com http https html amp`.split(
    " ",
  ),
);

export const isFiller = (w: string) => STOP.has(w);

/** Light stemming so "prices", "pricing" and "priced" meet. */
export function stem(w: string): string {
  let s = w;
  if (s.length > 4 && s.endsWith("ies")) s = s.slice(0, -3) + "y";
  else if (s.length > 6 && s.endsWith("ing")) s = s.slice(0, -3);
  else if (s.length > 5 && s.endsWith("ed")) s = s.slice(0, -2);
  else if (s.length > 3 && s.endsWith("s") && !/(ss|us|is)$/.test(s)) s = s.slice(0, -1);
  if (s.length > 4 && s.endsWith("e")) s = s.slice(0, -1);
  if (s.length > 4 && s.at(-1) === s.at(-2) && !/[sl]$/.test(s)) s = s.slice(0, -1);
  return s;
}

export function words(text: string): string[] {
  return (text.toLowerCase().normalize("NFKC").match(/[\p{L}\p{N}]+/gu) ?? []).filter(
    (w) => (w.length > 2 || /^(ai|ux|ui|hr|vr|ar)$/.test(w)) && !STOP.has(w) && !/^\d{1,3}$/.test(w),
  );
}

/** Words so common at work that sharing one says nothing about the subject. */
const COMMON = new Set(
  `day week month year quarter hour minute time today date team people person work company business product customer client user change way need thing start first second third two three four five best good great better number case part example group plan report review update list note idea question problem reason result guide tip`
    .split(" ")
    .map((w) => stem(w)),
);
export const isCommon = (s: string) => COMMON.has(s);

export function termVector(title: string, body: string, limit = 28): Record<string, number> {
  const raw = new Map<string, number>();
  for (const w of words(title)) raw.set(stem(w), (raw.get(stem(w)) ?? 0) + 3);
  for (const w of words(body.slice(0, 6000))) raw.set(stem(w), (raw.get(stem(w)) ?? 0) + 1);
  return Object.fromEntries(
    [...raw]
      .sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1))
      .slice(0, limit)
      .map(([t, n]) => [t, Math.round((1 + Math.log(n)) * 100) / 100]),
  );
}

export type Idf = (term: string) => number;

export function idfOf(vectors: Record<string, number>[]): Idf {
  const df = new Map<string, number>();
  for (const v of vectors) for (const t of Object.keys(v)) df.set(t, (df.get(t) ?? 0) + 1);
  const n = vectors.length;
  return (t) => Math.log(1 + (n + 1) / ((df.get(t) ?? 0) + 0.5));
}

export function similarity(a: Record<string, number>, b: Record<string, number>, idf: Idf) {
  let dot = 0;
  let na = 0;
  let nb = 0;
  const shared: [string, number][] = [];
  for (const [t, v] of Object.entries(a)) {
    const w = idf(t);
    na += (v * w) ** 2;
    if (Object.hasOwn(b, t)) {
      const p = v * b[t] * w * w;
      dot += p;
      shared.push([t, p]);
    }
  }
  for (const [t, v] of Object.entries(b)) nb += (v * idf(t)) ** 2;
  return {
    score: na && nb ? dot / Math.sqrt(na * nb) : 0,
    shared: shared.sort((x, y) => y[1] - x[1]).map(([t]) => t),
  };
}

export function titleOverlap(a: string, b: string): number {
  const x = new Set(words(a).map(stem));
  const y = new Set(words(b).map(stem));
  if (x.size < 3 || y.size < 3) return 0;
  const both = [...x].filter((t) => y.has(t)).length;
  return both / (x.size + y.size - both);
}

/** First sentences up to a readable length. */
export function brief(text: string, max = 240): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const stop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "), cut.lastIndexOf("! "));
  return stop > max * 0.45 ? cut.slice(0, stop + 1) : cut.slice(0, cut.lastIndexOf(" ")) + "…";
}

/** Same page, same key: drops protocol, www, tracking parameters, fragments and trailing slashes. */
export function canonicalUrl(raw: string): string {
  try {
    const u = new URL(raw);
    for (const k of [...u.searchParams.keys()])
      if (/^(utm_|fbclid|gclid|mc_|ref$|ref_|igshid|si$|cmpid|source$)/i.test(k)) u.searchParams.delete(k);
    u.searchParams.sort();
    const q = u.searchParams.toString();
    return u.hostname.replace(/^(www|m|amp)\./, "") + u.pathname.replace(/\/+$/, "") + (q ? "?" + q : "");
  } catch {
    return raw.trim();
  }
}
