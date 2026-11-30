"use client";

import { ArrowRightIcon, ScissorsIcon } from "./solar/linear";

// The home page's main actions, each with its own hover (styles: "Action buttons" in globals.css). Icons: Solar
// Linear (the player's icon set, without the "Broken" gaps).
//   Load: glide-over. The arrow glides out on the right and back in on the left, nudging the label over.
//         While the link is checked, a small bar spins in its place (no spinner).
//   Cut:  blur-lift. The label's letters lift away one after another, blurring, while the new ones rise in;
//         the scissors spin once, blurred.
// Download uses StoryButton (the dot that floods the button). Busy or disabled buttons stay still.

export function LoadButton({ busy, disabled, className = "" }: { busy: boolean; disabled: boolean; className?: string }) {
  return (
    <button type="submit" disabled={disabled} data-busy={busy || undefined}
      className={`btn-primary cc-glide relative overflow-hidden ${className}`}>
      <span className="inline-flex items-center">
        <span aria-hidden className="cc-glide-slot cc-glide-left"><ArrowRightIcon className="size-[1.05em] [stroke-width:2.75]" /></span>
        <span>{busy ? "Checking" : "Load"}</span>
        <span aria-hidden className="cc-glide-slot cc-glide-right">
          {busy ? <span className="cc-vortex-bar" /> : <ArrowRightIcon className="size-[1.05em] [stroke-width:2.75]" />}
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
