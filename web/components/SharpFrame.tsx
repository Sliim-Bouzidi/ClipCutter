"use client";

import { useEffect, useRef, useState } from "react";

/**
 * A sharp frame round a section: a thin white line with its corners cut off at 45° (two big cuts, two small), a
 * step up in its top edge, four fading green slashes before the step, and a green light that runs round it every few seconds (not with reduced motion). mirror: flipped left to right. tint: a faint fill
 * inside it, in place of a box's background.
 *
 * Fills the box it is given (className places it); drawn to that box's size.
 */
export default function SharpFrame({ mirror = false, tint = false, className = "" }:
  { mirror?: boolean; tint?: boolean; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const drawn = !!size;

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // The light: a short streak goes once round (the path's length counts as 1000), fades, rests, again.
  useEffect(() => {
    const el = box.current;
    if (!el || !drawn || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const runs = [...el.querySelectorAll<SVGPathElement>("[data-run]")].map((p) => p.animate([
      { strokeDashoffset: 1000, opacity: 0, offset: 0 },
      { opacity: 1, offset: 0.04 },
      { opacity: 1, offset: 0.55 },
      { strokeDashoffset: 0, opacity: 0, offset: 0.62 },
      { strokeDashoffset: 0, opacity: 0, offset: 1 },
    ], { duration: 6500, delay: 800, iterations: Infinity, easing: "cubic-bezier(0.45, 0, 0.25, 1)" }));
    return () => runs.forEach((a) => a.cancel());
  }, [drawn]);

  let shape: { edge: string; slashes: string[] } | null = null;
  if (size && size.w > 0) {
    const { w, h } = size;
    const c = Math.min(56, w * 0.06, h * 0.16); // the big cut corners (top left, bottom right)
    const k = Math.min(18, c * 0.4); // the small ones (top right, bottom left)
    const s = 20; // the step in the top edge: low on the left, up to the right
    const t = Math.round(w * 0.42); // where it steps
    const pts: [number, number][] = [
      [0, c + s], [c, s], [t, s], [t + s, 0], [w - k, 0], [w, k], [w, h - c], [w - c, h], [k, h], [0, h - k],
    ];
    const at = (p: [number, number]) => `${p[0]} ${p[1]}`;
    const edge = `M${pts.map(at).join(" L")} Z`;
    // Four slashes, fading, on the low part of the top edge just before its step.
    const slashes = [64, 48, 32, 16].map((d) => {
      const x = t - d;
      return `M${x} ${s - 4} L${x + 8} ${s - 4} L${x + 15} ${s - 14} L${x + 7} ${s - 14} Z`;
    });
    shape = { edge, slashes };
  }

  return (
    // m-0: never pushed about by its parent's spacing between children (it is not one of them).
    <div ref={box} aria-hidden="true" className={`pointer-events-none absolute m-0 ${className}`}>
      {shape && size && (
        <svg width={size.w} height={size.h} className="absolute inset-0 overflow-visible" fill="none"
          style={mirror ? { transform: "scaleX(-1)" } : undefined}>
          {tint && <path d={shape.edge} fill="rgba(255,255,255,0.015)" />}
          <path d={shape.edge} stroke="#fff" strokeOpacity="0.22" strokeWidth="1" strokeLinejoin="miter" />
          {shape.slashes.map((d, n) => <path key={d} d={d} fill="#1fe65a" fillOpacity={0.9 - n * 0.25} />)}
          {/* The light that runs round it: a soft wide pass under a thin bright one. Hidden until it runs. */}
          <path data-run d={shape.edge} pathLength={1000} strokeDasharray="90 910" opacity="0" stroke="#1fe65a"
            strokeWidth="8" strokeOpacity="0.45" strokeLinejoin="miter" />
          <path data-run d={shape.edge} pathLength={1000} strokeDasharray="90 910" opacity="0" stroke="#fff"
            strokeWidth="2" strokeLinejoin="miter" />
        </svg>
      )}
    </div>
  );
}
