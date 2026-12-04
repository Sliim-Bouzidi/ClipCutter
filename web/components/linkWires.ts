// The wires of "How Clip Cutter reads a link" (LinkRouter), drawn on one canvas over the picture: thin lines from
// box to box, and the light that runs along one. The light is a short streak, see-through at its tail, coloured,
// then white at its tip. When it reaches the box at the end of its wire it splits in two, runs both ways round just
// outside that box's border and dies out as the two halves meet on the far side, as if the box had been jolted.

type Pt = { x: number; y: number };
type Rgb = [number, number, number];
type Box = { x: number; y: number; w: number; h: number };

export type WireEnds = { from: Element; to: Element; down?: boolean };

const STREAK = 64; // the light's length along a wire, px
const ROUND = 96; // how far along the wire it would have gone while it runs round the box (it goes half way round)
const OUT = 1.5; // the light runs this far outside the box's border
const CORE = 2, HALO = 6, HALO_ALPHA = 0.16;
const STOPS = 8; // colour stops per drawn piece of light
const WIRE = "rgba(255,255,255,0.12)", LIT = 0.28; // a wire, and how much brighter once the light has gone along it

/** The light along a wire, then round its box: green, then the given colour, white at the tip. */
export const GREEN: Rgb = [31, 230, 90];
const WHITE: Rgb = [255, 255, 255];

export function hex(c: string): Rgb {
  const n = parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// Easing: cubic-bezier(.76, 0, .24, 1), slow off, fast through the middle, slowing as it lands.
function bezier(x1: number, y1: number, x2: number, y2: number) {
  const at = (a: number, b: number, t: number) => 3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3;
  return (x: number) => {
    let lo = 0, hi = 1;
    for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (at(x1, x2, m) < x) lo = m; else hi = m; }
    return at(y1, y2, (lo + hi) / 2);
  };
}
const ease = bezier(0.76, 0, 0.24, 1);

// The point in time (0..1) where the eased value reaches v.
function when(v: number) {
  let lo = 0, hi = 1;
  for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (ease(m) < v) lo = m; else hi = m; }
  return (lo + hi) / 2;
}

const length = (pts: Pt[]) => pts.reduce((n, p, i) => (i ? n + Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y) : 0), 0);

function pointAt(pts: Pt[], d: number): Pt {
  let run = 0;
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i - 1], q = pts[i], len = Math.hypot(q.x - p.x, q.y - p.y);
    if (len && run + len >= d) { const t = Math.max(0, (d - run) / len); return { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t }; }
    run += len;
  }
  return pts[pts.length - 1];
}

// Traces the line from distance a to distance b along it.
function trace(ctx: CanvasRenderingContext2D, pts: Pt[], a: number, b: number) {
  ctx.beginPath();
  let run = 0, first = true;
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i - 1], q = pts[i], len = Math.hypot(q.x - p.x, q.y - p.y), start = run;
    run += len;
    if (!len || run < a) continue;
    if (start > b) break;
    const s = Math.max(0, (a - start) / len), e = Math.min(1, (b - start) / len);
    if (first) { ctx.moveTo(p.x + (q.x - p.x) * s, p.y + (q.y - p.y) * s); first = false; }
    ctx.lineTo(p.x + (q.x - p.x) * e, p.y + (q.y - p.y) * e);
  }
}

// A smooth curve from a to b: a's right side to b's left when b is mostly to the right, else (and always when down)
// a's bottom to the middle of b's top.
function curve(a: Box, b: Box, down = false): Pt[] {
  let p0: Pt, p1: Pt, c0: Pt, c1: Pt;
  const across = !down && b.x - (a.x + a.w) > Math.abs(b.y + b.h / 2 - (a.y + a.h / 2)) * 0.5;
  if (across) {
    p0 = { x: a.x + a.w, y: a.y + a.h / 2 }; p1 = { x: b.x, y: b.y + b.h / 2 };
    const d = (p1.x - p0.x) / 2;
    c0 = { x: p0.x + d, y: p0.y }; c1 = { x: p1.x - d, y: p1.y };
  } else {
    p0 = { x: a.x + a.w / 2, y: a.y + a.h }; p1 = { x: b.x + b.w / 2, y: b.y };
    const d = (p1.y - p0.y) * (down ? 0.75 : 0.5); // down: a deeper S, so it curves gently into the box
    c0 = { x: p0.x, y: p0.y + d }; c1 = { x: p1.x, y: p1.y - d };
  }
  return Array.from({ length: 33 }, (_, i) => {
    const t = i / 32, u = 1 - t;
    return {
      x: u ** 3 * p0.x + 3 * u * u * t * c0.x + 3 * u * t * t * c1.x + t ** 3 * p1.x,
      y: u ** 3 * p0.y + 3 * u * u * t * c0.y + 3 * u * t * t * c1.y + t ** 3 * p1.y,
    };
  });
}

