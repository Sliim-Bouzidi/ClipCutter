"use client";

import { useEffect, useRef } from "react";

/**
 * Curved lines in the side margins around a part of the page (put it in a positioned section of the page's column;
 * it reaches as far above and below as className says).
 *
 * Two bunches of wide arcs. On the right, each line comes out from behind the page climbing gently and sweeps up to
 * the top-right; on the left, it comes out and sweeps down to the bottom-left; each bunch fans out away from the
 * page. Each pair is one line passing behind the page; top to bottom they run through the rainbow, orange to
 * indigo, with dim mauve lines between.
 *
 * The light is always moving, one way (towards): soft bright bands drift along every line, so its colour comes and
 * goes; every few seconds a wider wave sweeps across the window and brightens every line it passes; and sparks run
 * along the lines all the time, glowing streaks in the line's own colour with a white tip, each lit on some of its
 * runs and not others. All of it fades out toward the window's sides.
 *
 * Kept light: only the margins are drawn, one pair of canvases each, only as wide as the margin; each line's arc in
 * one stroke whose brightness is a gradient across the margin, the sparks on a canvas above. Runs only while on screen and the tab visible; one
 * still frame with reduced motion. The fades at the top and bottom are a CSS mask.
 *
 * separator: thin lines framing it (the column's edges, a line across one end, a marker where they meet).
 */

const STEP = 3; // px between the points of a line
const SAMPLE = 10; // px between the brightness samples of a line's gradient across a margin
const MIN_MARGIN = 56; // px: narrower margins show nothing (and no frame: see `xl:` below)
const BAND_SPEED = 90; // px a second the bright bands drift along the lines
const WAVE_EVERY = 3.2; // seconds between waves
const WAVE_CROSS = 2.2; // seconds a wave takes to cross the window
const WAVE_GAIN = 1.6; // how much brighter a line is where a wave is
const TRAIL: [number, number] = [70, 190]; // px: a spark's length (each run its own), mostly its line's colour
const LIT = 0.45; // share of a spark's runs on which it shows
const PIECES = 10; // a spark is drawn in this many pieces, each with its own short gradient

// A line as points every STEP px along it, from its far end top-right to its far end bottom-left. right and left:
// the points of its arc in each margin (first, last).
type Line = {
  xs: Float32Array; ys: Float32Array; hue: number; alpha: number; dim: boolean;
  right: [number, number]; left: [number, number]; pace: number; phase: number;
  paths: (Path2D | null)[]; // its arc in each margin (left, right), traced once
};
// A spark: s, its head in px along its way; each run on a line of its own, with its own pace, length and
// brightness; lit, whether it shows on this run.
type Spark = { line: number; s: number; speed: number; trail: number; bright: number; lit: boolean };
type Margin = { lines: CanvasRenderingContext2D; sparks: CanvasRenderingContext2D; canvases: HTMLCanvasElement[]; x: number; w: number };

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const smooth = (a: number, b: number, x: number) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };

// A spark's colour at f (0: the tail, 1: the head): its line's colour growing strong, then white at the tip.
const glow = (hue: number, f: number) => {
  if (f >= 0.88) return "rgba(255,255,255,1)";
  if (f >= 0.7) return `hsla(${hue}, 100%, ${62 + ((f - 0.7) / 0.18) * 33}%, 1)`;
  return `hsla(${hue}, 95%, 60%, ${(f / 0.7) ** 1.4 * 0.95})`;
};

