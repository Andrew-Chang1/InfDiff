import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type Simulation } from "d3-force";
import type { Link, Piece } from "@/lib/types";

export interface Node {
  id: string;
  piece: Piece;
  x: number;
  y: number;
  vx?: number;
  vy?: number;
  fx?: number | null;
  fy?: number | null;
  r: number;
  degree: number;
  color: string;
  born: number; // animation start for freshly added pieces, else 0
}
export interface Edge {
  link: Link;
  source: Node;
  target: Node;
}
export interface Cluster {
  topic: string;
  color: string;
  nodes: Node[];
  cx: number; // assigned home
  cy: number;
  x: number; // where its pieces actually are
  y: number;
  r: number;
  fresh: number;
}
interface Cam { x: number; y: number; k: number }
export type Hit = { type: "node"; id: string } | { type: "link"; id: string } | { type: "topic"; topic: string } | null;
export interface View {
  selected: string | null;
  selectedLink: string | null;
  fresh: Set<string>;
  /** Pieces to pick out, such as one teammate's. */
  focus: Set<string> | null;
  /** Which lines are always drawn. The rest appear when their piece is selected. */
  lines: Lines;
}
export interface Lines { strong: boolean; medium: boolean; weak: boolean; opposing: boolean }
export const DEFAULT_LINES: Lines = { strong: true, medium: true, weak: false, opposing: true };
export interface Callbacks {
  onTap(hit: Hit): void;
  onHover(hit: Hit, x: number, y: number): void;
}

const MIN_K = 0.05;
const MAX_K = 2.6;
/** Between these zoom levels, pieces dissolve into topic clusters. */
const CLUSTER_BELOW = 0.34;
const PIECES_ABOVE = 0.46;
const FONT = '"Geist Variable", system-ui, sans-serif';

type Box = [left: number, top: number, right: number, bottom: number];
const SIDES = ["below", "above", "right", "left"] as const;
type Side = (typeof SIDES)[number];
interface Title { id: string; lines: string[]; box: Box; side: Side; strong: boolean }
const LINE = 15;