// The line round a box, just outside its border, from the point nearest p: one way round and the other.
function round(b: Box, radius: number, p: Pt): { ways: [Pt[], Pt[]]; centre: Pt } {
  const x = b.x - OUT, y = b.y - OUT, w = b.w + 2 * OUT, h = b.h + 2 * OUT, r = Math.min(radius + OUT, w / 2, h / 2);
  const arc = (cx: number, cy: number, a0: number) => Array.from({ length: 9 }, (_, i) => {
    const a = a0 + (i / 8) * (Math.PI / 2);
    return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
  });
  // Corners, with the straight sides cut in steps so the line can start close to where the wire meets it.
  const side = (a: Pt, c: Pt) => Array.from({ length: 12 }, (_, i) => ({ x: a.x + (c.x - a.x) * (i / 12), y: a.y + (c.y - a.y) * (i / 12) }));
  const tr = arc(x + w - r, y + r, -Math.PI / 2), br = arc(x + w - r, y + h - r, 0);
  const bl = arc(x + r, y + h - r, Math.PI / 2), tl = arc(x + r, y + r, Math.PI);
  const pts = [
    ...side(tl[8], tr[0]), ...tr, ...side(tr[8], br[0]), ...br, ...side(br[8], bl[0]), ...bl, ...side(bl[8], tl[0]), ...tl,
  ];
  let i = 0;
  pts.forEach((q, n) => { if (Math.hypot(q.x - p.x, q.y - p.y) < Math.hypot(pts[i].x - p.x, pts[i].y - p.y)) i = n; });
  const loop = [...pts.slice(i), ...pts.slice(0, i + 1)];
  return { ways: [loop, [...loop].reverse()], centre: { x: x + w / 2, y: y + h / 2 } };
}

