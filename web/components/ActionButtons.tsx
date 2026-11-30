"use client";

// The home page's main actions, each with its own small story on hover (styles: "Action buttons" in globals.css).
//   Load:     film being loaded: sprocket strips slide in along the edges and run, a reel turns. While the link
//             is checked the film keeps running (instead of a spinner).
//   Cut:      the button itself gets cut: scissors run across its middle, the cut opens behind them and the two
//             halves part a little; they close again on leave.
//   Download: the file drops in: an arrow falls into a tray, which squashes as it lands, again and again.
// Busy or disabled buttons stay still (except Load's running film while checking).

const svg = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2.2, strokeLinecap: "round",
  strokeLinejoin: "round", "aria-hidden": true } as const;

export function LoadButton({ busy, disabled, className = "" }: { busy: boolean; disabled: boolean; className?: string }) {
  return (
    <button type="submit" disabled={disabled} data-busy={busy || undefined}
      className={`btn-primary cc-load relative overflow-hidden ${className}`}>
      <span aria-hidden className="cc-load-film cc-load-film-top" />
      <span aria-hidden className="cc-load-film cc-load-film-bottom" />
      <span className="relative inline-flex items-center gap-2">
        {/* A film reel: hub, five holes, and the film running off it. */}
        <svg {...svg} strokeWidth={2} className="cc-load-reel size-[1.1em]">
          <circle cx="12" cy="12" r="9" />
          <circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" />
          {[0, 72, 144, 216, 288].map((a) => (
            <circle key={a} cx={12 + 4.6 * Math.sin((a * Math.PI) / 180)} cy={12 - 4.6 * Math.cos((a * Math.PI) / 180)}
              r="1.6" />
          ))}
        </svg>
        {busy ? "Checking…" : "Load"}
      </span>
    </button>
  );
}

export function CutButton({ label, disabled, busy, onClick }: {
  label: string;
  disabled: boolean;
  busy: boolean;
  onClick: () => void;
}) {
  // The button is drawn as two halves (each with the whole label, clipped to its half), so it can come apart.
  const half = (part: "top" | "bottom") => (
    <span aria-hidden className={`cc-cut-half cc-cut-${part}`}>
      <span className="cc-cut-label">{label}</span>
    </span>
  );
  return (
    <button type="button" disabled={disabled} data-still={busy || disabled || undefined} onClick={onClick}
      className="cc-cut relative block h-14 w-full rounded-lg text-lg font-semibold text-black outline-none
        focus-visible:ring-2 focus-visible:ring-brand/60 disabled:cursor-not-allowed disabled:opacity-40">
      <span className="sr-only">{label}</span>
      <span aria-hidden className="cc-cut-gap" />
      {half("top")}
      {half("bottom")}
      <svg {...svg} className="cc-cut-scissors">
        <circle cx="6" cy="6" r="3" />
        <path d="M8.12 8.12 20 20" />
        <circle cx="6" cy="18" r="3" />
        <path d="M8.12 15.88 20 4" />
      </svg>
    </button>
  );
}

export function DownloadButton({ href, download, label }: { href: string; download: string; label: string }) {
  return (
    <a href={href} download={download} className="btn-primary cc-down gap-2">
      <span aria-hidden className="cc-down-icon relative inline-block size-[1.15em]">
        <svg {...svg} className="cc-down-arrow absolute inset-0 size-full"><path d="M12 3.5v11" /><path d="m7.5 10 4.5 4.5 4.5-4.5" /></svg>
        <svg {...svg} className="cc-down-tray absolute inset-0 size-full"><path d="M4.5 19.5h15" /></svg>
      </span>
      {label}
    </a>
  );
}
