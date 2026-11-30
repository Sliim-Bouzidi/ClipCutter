"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { LogoMark } from "./Logo";

/**
 * "Cut a clip" on the expired-clip page, with a small story on hover:
 *   rest:  a dark pill, "Cut a clip", and a green dot (a recording light).
 *   hover: the dot floods the button green; "Cut a clip" falls out tilted while "Cut it again" drops in; the dot
 *          becomes a black round button with scissors; a "Snip!" bubble pops by the cursor.
 *   leave: the same, played back.
 * Everything is CSS transitions on one hover state (see .cc-again in globals.css), so leaving mid-way reverses.
 */
export default function CutAgainButton({ className = "" }: { className?: string }) {
  const ref = useRef<HTMLAnchorElement>(null);
  const [bubble, setBubble] = useState({ x: 0, y: 0 });
  const follow = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    setBubble({ x: e.clientX - r.left, y: e.clientY - r.top });
  };

  return (
    <Link ref={ref} href="/" onPointerEnter={follow} onPointerMove={follow}
      className={`cc-again group relative inline-flex h-14 items-center rounded-full bg-[#111] pr-2 pl-7 text-base font-semibold
        text-white ring-1 ring-white/10 outline-none focus-visible:ring-2 focus-visible:ring-brand ${className}`}>
      {/* The green that floods the button, growing out of the dot. */}
      <span aria-hidden className="cc-again-fill absolute inset-0 rounded-full bg-brand" />

      {/* Two labels in one grid cell (the button is as wide as the longer one): one falls out, one drops in. */}
      <span className="relative grid overflow-hidden py-1 pr-5">
        <span className="cc-again-out col-start-1 row-start-1">Cut a clip</span>
        <span aria-hidden className="cc-again-in col-start-1 row-start-1 text-black">Cut it again</span>
      </span>

      {/* The dot, which becomes a black round button with scissors. */}
      <span aria-hidden className="relative grid size-10 place-items-center">
        <span className="cc-again-dot absolute size-2.5 rounded-full bg-brand" />
        <span className="cc-again-knob absolute grid size-10 place-items-center rounded-full bg-black text-brand">
          <svg viewBox="0 0 24 24" className="cc-again-scissors size-5" fill="none" stroke="currentColor" strokeWidth="2.2"
            strokeLinecap="round" strokeLinejoin="round">
            <circle cx="6" cy="6" r="3" />
            <path d="M8.12 8.12 20 20" />
            <circle cx="6" cy="18" r="3" />
            <path d="M8.12 15.88 20 4" />
          </svg>
        </span>
      </span>

      {/* "Snip!" by the cursor. */}
      <span aria-hidden className="cc-again-bubble pointer-events-none absolute z-10 flex items-center gap-1.5 rounded-full bg-white
        py-1 pr-2.5 pl-1 text-xs font-semibold whitespace-nowrap text-black shadow-lg"
        style={{ left: bubble.x + 14, top: bubble.y + 16 }}>
        <span className="grid size-5 place-items-center rounded-full bg-black">
          <LogoMark className="size-3.5" />
        </span>
        Snip!
      </span>
    </Link>
  );
}
