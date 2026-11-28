import { useId } from "react";
import { Poppins } from "next/font/google";

const wordmark = Poppins({ subsets: ["latin"], weight: ["700"] });

export const BRAND_GREEN = "#1fe65a";

// Clip Cutter mark: a neon-green hexagon split by a diagonal cut, with a play triangle cut out.
export function LogoMark({ className = "h-8 w-8" }: { className?: string }) {
  const id = useId();
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <defs>
        <mask id={id}>
          <rect width="64" height="64" fill="#fff" />
          <path d="M35.5 0 L40.5 0 L28.5 64 L23.5 64 Z" fill="#000" />
          <path d="M24.5 23 Q24.5 20.5 26.7 21.8 L40.5 30.3 Q42.7 32 40.5 33.7 L26.7 42.2 Q24.5 43.5 24.5 41 Z"
            fill="#000" />
        </mask>
      </defs>
      <polygon points="32,9 54,19 54,45 32,55 10,45 10,19" fill={BRAND_GREEN} stroke={BRAND_GREEN}
        strokeWidth="9" strokeLinejoin="round" mask={`url(#${id})`} />
    </svg>
  );
}

/** Full logo. `tone="light"` = for light backgrounds ("Clip" in black). */
export function Logo({ tone = "dark", className = "" }: { tone?: "dark" | "light"; className?: string }) {
  return (
    <span className={`flex items-center gap-2 ${className}`}>
      <LogoMark className="h-8 w-8" />
      <span className={`${wordmark.className} text-[1.35rem] leading-none tracking-tight`}>
        <span className={tone === "dark" ? "text-white" : "text-black"}>Clip</span>
        <span style={{ color: BRAND_GREEN }}>Cutter</span>
      </span>
    </span>
  );
}
