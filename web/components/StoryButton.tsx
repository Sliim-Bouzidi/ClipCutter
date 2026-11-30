"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { LogoMark } from "./Logo";

/**
 * The app's main actions, with a small story on hover:
 *   rest:  a pill with its label and a dot on the right (a recording light).
 *   hover: the dot floods the pill with the other colour; the label falls out tilted while `hoverLabel` drops
 *          in; the dot becomes a round knob with `icon`; optionally a `bubble` pops by the cursor.
 *   leave: the same, played back (CSS transitions on one hover state: see .cc-story in globals.css).
 * Variants: "brand" (green pill that floods black, for the green actions) and "dark" (dark pill that floods
 * green). Disabled or busy buttons stay still.
 */
type Common = {
  label: React.ReactNode;
  hoverLabel: string;
  icon: React.ReactNode;
  /** A word that pops by the cursor ("Snip!"), with the logo. */
  bubble?: string;
  variant?: "brand" | "dark";
  size?: "md" | "lg";
  /** Busy (loading): shown as is, no story. */
  busy?: boolean;
  className?: string;
  title?: string;
};
type AsButton = Common & { href?: undefined; type?: "button" | "submit"; disabled?: boolean; onClick?: () => void };
type AsLink = Common & { href: string; download?: string; internal?: boolean };

export default function StoryButton(props: AsButton | AsLink) {
  const { label, hoverLabel, icon, bubble, variant = "brand", size = "md", busy, className = "", title } = props;
  const ref = useRef<HTMLElement>(null);
  const [at, setAt] = useState({ x: 0, y: 0 });
  const follow = bubble ? (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    setAt({ x: e.clientX - r.left, y: e.clientY - r.top });
  } : undefined;
  const still = busy || (props.href === undefined && props.disabled);

  const classes = `cc-story cc-story-${variant} cc-story-${size} ${still ? "cc-story-still" : ""} group relative inline-flex items-center
    rounded-full font-semibold outline-none ring-1 focus-visible:ring-2 focus-visible:ring-brand disabled:cursor-not-allowed
    disabled:opacity-40 ${className}`;
  const inner = (
    <>
      <span aria-hidden className="cc-story-fill absolute inset-0 rounded-full" />
      <span className="relative grid min-w-0 flex-1 overflow-hidden py-1 pr-4 text-left">
        <span className="cc-story-out col-start-1 row-start-1 truncate">{label}</span>
        <span aria-hidden className="cc-story-in col-start-1 row-start-1 truncate">{hoverLabel}</span>
      </span>
      <span aria-hidden className="cc-story-slot relative grid shrink-0 place-items-center">
        <span className="cc-story-dot absolute rounded-full" />
        <span className="cc-story-knob absolute grid place-items-center rounded-full">
          <span className="cc-story-icon grid place-items-center">{icon}</span>
        </span>
      </span>
      {bubble && (
        <span aria-hidden className="cc-story-bubble pointer-events-none absolute z-10 flex items-center gap-1.5 rounded-full
          bg-white py-1 pr-2.5 pl-1 text-xs font-semibold whitespace-nowrap text-black shadow-lg"
          style={{ left: at.x + 14, top: at.y + 16 }}>
          <span className="grid size-5 place-items-center rounded-full bg-black"><LogoMark className="size-3.5" /></span>
          {bubble}
        </span>
      )}
    </>
  );

  if (props.href !== undefined) {
    if (props.internal) {
      return (
        <Link ref={ref as React.Ref<HTMLAnchorElement>} href={props.href} title={title} className={classes}
          onPointerEnter={follow} onPointerMove={follow}>{inner}</Link>
      );
    }
    return (
      <a ref={ref as React.Ref<HTMLAnchorElement>} href={props.href} download={props.download} title={title} className={classes}
        onPointerEnter={follow} onPointerMove={follow}>{inner}</a>
    );
  }
  return (
    <button ref={ref as React.Ref<HTMLButtonElement>} type={props.type ?? "button"} disabled={props.disabled} onClick={props.onClick}
      title={title} className={classes} onPointerEnter={follow} onPointerMove={follow}>{inner}</button>
  );
}

/** Icons for the knobs (stroke, currentColor). */
const svg = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2.2, strokeLinecap: "round",
  strokeLinejoin: "round", "aria-hidden": true } as const;
export const ScissorsIcon = () => (
  <svg {...svg}><circle cx="6" cy="6" r="3" /><path d="M8.12 8.12 20 20" /><circle cx="6" cy="18" r="3" /><path d="M8.12 15.88 20 4" /></svg>
);
export const DownloadIcon = () => (
  <svg {...svg}><path d="M12 4v11" /><path d="m7 10 5 5 5-5" /><path d="M5 20h14" /></svg>
);
export const SearchIcon = () => (
  <svg {...svg}><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></svg>
);