function mix(colors: Rgb[], t: number, alpha: number) {
  const f = Math.min(Math.max(t, 0) * (colors.length - 1), colors.length - 1.0001), i = Math.floor(f), k = f - i;
  const c = colors[i].map((v, n) => Math.round(v + (colors[i + 1][n] - v) * k));
  return `rgba(${c.join(",")},${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}

type Wire = { ends: WireEnds; pts: Pt[]; reach: number; lit: number; to: number };
type Run = { wire: Wire; start: number; time: number; colors: Rgb[] };

/** Draws the wires between the stage's boxes on its canvas; run() sends the light along one. */
export function wires(stage: HTMLElement, canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d")!;
  const all = new Map<string, Wire>();
  const runs = new Set<Run>();
  let frame = 0, last = 0;

  const box = (n: Element): Box => {
    const o = stage.getBoundingClientRect(), r = n.getBoundingClientRect();
    return { x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height };
  };
  const place = (w: Wire) => {
    w.pts = curve(box(w.ends.from), box(w.ends.to), w.ends.down);
    w.reach = length(w.pts);
  };

  function layout() {
    const r = stage.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(r.width * dpr);
    canvas.height = Math.round(r.height * dpr);
    canvas.style.width = `${r.width}px`;
    canvas.style.height = `${r.height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const w of all.values()) place(w);
    draw(performance.now());
  }

  // One piece of light, from distance a to b along a line, fading in from its tail (t0) to its tip (t1).
  function piece(pts: Pt[], a: number, b: number, t0: number, t1: number, fade: number, colors: Rgb[], centre?: Pt) {
    if (b - a < 0.5) return;
    const at = Array.from({ length: STOPS + 1 }, (_, i) => pointAt(pts, a + ((b - a) * i) / STOPS));
    let g: CanvasGradient, pos: (p: Pt) => number;
    if (centre) {
      // Round a box: a gradient by angle about its middle, its seam opposite this piece.
      const mid = at[STOPS / 2], seam = Math.atan2(mid.y - centre.y, mid.x - centre.x) + Math.PI;
      g = ctx.createConicGradient(seam, centre.x, centre.y);
      pos = (p) => ((((Math.atan2(p.y - centre.y, p.x - centre.x) - seam) / (2 * Math.PI)) % 1) + 1) % 1;
    } else {
      const s = at[0], e = at[STOPS], dx = e.x - s.x, dy = e.y - s.y, dd = dx * dx + dy * dy || 1;
      g = ctx.createLinearGradient(s.x, s.y, e.x, e.y);
      pos = (p) => Math.min(1, Math.max(0, ((p.x - s.x) * dx + (p.y - s.y) * dy) / dd));
    }
    at.forEach((p, i) => { const t = t0 + ((t1 - t0) * i) / STOPS; g.addColorStop(pos(p), mix(colors, t, fade * t)); });
    ctx.strokeStyle = g;
    trace(ctx, pts, a, b);
    ctx.globalAlpha = HALO_ALPHA; ctx.lineWidth = HALO; ctx.stroke();
    ctx.globalAlpha = 1; ctx.lineWidth = CORE; ctx.stroke();
  }

  function draw(now: number) {
    cancelAnimationFrame(frame); // drawn now: the frame waiting is not needed
    const r = stage.getBoundingClientRect(), dt = last ? Math.min(now - last, 100) : 0;
    last = now;
    ctx.clearRect(0, 0, r.width, r.height);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = 1;
    for (const w of all.values()) {
      w.lit += Math.sign(w.to - w.lit) * Math.min(Math.abs(w.to - w.lit), dt / 400);
      ctx.strokeStyle = WIRE;
      trace(ctx, w.pts, 0, w.reach);
      ctx.stroke();
      if (w.lit > 0) { ctx.strokeStyle = `rgba(255,255,255,${(LIT * w.lit).toFixed(3)})`; ctx.stroke(); }
    }
    for (const run of runs) {
      const { wire: w, colors } = run, p = Math.min((now - run.start) / run.time, 1);
      const head = -STREAK + (STREAK + w.reach + ROUND) * ease(p), tail = head - STREAK;
      const gone = Math.max(0, head - w.reach) / ROUND, fade = 1 - gone * gone;
      const t = (d: number) => (d - tail) / STREAK;
      const a = Math.max(tail, 0), b = Math.min(head, w.reach);
      piece(w.pts, a, b, t(a), t(b), fade, colors);
      if (head > w.reach) {
        // Round the box it reached, measured now: it may be growing.
        const to = w.ends.to, radius = parseFloat(getComputedStyle(to).borderTopLeftRadius) || 0;
        const { ways, centre } = round(box(to), radius, w.pts[w.pts.length - 1]);
        const k = length(ways[0]) / 2 / ROUND, from = Math.max(tail, w.reach);
        for (const way of ways) piece(way, (from - w.reach) * k, (head - w.reach) * k, t(from), 1, fade, colors, centre);
      }
      if (p >= 1) runs.delete(run);
    }
    const moving = runs.size > 0 || [...all.values()].some((w) => w.lit !== w.to);
    frame = moving ? requestAnimationFrame(draw) : 0;
    if (!moving) last = 0;
  }

  const wake = () => { if (!frame) frame = requestAnimationFrame(draw); };

  const watch = new ResizeObserver(layout);
  watch.observe(stage);

  return {
    /** Sets the wires, by name. */
    set(ends: Record<string, WireEnds>) {
      all.clear();
      for (const [key, e] of Object.entries(ends)) {
        const w: Wire = { ends: e, pts: [], reach: 0, lit: 0, to: 0 };
        place(w);
        all.set(key, w);
        watch.observe(e.to);
      }
      layout();
    },
    /** Which wires the light has gone along (they fade a little brighter). */
    lit(keys: Record<string, boolean>) {
      for (const [key, w] of all) w.to = keys[key] ? 1 : 0;
      wake();
    },
    /** Sends the light along a wire, reaching its box land ms from now. */
    run(key: string, land: number, colors: Rgb[]) {
      const w = all.get(key);
      if (!w) return;
      const time = land / when((STREAK + w.reach) / (STREAK + w.reach + ROUND));
      runs.add({ wire: w, start: performance.now(), time, colors: [...colors, WHITE] });
      wake();
    },
    /** Stops any light on its way. */
    stop() { runs.clear(); wake(); },
    destroy() { watch.disconnect(); cancelAnimationFrame(frame); },
  };
}