export default function GutterFibres({ className = "", separator = "none", mirror = false, towards = "right" }: {
  className?: string;
  separator?: "top" | "bottom" | "none";
  /** Flipped left for right: the lines sweep down from the top-left to the bottom-right. */
  mirror?: boolean;
  /** Which way the light travels: the sparks, the drifting bands and the waves. */
  towards?: "left" | "right";
}) {
  const band = useRef<HTMLDivElement>(null);
  const canvases = useRef<HTMLCanvasElement[]>([]);

  useEffect(() => {
    const el = band.current;
    const section = el?.parentElement;
    if (!el || !section) return;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const [ll, lsp, rl, rsp] = canvases.current;
    const margins: Margin[] = [[ll, lsp], [rl, rsp]].map(([a, b]) => ({
      lines: a.getContext("2d")!, sparks: b.getContext("2d")!, canvases: [a, b], x: 0, w: 0,
    }));
    const dir = towards === "right" ? 1 : -1;
    let W = 0, H = 0, time = 0;
    let lines: Line[] = [], sparks: Spark[] = [];

    // The point at a fractional index along a line, so a spark glides rather than steps from point to point.
    const px = (l: Line, u: number) => {
      const i = Math.min(Math.floor(u), l.xs.length - 2), f = u - i;
      return [l.xs[i] + (l.xs[i + 1] - l.xs[i]) * f, l.ys[i] + (l.ys[i + 1] - l.ys[i]) * f];
    };
    // From fractional index u0 to u1 (u0 < u1), traced as one path.
    const traceBetween = (c: CanvasRenderingContext2D, l: Line, u0: number, u1: number) => {
      const [x0, y0] = px(l, u0), [x1, y1] = px(l, u1);
      c.beginPath();
      c.moveTo(x0, y0);
      for (let i = Math.floor(u0) + 1; i < u1; i++) c.lineTo(l.xs[i], l.ys[i]);
      c.lineTo(x1, y1);
    };

    // A new run for a spark: any bright line, its own pace, length and brightness, after a pause of its own.
    let bright: number[] = [];
    const run = (sp: Spark, first: boolean) => {
      sp.line = bright[Math.floor(Math.random() * bright.length)];
      const len = (lines[sp.line].xs.length - 1) * STEP;
      sp.speed = rand(0.05, 0.17) * W;
      sp.trail = rand(...TRAIL);
      sp.bright = rand(0.55, 1);
      sp.lit = Math.random() < LIT;
      sp.s = first ? rand(-0.4 * len, len) : -rand(0, len * 0.9);
    };

    // How lit a line is at x, now: a drifting band, a passing wave, the fade toward the window's sides.
    const lightAt = (l: Line, x: number) => {
      const b = 0.5 + 0.5 * Math.sin(x * l.pace - dir * time * l.pace * BAND_SPEED + l.phase);
      const flow = 0.45 + 0.55 * b * b * b;
      const since = time % WAVE_EVERY;
      const crossed = (1.3 * W * since) / WAVE_CROSS;
      const at = dir > 0 ? -0.15 * W + crossed : 1.15 * W - crossed; // the wave's middle
      const near = (x - at) / (0.13 * W);
      const wave = since < WAVE_CROSS * 1.1 ? WAVE_GAIN * Math.exp(-near * near) : 0;
      const sides = smooth(0, 0.07 * W, Math.min(x, W - x));
      return sides * flow * (1 + wave);
    };

    const draw = (dt: number) => {
      if (!lines.length) return;
      if (!reduced) time += dt;
      for (const m of margins) {
        m.lines.clearRect(m.x, 0, m.w, H);
        m.sparks.clearRect(m.x, 0, m.w, H);
      }

      // The lines: each arc in one stroke, its brightness a gradient across the margin sampled every SAMPLE px
      // (the light depends only on how far across the window it is).
      margins.forEach((m, mi) => {
        const c = m.lines, n = Math.max(2, Math.ceil(m.w / SAMPLE));
        for (const l of lines) {
          const path = l.paths[mi];
          if (!path) continue;
          const g = c.createLinearGradient(m.x, 0, m.x + m.w, 0);
          const tint = `hsla(${l.hue}, ${l.dim ? 35 : 75}%, ${l.dim ? 50 : 60}%, `;
          for (let k = 0; k <= n; k++) {
            const alpha = Math.min(0.9, l.alpha * lightAt(l, m.x + (m.w * k) / n));
            g.addColorStop(k / n, `${tint}${alpha.toFixed(3)})`);
          }
          c.strokeStyle = g;
          c.stroke(path);
        }
      });

      // The sparks. A line's points run from its right-hand far end (index 0) to its left-hand one, so a spark going
      // right counts down the indices and one going left counts up.
      for (const sp of sparks) {
        if (!reduced) sp.s += sp.speed * dt;
        let l = lines[sp.line], last = l.xs.length - 1;
        if (sp.s - sp.trail > last * STEP) { run(sp, false); l = lines[sp.line]; last = l.xs.length - 1; }
        if (!sp.lit || sp.s <= 0) continue;
        const at = (d: number) => (dir > 0 ? last - d / STEP : d / STEP); // index d px along its way
        const head = at(sp.s), tail = at(sp.s - sp.trail);
        const a = Math.max(0, Math.min(head, tail)), b = Math.min(last, Math.max(head, tail));
        if (b - a < 0.01) continue;
        const near = Math.min(Math.max(head, 0), last);
        const strength = sp.bright * Math.min(1, 0.55 + 0.45 * lightAt(l, px(l, near)[0]));
        // It eases in as it sets out and out as it ends its run, rather than blinking on and off.
        const ease = smooth(0, 60, sp.s) * smooth(0, 60, last * STEP - (sp.s - sp.trail));
        for (const [m, [ra, rb]] of [[margins[0], l.left], [margins[1], l.right]] as const) {
          if (rb <= ra || b < ra || a > rb) continue; // not in this margin
          const c = m.sparks;
          const per = (head - tail) / PIECES;
          for (let k = 0; k < PIECES; k++) {
            // k = 0: the tail's end; PIECES - 1: the head's. Pieces meet exactly, end to end.
            const u0 = Math.min(Math.max(tail + k * per, a), b), u1 = Math.min(Math.max(tail + (k + 1) * per, a), b);
            if (Math.abs(u1 - u0) < 0.01) continue;
            const [x0, y0] = px(l, u0), [x1, y1] = px(l, u1);
            const g = c.createLinearGradient(x0, y0, x1, y1);
            g.addColorStop(0, glow(l.hue, k / PIECES));
            g.addColorStop(1, glow(l.hue, (k + 1) / PIECES));
            c.strokeStyle = g;
            traceBetween(c, l, Math.min(u0, u1), Math.max(u0, u1));
            // A soft halo, then the streak itself.
            c.globalAlpha = strength * ease * 0.2;
            c.lineWidth = 5;
            c.stroke();
            c.globalAlpha = strength * ease;
            c.lineWidth = 1.5;
            c.stroke();
          }
        }
      }
    };

    const setup = () => {
      const b = el.getBoundingClientRect(), s = section.getBoundingClientRect();
      W = Math.round(b.width); H = Math.round(b.height);
      const lw = Math.floor(s.left - b.left), rw = Math.floor(b.right - s.right);
      margins[0].x = 0; margins[0].w = lw;
      margins[1].x = W - rw; margins[1].w = rw;
      const show = Math.min(lw, rw) >= MIN_MARGIN && H > 0;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      for (const m of margins) {
        for (const c of m.canvases) {
          c.style.display = show ? "" : "none";
          if (!show) continue;
          c.width = Math.round(m.w * dpr); c.height = Math.round(H * dpr);
          c.style.width = `${m.w}px`; c.style.height = `${H}px`;
        }
      }
      lines = []; sparks = [];
      if (!show) return;

      // Each side is a bunch of wide arcs of circles sharing one centre, set back behind the page so a line already
      // climbs a little where it leaves the page's edge, then bends more and more; never upright in the margin.
      //  right: centre above, behind the page; a line leaves the page's edge and sweeps up to the top-right;
      //  left:  centre below, behind the page; a line arrives and sweeps down to the bottom-left.
      // The circles nearest the centre bend fastest, so the bunch fans out away from the page. Behind the page the
      // two halves are joined straight (never seen). The highest line on one side is the highest on the other, so
      // the colours match up: top to bottom, orange, yellow, green, teal, blue, indigo, with dim mauve ones between.
      const u = Math.min(Math.max(Math.min(lw, rw), 180), 380); // the unit of size: the margin, within bounds
      const r0 = 1.6 * u; // the tightest circle
      const back = 0.65 * u; // how far behind the page's edge the centres are
      const spread = Math.min(1.15 * u, H * 0.36); // from the tightest circle to the widest
      // A clear gap between each line (about 14px at the page's edge, a little uneven), scaled to the spread.
      const gaps = Array.from({ length: Math.max(13, Math.round(spread / 14)) }, () => rand(0.8, 1.2));
      const total = gaps.reduce((a, b) => a + b, 0) - gaps[0];
      let acc = 0;
      const offs = gaps.map((g, i) => (acc += i ? g : 0) * (spread / total));
      const xR = W - rw, xL = lw;
      const cxR = xR - back, cxL = xL + back;
      const cyR = H * 0.2 - Math.sqrt(r0 * r0 - back * back); // the top line leaves the right edge at 20%
      const cyL = H * 0.84 + Math.sqrt(r0 * r0 - back * back); // the bottom line arrives at the left edge at 84%
      const count = offs.length;
      for (let n = 0; n < count; n++) {
        const rR = r0 + offs[n]; // right: top line on the tightest circle
        const rL = r0 + spread - offs[n]; // left: bottom line on the tightest circle
        const pts: number[] = [];
        // Right arc, from where it leaves the band (top or right) back to the page's edge. θ from straight down.
        const tR0 = Math.asin(back / rR);
        let tR1 = tR0;
        for (const dt = STEP / rR; tR1 < Math.PI / 2; tR1 += dt) {
          if (cxR + rR * Math.sin(tR1) > W + 4 || cyR + rR * Math.cos(tR1) < -4) break;
        }
        for (let t = tR1; t > tR0; t -= STEP / rR) pts.push(cxR + rR * Math.sin(t), cyR + rR * Math.cos(t));
        pts.push(xR, cyR + rR * Math.cos(tR0));
        const right: [number, number] = [0, pts.length / 2 - 1];
        // Behind the page, from the right edge to the left one.
        const tL0 = Math.asin(back / rL);
        const ax = xR, ay = cyR + rR * Math.cos(tR0), bx = xL, by = cyL - rL * Math.cos(tL0);
        const nM = Math.ceil(Math.hypot(ax - bx, ay - by) / STEP);
        for (let i = 1; i < nM; i++) pts.push(ax + ((bx - ax) * i) / nM, ay + ((by - ay) * i) / nM);
        // Left arc, from the page's edge out to where it leaves the band (left or bottom). θ from straight up.
        const leftFrom = pts.length / 2;
        for (let t = tL0; t < Math.PI / 2; t += STEP / rL) {
          const x = cxL - rL * Math.sin(t), y = cyL - rL * Math.cos(t);
          pts.push(x, y);
          if (x < -4 || y > H + 4) break;
        }
        const len = pts.length / 2, last = len - 1;
        const xs = new Float32Array(len), ys = new Float32Array(len);
        for (let i = 0; i < len; i++) {
          // Mirrored: flipped left for right, and read backwards, so it runs from its far end bottom-right to its
          // far end top-left: index 0 is still its right-hand end.
          const j = mirror ? last - i : i;
          xs[i] = mirror ? W - pts[2 * j] : pts[2 * j];
          ys[i] = pts[2 * j + 1];
        }
        const arcs: [number, number][] = [right, [leftFrom, last]];
        const [onRight, onLeft] = mirror
          ? [[last - arcs[1][1], last - arcs[1][0]], [last - arcs[0][1], last - arcs[0][0]]] as [number, number][]
          : arcs;
        const f = n / (count - 1);
        const dim = Math.random() < 0.28;
        lines.push({
          xs, ys,
          hue: dim ? rand(285, 330) : 28 + f * 222 + rand(-10, 10),
          alpha: dim ? rand(0.15, 0.24) : rand(0.34, 0.6),
          dim,
          right: onRight, left: onLeft, paths: [],
          pace: (2 * Math.PI) / ((W / 3) * rand(0.8, 1.25)), // bands about a third of the window apart
          phase: rand(0, 2 * Math.PI),
        });
      }

      for (const m of margins) {
        for (const c of [m.lines, m.sparks]) {
          c.setTransform(dpr, 0, 0, dpr, -m.x * dpr, 0); // the band's coordinates, shifted to this margin
          c.lineJoin = "round";
        }
        m.lines.lineWidth = 1;
        m.lines.lineCap = "butt";
        m.sparks.lineCap = "butt"; // pieces meet end to end: no brighter dots where they join
      }
      for (const l of lines) {
        l.paths = [l.left, l.right].map(([a, b]) => {
          if (b <= a) return null;
          const path = new Path2D();
          path.moveTo(l.xs[a], l.ys[a]);
          for (let i = a + 1; i <= b; i++) path.lineTo(l.xs[i], l.ys[i]);
          return path;
        });
      }
      // About one spark for each line, on the bright ones, spread along them.
      bright = lines.map((l, i) => (l.dim ? -1 : i)).filter((i) => i >= 0);
      if (bright.length) {
        for (let k = 0; k < lines.length; k++) {
          const sp: Spark = { line: 0, s: 0, speed: 0, trail: 0, bright: 0, lit: false };
          run(sp, true);
          sparks.push(sp);
        }
      }
      if (reduced) time = 1.3; // a still frame with a wave going by
      draw(0);
    };

    // Runs only while the band is on screen.
    let raf = 0, prev = 0;
    const tick = (now: number) => {
      draw(Math.min((now - prev) / 1000, 0.05)); // back from a hidden tab: carry on, don't jump
      prev = now;
      raf = requestAnimationFrame(tick);
    };
    const onScreen = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(raf);
      raf = 0;
      if (entry.isIntersecting && !reduced) { prev = performance.now(); raf = requestAnimationFrame(tick); }
    });
    onScreen.observe(el);

    setup();
    let t = 0;
    const resized = new ResizeObserver(() => { clearTimeout(t); t = window.setTimeout(setup, 150); });
    resized.observe(el);
    return () => { cancelAnimationFrame(raf); clearTimeout(t); onScreen.disconnect(); resized.disconnect(); };
  }, [mirror, towards]);

  const set = (i: number) => (c: HTMLCanvasElement | null) => { if (c) canvases.current[i] = c; };
  // The lines fade out at the top and bottom of the band.
  const fade = "[mask-image:linear-gradient(to_bottom,transparent,black_15%,black_85%,transparent)]";
  // The column's edges: half its width (72rem, or the window less its 1rem margins) each side of the middle.
  const edge = "calc(50% - min(36rem, 50vw - 1rem))";
  return (
    // As wide as the window (the html clips the extra width), around the section.
    <div ref={band} aria-hidden className={`pointer-events-none absolute left-1/2 -z-10 w-screen -translate-x-1/2 ${className}`}>
      <div className={`absolute inset-y-0 left-0 ${fade}`}>
        <canvas ref={set(0)} className="block" />
        <canvas ref={set(1)} className="absolute inset-0 block" />
      </div>
      <div className={`absolute inset-y-0 right-0 ${fade}`}>
        <canvas ref={set(2)} className="block" />
        <canvas ref={set(3)} className="absolute inset-0 block" />
      </div>
      {separator !== "none" && (
        <div className="hidden xl:block">
          <span className="absolute inset-y-0 w-px bg-white/10" style={{ left: edge }} />
          <span className="absolute inset-y-0 w-px bg-white/10" style={{ right: edge }} />
          <span className={`absolute inset-x-0 h-px bg-white/10 ${separator === "top" ? "top-0" : "bottom-0"}`} />
          {[{ left: edge }, { right: edge }].map((pos, i) => (
            <span key={i} className={`absolute size-2 rotate-45 border border-white/25 bg-background
              ${separator === "top" ? "-top-1" : "-bottom-1"} ${i ? "translate-x-1/2" : "-translate-x-1/2"}`} style={pos} />
          ))}
        </div>
      )}
    </div>
  );
}
