"use client";

import { ArrowRightIcon, ScissorsIcon } from "./solar/linear";

// The home page's main actions, each with its own hover (styles: "Action buttons" in globals.css). Icons: Solar
// Linear (the player's icon set, without the "Broken" gaps).
//   Load: glide-over. The arrow glides out on the right and back in on the left, nudging the label over.
//         While the link is checked, two round arrows chase each other in its place (LoadingArrows).
//   Cut:  blur-lift. The label's letters lift away one after another, blurring, while the new ones rise in;
//         the scissors spin once, blurred.
// Download uses StoryButton (the dot that floods the button). Busy or disabled buttons stay still.

// Two curved arrows on one circle, chasing each other round (a steady clockwise turn). Each arc swells from a
// thin round tail to a thick base under its arrowhead; a thin outline in the same colour rounds every corner.
const R = 7.2; // arc radius, in a 24 x 24 box
function arrowPath(from: number, to: number): string {
  const rad = (d: number) => (d * Math.PI) / 180;
  const at = (deg: number, r: number) => [12 + r * Math.sin(rad(deg)), 12 - r * Math.cos(rad(deg))];
  const steps = 14;
  const outer: number[][] = [];
  const inner: number[][] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const deg = from + (to - from) * t;
    const w = 0.4 + 1.35 * t; // tail -> head
    outer.push(at(deg, R + w / 2));
    inner.push(at(deg, R - w / 2));
  }
  // The head: a triangle at the arc's end, its tip one step further along the circle.
  const base = 3.2;
  const [ox, oy] = at(to, R + base / 2 + 0.6);
  const [ix, iy] = at(to, R - base / 2 - 0.6);
  const [tx, ty] = at(to + 26, R);
  const pt = (p: number[]) => `${p[0].toFixed(2)} ${p[1].toFixed(2)}`;
  return [
    `M${pt(inner[0])}`,
    ...inner.slice(1).map((p) => `L${pt(p)}`),
    `L${pt([ix, iy])} L${pt([tx, ty])} L${pt([ox, oy])}`,
    ...outer.slice().reverse().map((p) => `L${pt(p)}`),
    "Z",
  ].join(" ");
}
const ARROWS = [arrowPath(28, 148), arrowPath(208, 328)];

export function LoadingArrows({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={`cc-turn ${className}`}>
      {ARROWS.map((d) => (
        <path key={d} d={d} fill="currentColor" stroke="currentColor" strokeWidth={0.9} strokeLinejoin="round"
          strokeLinecap="round" />
      ))}
    </svg>
  );
}

export function LoadButton({ busy, disabled, className = "" }: { busy: boolean; disabled: boolean; className?: string }) {
  return (
    <button type="submit" disabled={disabled} data-busy={busy || undefined}
      className={`btn-primary cc-glide relative overflow-hidden ${className}`}>
      <span className="inline-flex items-center">
        <span aria-hidden className="cc-glide-slot cc-glide-left"><ArrowRightIcon className="size-[1.05em] [stroke-width:2.75]" /></span>
        <span>{busy ? "Checking" : "Load"}</span>
        <span aria-hidden className="cc-glide-slot cc-glide-right">
          {busy ? <LoadingArrows className="size-[1.15em]" /> : <ArrowRightIcon className="size-[1.05em] [stroke-width:2.75]" />}
        </span>
      </span>
    </button>
  );
}

/** A word as letters that can move one after another (spaces kept as such). */
function Letters({ text, className }: { text: string; className: string }) {
  return (
    <span aria-hidden className={`${className} whitespace-pre`}>
      {[...text].map((ch, i) => (
        <span key={i} className="cc-lift-char inline-block" style={{ "--i": i } as React.CSSProperties}>{ch}</span>
      ))}
    </span>
  );
}

export function CutButton({ label, hoverLabel, disabled, busy, onClick }: {
  label: string;
  hoverLabel: string;
  disabled: boolean;
  busy: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" disabled={disabled} data-still={busy || disabled || undefined} onClick={onClick}
      className="btn-primary cc-lift w-full gap-2.5 overflow-hidden py-3 text-lg">
      <span className="sr-only">{label}</span>
      <ScissorsIcon className="cc-vortex-icon size-5" />
      <span className="grid">
        <Letters text={label} className="cc-lift-out col-start-1 row-start-1" />
        <Letters text={hoverLabel} className="cc-lift-in col-start-1 row-start-1" />
      </span>
    </button>
  );
}