/** How much of a line from a to b lies inside a box, in pixels. */
function inside([l, t, r, b]: Box, ax: number, ay: number, bx: number, by: number) {
  let t0 = 0, t1 = 1;
  const dx = bx - ax, dy = by - ay;
  for (const [p, q] of [[-dx, ax - l], [dx, r - ax], [-dy, ay - t], [dy, b - ay]]) {
    if (p === 0) { if (q < 0) return 0; continue; }
    if (p < 0) t0 = Math.max(t0, q / p);
    else t1 = Math.min(t1, q / p);
    if (t0 >= t1) return 0;
  }
  return (t1 - t0) * Math.hypot(dx, dy);
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
/** Full strength for a fortnight, then a slow fade that never fully hides a piece. */
export const ageOpacity = (at: number, now = Date.now()) =>
  0.6 + 0.4 * Math.exp(-Math.max(0, (now - at) / 86_400_000 - 14) / 60);

export class MapEngine {
  nodes: Node[] = [];
  edges: Edge[] = [];
  clusters: Cluster[] = [];
  view: View = { selected: null, selectedLink: null, fresh: new Set(), focus: null, lines: DEFAULT_LINES };
  inset = { left: 0, right: 0, top: 0, bottom: 0 };

  private cam: Cam = { x: 0, y: 0, k: 1 };
  private goal: Cam = { x: 0, y: 0, k: 1 };
  private vel = { x: 0, y: 0 };
  private follow = 14; // how quickly the view catches up with the hand; lower = heavier
  private w = 0;
  private h = 0;
  private sim: Simulation<Node, undefined>;
  private raf = 0;
  private last = 0;
  private dirty = true;
  private ready = false;
  private tracking: string | null = null; // keeps a just-opened piece centred while the map settles
  private still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  private ctx: CanvasRenderingContext2D;
  private mctx: CanvasRenderingContext2D | null;
  private theme = { ink: "", mid: "", paper: "", oppose: "", fresh: "" };
  private pointers = new Map<number, { x: number; y: number }>();
  private press: { x: number; y: number; hit: Hit; moved: boolean; node?: Node; t: number } | null = null;
  private hover: Hit = null;
  private boxes = new Map<string, Box>();
  private sides = new Map<string, Side>(); // where each title last sat, so they don't hop while zooming
  private wraps = new Map<string, { lines: string[]; w: number; cut: boolean }>();
  private stop = new AbortController();

  constructor(
    private canvas: HTMLCanvasElement,
    private mini: HTMLCanvasElement | null,
    private cb: Callbacks,
  ) {
    this.ctx = canvas.getContext("2d")!;
    this.mctx = mini?.getContext("2d") ?? null;
    this.sim = forceSimulation<Node>([]).stop().velocityDecay(0.45);
    const on = { signal: this.stop.signal };
    canvas.addEventListener("pointerdown", this.down, on);
    canvas.addEventListener("pointermove", this.move, on);
    canvas.addEventListener("pointerup", this.up, on);
    canvas.addEventListener("pointercancel", this.cancel, on);
    canvas.addEventListener("pointerleave", () => this.setHover(null, 0, 0), on);
    canvas.addEventListener("wheel", this.wheel, { ...on, passive: false });
    canvas.addEventListener("keydown", this.key, on);
    mini?.addEventListener("pointerdown", this.miniJump, on);
    mini?.addEventListener("pointermove", (e) => e.buttons && this.miniJump(e), on);
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(canvas);
    if (mini) ro.observe(mini);
    this.stop.signal.addEventListener("abort", () => ro.disconnect());
    this.readTheme();
    this.resize();
    document.fonts?.ready.then(() => {
      this.wraps.clear();
      this.dirty = true;
    });
    this.raf = requestAnimationFrame(this.frame);
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.stop.abort();
  }

  private readTheme() {
    const css = getComputedStyle(document.documentElement);
    const v = (n: string) => css.getPropertyValue(n).trim();
    this.theme = { ink: v("--ink"), mid: v("--ink-2"), paper: v("--water"), oppose: v("--oppose"), fresh: v("--fresh") };
    this.dirty = true;
  }

  private resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (!w || !h) return;
    const dx = (w - this.w) / 2;
    const dy = (h - this.h) / 2;
    if (this.w) for (const c of [this.cam, this.goal]) { c.x += dx; c.y += dy; }
    this.w = w;
    this.h = h;
    this.canvas.width = w * dpr;
    this.canvas.height = h * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (this.mini && this.mctx) {
      this.mini.width = this.mini.clientWidth * dpr;
      this.mini.height = this.mini.clientHeight * dpr;
      this.mctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    this.dirty = true;
  }

  /* ---------- data ---------- */

  /** Forgets the layout, ready for a different map. */
  reset() {
    if (this.nodes.some((n) => n.id === this.tracking)) this.tracking = null;
    this.nodes = [];
    this.edges = [];
    this.clusters = [];
    this.sides.clear();
    this.ready = false;
  }

  setData(pieces: Piece[], links: Link[], colors: Map<string, string>) {
    const old = new Map(this.nodes.map((n) => [n.id, n]));
    const first = !this.ready;
    const want = this.tracking; // fitting the whole map below would forget it
    const degree = new Map<string, number>();
    for (const l of links)
      for (const id of [l.a, l.b]) degree.set(id, (degree.get(id) ?? 0) + (l.strength > 1 ? 1 : 0));

    // Give each topic its own area: walk outwards on a spiral until it fits.
    const groups = new Map<string, Piece[]>();
    for (const p of pieces) groups.set(p.topic, [...(groups.get(p.topic) ?? []), p]);
    const before = new Map(this.clusters.map((c) => [c.topic, c]));
    const placed: Cluster[] = [];
    for (const [topic, list] of groups) {
      // Room is allotted in doublings, so one more piece rarely moves its neighbours.
      let room = 6;
      while (room < list.length) room *= 2;
      const r = 70 * Math.sqrt(room) + 20;
      const was = before.get(topic);
      let cx = was?.cx ?? 0;
      let cy = was?.cy ?? 0;
      const clear = () => placed.every((c) => Math.hypot(c.cx - cx, c.cy - cy) > c.r + r);
      for (let i = 0; !was && !clear() && i < 6000; i++) {
        const a = i * 0.35;
        cx = Math.cos(a) * i * 2.4 * 1.25;
        cy = Math.sin(a) * i * 2.4 * 0.85;
      }
      placed.push({ topic, color: colors.get(topic) ?? this.theme.ink, nodes: [], cx, cy, x: cx, y: cy, r, fresh: 0 });
    }
    // Topics already on screen keep their place; if one outgrows it, nudge the pair apart.
    for (let pass = 0; before.size && pass < 60; pass++)
      for (const a of placed)
        for (const b of placed) {
          if (a.topic >= b.topic) continue;
          const d = Math.hypot(b.cx - a.cx, b.cy - a.cy) || 1;
          const over = (a.r + b.r - d) / 2;
          if (over <= 0) continue;
          const ux = ((b.cx - a.cx) / d) * over, uy = ((b.cy - a.cy) / d) * over;
          a.cx -= ux; a.cy -= uy; b.cx += ux; b.cy += uy;
        }
    const home = new Map(placed.map((c) => [c.topic, c]));

    this.nodes = pieces.map((piece, i) => {
      const c = home.get(piece.topic)!;
      const d = degree.get(piece.id) ?? 0;
      const r = 7 + 2.1 * Math.sqrt(d + piece.useful.length * 1.5 + piece.sources.length - 1);
      let n = old.get(piece.id);
      if (!n) {
        const kin = links
          .filter((l) => (l.a === piece.id || l.b === piece.id) && l.strength > 1)
          .map((l) => old.get(l.a === piece.id ? l.b : l.a))
          .find((x) => x && x.piece.topic === piece.topic);
        const a = i * 2.4;
        n = {
          id: piece.id, piece, r, degree: d, color: c.color,
          x: (kin?.x ?? c.cx) + Math.cos(a) * 40,
          y: (kin?.y ?? c.cy) + Math.sin(a) * 40,
          born: first ? 0 : performance.now(),
        };
      }
      Object.assign(n, { piece, r, degree: d, color: c.color });
      c.nodes.push(n);
      return n;
    });
    const byId = new Map(this.nodes.map((n) => [n.id, n]));
    this.edges = links.flatMap((link) => {
      const source = byId.get(link.a);
      const target = byId.get(link.b);
      return source && target ? [{ link, source, target }] : [];
    });
    this.clusters = placed;

    // Old forces look topics up in the previous layout, so drop them before swapping pieces.
    for (const f of ["x", "y", "charge", "collide", "link"]) this.sim.force(f, null);
    this.sim
      .nodes(this.nodes)
      .force("x", forceX<Node>((n) => home.get(n.piece.topic)!.cx).strength(0.13))
      .force("y", forceY<Node>((n) => home.get(n.piece.topic)!.cy).strength(0.15))
      .force("charge", forceManyBody<Node>().strength(-190).distanceMax(320))
      .force("collide", forceCollide<Node>((n) => n.r + 42).strength(0.8))
      .force(
        "link",
        forceLink<Node, Edge>(
          this.edges.filter((e) => e.link.strength > 1 && e.source.piece.topic === e.target.piece.topic),
        )
          .distance((e) => (e.link.strength === 3 ? 108 : 140))
          .strength((e) => (e.link.strength === 3 ? 0.35 : 0.15)),
      );
    const changed = first || this.nodes.length !== old.size || this.nodes.some((n) => !old.has(n.id));
    if (first && pieces.length) {
      this.sim.alpha(1).tick(260);
      this.sim.alpha(0);
      this.settleClusters();
      this.ready = true;
      this.fit(true);
    } else if (changed || [...home].some(([t, c]) => before.get(t)?.cx !== c.cx)) {
      this.sim.alpha(0.45);
      if (this.still) this.sim.tick(200).alpha(0);
    }
    if (want) this.flyTo(want);
    this.dirty = true;
  }

  setView(v: View) {
    this.view = v;
    this.dirty = true;
  }

  private settleClusters() {
    for (const c of this.clusters) {
      const n = c.nodes.length || 1;
      c.x = c.nodes.reduce((s, p) => s + p.x, 0) / n;
      c.y = c.nodes.reduce((s, p) => s + p.y, 0) / n;
      c.fresh = c.nodes.filter((p) => this.view.fresh.has(p.id)).length;
    }
  }

  /* ---------- camera ---------- */

  private bounds(nodes = this.nodes) {
    if (!nodes.length) return { x0: -200, y0: -200, x1: 200, y1: 200 };
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const n of nodes) {
      x0 = Math.min(x0, n.x); x1 = Math.max(x1, n.x);
      y0 = Math.min(y0, n.y); y1 = Math.max(y1, n.y);
    }
    return { x0, y0, x1, y1 };
  }

  private frameOn(b: { x0: number; y0: number; x1: number; y1: number }, pad: number, maxK: number, minK = MIN_K, jump = false) {
    this.tracking = null;
    const i = this.inset;
    const w = Math.max(80, this.w - i.left - i.right);
    const h = Math.max(80, this.h - i.top - i.bottom);
    let k = clamp(Math.min(w / (b.x1 - b.x0 + pad * 2), h / (b.y1 - b.y0 + pad * 2)), minK, maxK);
    // Come to rest on pieces or on topics, never halfway between.
    if (k > CLUSTER_BELOW && k < PIECES_ABOVE) k = k > (CLUSTER_BELOW + PIECES_ABOVE) / 2 ? PIECES_ABOVE : CLUSTER_BELOW;
    this.vel = { x: 0, y: 0 };
    this.follow = 6;
    this.goal = {
      k,
      x: i.left + w / 2 - ((b.x0 + b.x1) / 2) * k,
      y: i.top + h / 2 - ((b.y0 + b.y1) / 2) * k,
    };
    if (jump || this.still) this.cam = { ...this.goal };
    this.dirty = true;
  }
  fit(jump = false) {
    this.frameOn(this.bounds(), 115, 1.15, MIN_K, jump);
  }
  flyToTopic(topic: string) {
    const c = this.clusters.find((x) => x.topic === topic);
    if (c) this.frameOn(this.bounds(c.nodes), 90, 1.3, 0.62);
  }
  flyTo(id: string) {
    this.tracking = id; // set first: a piece just shared may not have reached the map yet
    const n = this.nodes.find((x) => x.id === id);
    if (!n) return;
    const k = clamp(this.goal.k, 0.85, 1.4);
    const i = this.inset;
    this.vel = { x: 0, y: 0 };
    this.follow = 6;
    this.goal = {
      k,
      x: i.left + (this.w - i.left - i.right) / 2 - n.x * k,
      y: i.top + (this.h - i.top - i.bottom) / 2 - n.y * k,
    };
    if (this.still) this.cam = { ...this.goal };
    this.dirty = true;
  }
  zoomBy(f: number, x = this.w / 2, y = this.h / 2) {
    this.tracking = null;
    // Zooming out stops once every topic bubble is comfortably in view.
    const b = this.bounds();
    const whole = Math.min(this.w / (b.x1 - b.x0 + 230), this.h / (b.y1 - b.y0 + 230));
    const k = clamp(this.goal.k * f, Math.max(MIN_K, Math.min(0.28, whole * 0.75)), MAX_K);
    const g = k / this.goal.k;
    this.goal = { k, x: x - (x - this.goal.x) * g, y: y - (y - this.goal.y) * g };
    this.follow = 13;
    this.dirty = true;
  }

  /** How far the view centre has strayed beyond the pieces, in screen pixels. */
  private stray() {
    const b = this.bounds();
    const { x, y, k } = this.goal;
    const cx = (this.w / 2 - x) / k;
    const cy = (this.h / 2 - y) / k;
    return { x: (cx - clamp(cx, b.x0 - 60, b.x1 + 60)) * k, y: (cy - clamp(cy, b.y0 - 60, b.y1 + 60)) * k };
  }

  private pan(dx: number, dy: number) {
    // Past the edge of the map the drag gets heavier.
    const s = this.stray();
    this.goal.x += s.x * dx < 0 ? dx / (1 + Math.abs(s.x) / 60) : dx;
    this.goal.y += s.y * dy < 0 ? dy / (1 + Math.abs(s.y) / 60) : dy;
    this.dirty = true;
  }

  /* ---------- input ---------- */

  private at(e: PointerEvent | WheelEvent) {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private down = (e: PointerEvent) => {
    this.tracking = null;
    if (e.button > 0) return;
    this.canvas.setPointerCapture(e.pointerId);
    const p = this.at(e);
    this.pointers.set(e.pointerId, p);
    this.vel = { x: 0, y: 0 };
    this.goal = { ...this.cam }; // catch the map where it is
    this.follow = e.pointerType === "touch" ? 30 : 15;
    if (this.pointers.size > 1) {
      this.release();
      this.press = null;
      return;
    }
    const hit = this.hit(p.x, p.y, e.pointerType === "touch");
    const node = e.pointerType !== "touch" && hit?.type === "node" ? this.nodes.find((n) => n.id === hit.id) : undefined;
    this.press = { ...p, hit, moved: false, node, t: performance.now() };
    this.setHover(null, 0, 0);
  };

  private move = (e: PointerEvent) => {
    const p = this.at(e);
    const prev = this.pointers.get(e.pointerId);
    if (!prev) {
      if (e.pointerType === "mouse") this.setHover(this.hit(p.x, p.y, false), p.x, p.y);
      return;
    }
    if (this.pointers.size === 2) {
      const other = [...this.pointers].find(([id]) => id !== e.pointerId)![1];
      const d0 = Math.hypot(prev.x - other.x, prev.y - other.y);
      const d1 = Math.hypot(p.x - other.x, p.y - other.y);
      this.pointers.set(e.pointerId, p);
      if (d0 > 0) this.zoomBy(d1 / d0, (p.x + other.x) / 2, (p.y + other.y) / 2);
      this.pan((p.x - prev.x) / 2, (p.y - prev.y) / 2);
      this.follow = 30;
      return;
    }
    const press = this.press;
    if (press && !press.moved) {
      if (Math.hypot(p.x - press.x, p.y - press.y) < (e.pointerType === "touch" ? 9 : 4)) return;
      press.moved = true;
    }
    this.pointers.set(e.pointerId, p);
    const dx = p.x - prev.x;
    const dy = p.y - prev.y;
    if (press?.node) {
      press.node.fx = (p.x - this.cam.x) / this.cam.k;
      press.node.fy = (p.y - this.cam.y) / this.cam.k;
      this.sim.alpha(Math.max(this.sim.alpha(), 0.25));
      this.dirty = true;
      return;
    }
    const now = performance.now();
    const dt = Math.max(6, now - (press?.t ?? now - 16)) / 1000;
    if (press) press.t = now;
    this.vel = { x: this.vel.x * 0.6 + (dx / dt) * 0.4, y: this.vel.y * 0.6 + (dy / dt) * 0.4 };
    this.pan(dx, dy);
  };

  private release() {
    const n = this.press?.node;
    if (n) n.fx = n.fy = null;
  }

  private up = (e: PointerEvent) => {
    this.pointers.delete(e.pointerId);
    const press = this.press;
    this.release();
    this.press = null;
    if (!press) return;
    if (!press.moved) {
      this.vel = { x: 0, y: 0 };
      this.cb.onTap(press.hit);
    } else if (this.still || performance.now() - press.t > 90) {
      this.vel = { x: 0, y: 0 }; // the hand had stopped, so the map stays put
    }
    this.dirty = true;
  };
  private cancel = (e: PointerEvent) => {
    this.pointers.delete(e.pointerId);
    this.release();
    this.press = null;
    this.vel = { x: 0, y: 0 };
  };

  private wheel = (e: WheelEvent) => {
    this.tracking = null;
    e.preventDefault();
    const p = this.at(e);
    this.vel = { x: 0, y: 0 };
    const unit = e.deltaMode === 1 ? 18 : 1;
    // Pinch on a trackpad arrives with ctrlKey; sideways scrolling pans.
    if (!e.ctrlKey && Math.abs(e.deltaX) > Math.abs(e.deltaY)) return this.pan(-e.deltaX * unit, -e.deltaY * unit);
    this.zoomBy(Math.exp(-clamp(e.deltaY * unit, -120, 120) * (e.ctrlKey ? 0.01 : 0.0022)), p.x, p.y);
  };

  private key = (e: KeyboardEvent) => {
    this.tracking = null;
    const step = 90;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step],
    };
    if (moves[e.key]) this.pan(...moves[e.key]);
    else if (e.key === "+" || e.key === "=") this.zoomBy(1.3);
    else if (e.key === "-") this.zoomBy(1 / 1.3);
    else if (e.key === "0") this.fit();
    else return;
    this.follow = 11;
    e.preventDefault();
  };

  private miniScale() {
    const b = this.bounds();
    const w = this.mini!.clientWidth;
    const h = this.mini!.clientHeight;
    const k = Math.min(w / (b.x1 - b.x0 + 260), h / (b.y1 - b.y0 + 260));
    return { k, x: w / 2 - ((b.x0 + b.x1) / 2) * k, y: h / 2 - ((b.y0 + b.y1) / 2) * k, w, h };
  }
  private miniJump = (e: PointerEvent) => {
    this.tracking = null;
    const r = this.mini!.getBoundingClientRect();
    const m = this.miniScale();
    const wx = (e.clientX - r.left - m.x) / m.k;
    const wy = (e.clientY - r.top - m.y) / m.k;
    this.vel = { x: 0, y: 0 };
    this.follow = 11;
    this.goal.x = this.w / 2 - wx * this.goal.k;
    this.goal.y = this.h / 2 - wy * this.goal.k;
    this.dirty = true;
  };

  private setHover(hit: Hit, x: number, y: number) {
    if (JSON.stringify(hit) !== JSON.stringify(this.hover)) this.dirty = true;
    this.hover = hit;
    this.canvas.style.cursor = hit ? "pointer" : "";
    this.cb.onHover(hit, x, y);
  }

  private edgeShown(e: Edge) {
    const { lines, selected: s } = this.view;
    const { kind, strength } = e.link;
    if (kind === "Opposing view" ? lines.opposing : strength === 3 ? lines.strong : strength === 2 ? lines.medium : lines.weak) return true;
    return e.link.id === this.view.selectedLink || (!!s && (e.link.a === s || e.link.b === s));
  }

  private hit(px: number, py: number, touch: boolean): Hit {
    const { x, y, k } = this.cam;
    if (smooth(CLUSTER_BELOW, PIECES_ABOVE, k) < 0.5) {
      const c = this.clusters.find((c) => Math.hypot(c.x * k + x - px, c.y * k + y - py) < this.clusterR(c));
      return c ? { type: "topic", topic: c.topic } : null;
    }
    let best: Hit = null;
    let bd = Infinity;
    for (const n of this.nodes) {
      const d = Math.hypot(n.x * k + x - px, n.y * k + y - py) - n.r * Math.max(k, 0.8);
      if (d < (touch ? 16 : 6) && d < bd) {
        bd = d;
        best = { type: "node", id: n.id };
      }
    }
    if (best) return best;
    bd = touch ? 16 : 8;
    for (const e of this.edges) {
      if (!this.edgeShown(e)) continue;
      const ax = e.source.x * k + x, ay = e.source.y * k + y;
      const bx = e.target.x * k + x, by = e.target.y * k + y;
      const len = (bx - ax) ** 2 + (by - ay) ** 2 || 1;
      const t = clamp(((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / len, 0, 1);
      const d = Math.hypot(ax + t * (bx - ax) - px, ay + t * (by - ay) - py);
      if (d < bd) {
        bd = d;
        best = { type: "link", id: e.link.id };
      }
    }
    if (best) return best;
    for (const [id, [l, t, r, b]] of this.boxes) if (px >= l && px <= r && py >= t && py <= b) return { type: "node", id };
    return null;
  }

  /* ---------- drawing ---------- */

  private clusterR(c: Cluster) {
    const { k } = this.cam;
    const gap = Math.min(...this.clusters.map((o) => (o === c ? Infinity : Math.hypot(o.x - c.x, o.y - c.y))));
    return Math.min(Math.max(40, c.r * 0.72 * k), Math.max(12, (gap * k) / 2 - 4));
  }

  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(0.05, (now - this.last) / 1000 || 0.016);
    this.last = now;
    let active = this.dirty;
    this.dirty = false;

    if (this.sim.alpha() > 0.012) {
      this.sim.tick();
      if (this.tracking) this.flyTo(this.tracking);
      active = true;
    } else if (this.tracking && this.nodes.some((n) => n.id === this.tracking)) this.tracking = null;
    const held = this.pointers.size > 0;
    if (!held) {
      if (Math.hypot(this.vel.x, this.vel.y) > 8) {
        this.pan(this.vel.x * dt, this.vel.y * dt);
        const drag = Math.exp(-dt * 5);
        this.vel.x *= drag;
        this.vel.y *= drag;
      }
      const s = this.stray();
      const back = 1 - Math.exp(-dt * 7);
      if (Math.abs(s.x) > 0.5 || Math.abs(s.y) > 0.5) {
        this.goal.x += s.x * back;
        this.goal.y += s.y * back;
      }
    }
    const f = this.still ? 1 : 1 - Math.exp(-dt * this.follow);
    const gap = Math.abs(this.goal.x - this.cam.x) + Math.abs(this.goal.y - this.cam.y) + Math.abs(this.goal.k - this.cam.k) * 500;
    if (gap > 0.05) {
      this.cam.x += (this.goal.x - this.cam.x) * f;
      this.cam.y += (this.goal.y - this.cam.y) * f;
      this.cam.k += (this.goal.k - this.cam.k) * f;
      active = true;
    }
    if (!this.still && this.nodes.some((n) => n.born && now - n.born < 2600)) active = true;
    if (active) {
      this.settleClusters();
      this.draw(now);
      this.drawMini();
    }
  };

  private draw(now: number) {
    const { ctx, theme } = this;
    const { x: ox, y: oy, k } = this.cam;
    const { selected, selectedLink, fresh } = this.view;
    const detail = smooth(CLUSTER_BELOW, PIECES_ABOVE, k);
    const hovered = this.hover?.type === "node" ? this.hover.id : null;
    const hoverLink = this.hover?.type === "link" ? this.hover.id : null;
    ctx.clearRect(0, 0, this.w, this.h);

    const near = new Set<string>();
    if (selected) {
      near.add(selected);
      for (const e of this.edges) {
        if (e.link.a === selected) near.add(e.link.b);
        if (e.link.b === selected) near.add(e.link.a);
      }
    }
    const chosen = this.edges.find((e) => e.link.id === selectedLink);
    if (chosen) near.add(chosen.link.a).add(chosen.link.b);
    const focus = near.size ? null : this.view.focus;
    for (const id of focus ?? []) near.add(id);

    // Dot spacing follows the zoom, halving or doubling to stay readable.
    let step = 14 * k;
    while (step < 9) step *= 2;
    while (step >= 18) step /= 2;
    for (const c of this.clusters) {
      const cx = c.x * k + ox, cy = c.y * k + oy;
      const r = c.r * 1.15 * k + 24;
      if (cx + r < 0 || cy + r < 0 || cx - r > this.w || cy - r > this.h) continue;
      // A halftone: dots pinned to the map that shrink as the topic thins out.
      ctx.fillStyle = c.color;
      ctx.globalAlpha = 0.45;
      for (let gx = Math.ceil(Math.max(0, cx - r) / step - ox / step) * step + ox; gx < Math.min(this.w, cx + r); gx += step)
        for (let gy = Math.ceil(Math.max(0, cy - r) / step - oy / step) * step + oy; gy < Math.min(this.h, cy + r); gy += step) {
          const size = 3.2 * (1 - Math.hypot(gx - cx, gy - cy) / r);
          if (size > 0.5) ctx.fillRect(gx - size / 2, gy - size / 2, size, size);
        }
    }

    ctx.lineCap = "round";
    if (detail > 0.02) {
      const isLit = (l: Link) =>
        l.id === selectedLink || l.id === hoverLink || (!!selected && (l.a === selected || l.b === selected)) || (!!focus && focus.has(l.a) && focus.has(l.b));
      const titles = this.placeTitles(near, hovered, isLit);
      const drawEdges = (strength: number) => {
        for (const e of this.edges) {
          if (!this.edgeShown(e)) continue;
          const { link: l, source: a, target: b } = e;
          const lit = isLit(l);
          const dim = near.size > 0 && !lit;
          ctx.globalAlpha = strength * detail * (dim ? 0.13 : lit ? 1 : l.strength === 3 ? 0.62 : 0.5);
          ctx.strokeStyle = l.kind === "Opposing view" ? theme.oppose : lit ? theme.ink : theme.mid;
          const s = clamp(k, 0.75, 1.5);
          ctx.lineWidth = (l.strength === 3 ? 4.6 : l.strength === 2 ? 1.5 : 2) * s;
          ctx.setLineDash(l.strength === 1 ? [0.1, 6.5 * s] : []);
          ctx.beginPath();
          ctx.moveTo(a.x * k + ox, a.y * k + oy);
          ctx.lineTo(b.x * k + ox, b.y * k + oy);
          ctx.stroke();
        }
      };
      // Lines stay whole but turn faint behind a title, so both can be followed.
      const clipTo = (outside: boolean) => {
        ctx.beginPath();
        if (outside) ctx.rect(0, 0, this.w, this.h);
        for (const { box: [l, t, r, b] } of titles) ctx.rect(l, t, r - l, b - t);
        ctx.clip("evenodd");
      };
      ctx.save();
      clipTo(true);
      drawEdges(1);
      ctx.restore();
      if (titles.length) {
        ctx.save();
        clipTo(false);
        drawEdges(0.35);
        ctx.restore();
      }
      ctx.setLineDash([]);

      const time = Date.now();
      for (const n of this.nodes) {
        const x = n.x * k + ox, y = n.y * k + oy;
        if (x < -80 || y < -80 || x > this.w + 80 || y > this.h + 80) continue;
        const age = n.born ? (now - n.born) / 1000 : 99;
        const pop = this.still ? 1 : 1 - Math.pow(1 - clamp(age / 0.6, 0, 1), 3);
        const r = n.r * Math.max(k, 0.8) * pop;
        const dim = near.size > 0 && !near.has(n.id);
        const isNew = fresh.has(n.id);
        const base = detail * (dim ? 0.3 : 1);

        if (age < 2.6 && !this.still)
          for (const lag of [0, 0.45, 0.9]) {
            const t = (age - lag) / 1.7;
            if (t <= 0 || t >= 1) continue;
            ctx.globalAlpha = base * (1 - t) * 0.55;
            ctx.strokeStyle = n.color;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(x, y, r + t * 70, 0, 7);
            ctx.stroke();
          }

        // Solid backing so links don't show through faded pieces.
        ctx.globalAlpha = detail;
        ctx.fillStyle = theme.paper;
        ctx.beginPath();
        ctx.arc(x, y, r + 2.5, 0, 7);
        ctx.fill();
        ctx.globalAlpha = base * (near.has(n.id) || isNew ? 1 : ageOpacity(n.piece.createdAt, time));
        ctx.fillStyle = n.color;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, 7);
        ctx.fill();

        // One small dot on the rim per extra source folded into this piece.
        const extra = Math.min(6, n.piece.sources.length - 1);
        for (let i = 0; i < extra; i++) {
          const a = -0.9 + i * 0.5;
          ctx.beginPath();
          ctx.arc(x + Math.cos(a) * (r + 6), y + Math.sin(a) * (r + 6), 2.4, 0, 7);
          ctx.fill();
        }
        ctx.globalAlpha = base;
        if (isNew) {
          ctx.strokeStyle = theme.fresh;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(x, y, r + 4.5, 0, 7);
          ctx.stroke();
        }
        if (n.id === selected || n.id === hovered) {
          ctx.strokeStyle = theme.ink;
          ctx.lineWidth = n.id === selected ? 2.5 : 1.5;
          ctx.beginPath();
          ctx.arc(x, y, r + (isNew ? 9 : 5.5), 0, 7);
          ctx.stroke();
        }
      }
      this.drawTitles(detail, titles);
    } else this.boxes.clear();

    if (detail < 0.98) this.drawClusters(1 - detail);
    else this.drawTopicNames(detail);
    ctx.globalAlpha = 1;
  }

  private wrap(text: string, max: number, lines: number): string[] {
    const { ctx } = this;
    const out: string[] = [];
    let cur = "";
    for (const word of text.split(" ")) {
      const next = cur ? `${cur} ${word}` : word;
      if (cur && ctx.measureText(next).width > max) {
        out.push(cur);
        cur = word;
        if (out.length === lines) break;
      } else cur = next;
    }
    if (out.length < lines) out.push(cur);
    else out[lines - 1] = out[lines - 1].replace(/[\s,.;:]+$/, "") + "…";
    return out;
  }

  private titleLines(text: string, max: number, limit: number, strong: boolean) {
    const key = `${max}|${limit}|${strong}|${text}`;
    let got = this.wraps.get(key);
    if (!got) {
      if (this.wraps.size > 4000) this.wraps.clear();
      this.ctx.font = `${strong ? 650 : 500} 12.5px ${FONT}`;
      const lines = this.wrap(text, max, limit);
      got = { lines, w: Math.max(...lines.map((l) => this.ctx.measureText(l).width)), cut: lines.at(-1)!.endsWith("…") };
      this.wraps.set(key, got);
    }
    return got;
  }

  /** Finds each title a clear spot on one of four sides of its piece, most important pieces first. */
  private placeTitles(near: Set<string>, hovered: string | null, isLit: (l: Link) => boolean): Title[] {
    const { x: ox, y: oy, k } = this.cam;
    const { selected, fresh } = this.view;
    this.boxes.clear();
    const rank = (n: Node) =>
      (n.id === selected ? 1000 : 0) + (n.id === hovered ? 900 : 0) + (near.has(n.id) ? 400 : 0) +
      (fresh.has(n.id) ? 60 : 0) + n.degree * 3 + n.piece.useful.length;
    const seen = this.nodes
      .map((n) => ({ n, x: n.x * k + ox, y: n.y * k + oy, r: n.r * Math.max(k, 0.8) }))
      .filter(({ x, y }) => x > -60 && y > -40 && x < this.w + 60 && y < this.h + 10);
    const lines = this.edges
      .filter((e) => this.edgeShown(e))
      .map((e) => ({
        at: [e.source.x * k + ox, e.source.y * k + oy, e.target.x * k + ox, e.target.y * k + oy] as const,
        cost: isLit(e.link) || e.link.kind === "Opposing view" ? 3 : 1,
      }));
    const taken: Box[] = this.clusters.map((c) => {
      const { x, y } = this.nameSpot(c);
      return [x - c.topic.length * 5, y - 20, x + c.topic.length * 5, y];
    });
    const overlaps = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
    const out: Title[] = [];
    for (const spot of seen.sort((a, b) => rank(b.n) - rank(a.n))) {
      const { n, x, y, r } = spot;
      const strong = n.id === selected || n.id === hovered;
      if (near.size && !near.has(n.id) && !strong) continue; // too faint to read beside what's picked out
      const rim = r + 7;
      const boxOn = (side: Side, w: number, h: number): Box => {
        if (side === "right") return [x + rim - 3, y - h / 2, x + rim + w + 3, y + h / 2];
        if (side === "left") return [x - rim - w - 3, y - h / 2, x - rim + 3, y + h / 2];
        const mid = x > 0 && x < this.w ? clamp(x, w / 2 + 6, Math.max(w / 2 + 6, this.w - w / 2 - 6)) : x;
        const top = side === "below" ? y + rim - 1 : y - rim - h + 1;
        return [mid - w / 2 - 3, top, mid + w / 2 + 3, top + h];
      };
      let best: Title | null = null;
      const limit = strong ? 6 : 3;
      // Prefer the usual width and clear space all round, then try harder. Retries never shorten a title.
      for (const gap of [8, 3]) {
        for (const width of [138, 105, 180]) {
          const t = this.titleLines(n.piece.title, width, limit, strong);
          if (t.cut && width !== 138) continue;
          let low = Infinity;
          SIDES.forEach((side, i) => {
            const box = boxOn(side, t.w, t.lines.length * LINE + 2);
            if (x > 0 && x < this.w && (box[0] < 2 || box[2] > this.w - 2)) return;
            if (taken.some((b) => overlaps(box, b))) return;
            if (seen.some((o) => o.n !== n && overlaps(box, [o.x - o.r - gap, o.y - o.r - gap, o.x + o.r + gap, o.y + o.r + gap]))) return;
            const crossed = lines.reduce((sum, l) => sum + inside(box, ...l.at) * l.cost, 0);
            const score = i + crossed * 0.3 - (this.sides.get(n.id) === side ? 4 : 0);
            if (score < low) {
              low = score;
              best = { id: n.id, lines: t.lines, box, side, strong };
            }
          });
          if (best) break;
        }
        if (best) break;
      }
      if (!best && strong) {
        const t = this.titleLines(n.piece.title, 138, limit, true);
        best = { id: n.id, lines: t.lines, box: boxOn("below", t.w, t.lines.length * LINE + 2), side: "below", strong };
      }
      if (!best) continue;
      const done: Title = best;
      out.push(done);
      taken.push(done.box);
      this.boxes.set(n.id, done.box);
      this.sides.set(n.id, done.side);
    }
    return out;
  }

  private drawTitles(alpha: number, titles: Title[]) {
    const { ctx, theme } = this;
    ctx.textBaseline = "top";
    ctx.lineJoin = "round";
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = theme.paper;
    ctx.lineWidth = 4;
    ctx.fillStyle = theme.ink;
    for (const { lines, box, side, strong } of titles) {
      ctx.font = `${strong ? 650 : 500} 12.5px ${FONT}`;
      ctx.textAlign = side === "right" ? "left" : side === "left" ? "right" : "center";
      const x = side === "right" ? box[0] + 3 : side === "left" ? box[2] - 3 : (box[0] + box[2]) / 2;
      lines.forEach((l, i) => {
        ctx.strokeText(l, x, box[1] + 1 + i * LINE);
        ctx.fillText(l, x, box[1] + 1 + i * LINE);
      });
    }
  }

  private nameSpot(c: Cluster) {
    const { x, y, k } = this.cam;
    return { x: c.x * k + x, y: Math.min(...c.nodes.map((n) => n.y - n.r)) * k + y - 16 };
  }

  private drawTopicNames(alpha: number) {
    const { ctx, theme } = this;
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.font = `700 17px ${FONT}`;
    for (const c of this.clusters) {
      const { x, y } = this.nameSpot(c);
      ctx.globalAlpha = alpha * (this.view.selected ? 0.35 : 1);
      ctx.strokeStyle = theme.paper;
      ctx.lineWidth = 5;
      ctx.strokeText(c.topic, x, y);
      ctx.fillStyle = c.color;
      ctx.fillText(c.topic, x, y);
    }
  }

  private drawClusters(alpha: number) {
    const { ctx, theme } = this;
    const { x: ox, y: oy, k } = this.cam;
    // Ties between topics, thicker when more pieces connect them.
    const ties = new Map<string, { a: Cluster; b: Cluster; n: number }>();
    const of = new Map(this.clusters.map((c) => [c.topic, c]));
    for (const e of this.edges) {
      const [a, b] = [e.source.piece.topic, e.target.piece.topic].sort();
      if (a === b || e.link.strength < 2) continue;
      const t = ties.get(`${a}|${b}`) ?? { a: of.get(a)!, b: of.get(b)!, n: 0 };
      t.n += e.link.strength - 1;
      ties.set(`${a}|${b}`, t);
    }
    ctx.strokeStyle = theme.mid;
    for (const { a, b, n } of ties.values()) {
      ctx.globalAlpha = alpha * 0.5;
      ctx.lineWidth = Math.min(8, 1 + n);
      ctx.beginPath();
      ctx.moveTo(a.x * k + ox, a.y * k + oy);
      ctx.lineTo(b.x * k + ox, b.y * k + oy);
      ctx.stroke();
    }
    ctx.textAlign = "center";
    for (const c of this.clusters) {
      const x = c.x * k + ox, y = c.y * k + oy;
      const r = this.clusterR(c);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = theme.paper;
      ctx.beginPath();
      ctx.arc(x, y, r + 3, 0, 7);
      ctx.fill();
      ctx.fillStyle = c.color;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, 7);
      ctx.fill();
      if (c.fresh) {
        ctx.strokeStyle = theme.fresh;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(x, y, r + 5, 0, 7);
        ctx.stroke();
      }
      if (r < 24) continue; // too small to hold a name; the topic list still has it
      ctx.fillStyle = theme.paper;
      ctx.textBaseline = "middle";
      ctx.font = `700 14px ${FONT}`;
      const lines = this.wrap(c.topic, r * 1.7, 2);
      const sub = `${c.nodes.length} ${c.nodes.length === 1 ? "piece" : "pieces"}${c.fresh ? `, ${c.fresh} new` : ""}`;
      const h = lines.length * 16;
      lines.forEach((l, i) => ctx.fillText(l, x, y - h / 2 + i * 16, r * 1.8));
      ctx.font = `500 12px ${FONT}`;
      ctx.fillText(sub, x, y + h / 2 + 3, r * 1.85);
    }
  }

  private drawMini() {
    const ctx = this.mctx;
    if (!ctx || !this.mini?.clientWidth) return;
    const m = this.miniScale();
    ctx.clearRect(0, 0, m.w, m.h);
    for (const n of this.nodes) {
      ctx.fillStyle = this.view.fresh.has(n.id) ? this.theme.fresh : n.color;
      ctx.beginPath();
      ctx.arc(n.x * m.k + m.x, n.y * m.k + m.y, n.id === this.view.selected ? 4 : 2.3, 0, 7);
      ctx.fill();
    }
    if (!this.nodes.length) return;
    const { x, y, k } = this.cam;
    ctx.strokeStyle = this.theme.ink;
    ctx.lineWidth = 1.5;
    ctx.strokeRect((-x / k) * m.k + m.x, (-y / k) * m.k + m.y, (this.w / k) * m.k, (this.h / k) * m.k);
  }
}
