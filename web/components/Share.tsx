"use client";

import { DropdownMenu } from "radix-ui";
import { useEffect, useRef, useState } from "react";

// Brand marks as inline SVG (lucide no longer ships brand icons). Paths: Simple Icons (CC0).
const X_PATH =
  "M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z";
const FACEBOOK_PATH =
  "M9.101 23.691v-7.98H6.627v-3.667h2.474v-1.58c0-4.085 1.848-5.978 5.858-5.978.401 0 .955.042 1.468.103a8.68 8.68 0 0 1 1.141.195v3.325a8.623 8.623 0 0 0-.653-.036 26.805 26.805 0 0 0-.733-.009c-.707 0-1.259.096-1.675.309a1.686 1.686 0 0 0-.679.622c-.258.42-.374.995-.374 1.752v1.297h3.919l-.386 2.103-.287 1.564h-3.246v8.245C19.396 23.238 24 18.179 24 12.044c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.628 3.874 10.35 9.101 11.647Z";
const REDDIT_PATH =
  "M12 0C5.373 0 0 5.373 0 12c0 3.314 1.343 6.314 3.515 8.485l-2.286 2.286A.72.72 0 0 0 1.738 24H12c6.627 0 12-5.373 12-12S18.627 0 12 0Zm4.388 3.199a1.999 1.999 0 1 1-1.947 2.46v.002a2.368 2.368 0 0 0-2.032 2.341v.007c1.776.067 3.4.567 4.686 1.363a2.802 2.802 0 1 1 2.908 4.753c-.088 3.256-3.637 5.876-7.997 5.876-4.361 0-7.905-2.617-7.998-5.87a2.8 2.8 0 0 1 1.189-5.34c.645 0 1.239.218 1.712.585 1.275-.79 2.881-1.291 4.64-1.365v-.01a3.229 3.229 0 0 1 2.88-3.207 2 2 0 0 1 1.959-1.595Zm-8.085 8.376c-.784 0-1.459.78-1.506 1.797-.047 1.016.64 1.429 1.426 1.429.786 0 1.371-.369 1.418-1.385.047-1.017-.553-1.841-1.338-1.841Zm7.406 0c-.786 0-1.385.824-1.338 1.841.047 1.017.634 1.385 1.418 1.385.785 0 1.473-.413 1.426-1.429-.046-1.017-.721-1.797-1.506-1.797Zm-3.703 4.013c-.974 0-1.907.048-2.77.135a.222.222 0 0 0-.183.305 3.199 3.199 0 0 0 2.953 1.964 3.2 3.2 0 0 0 2.953-1.964.222.222 0 0 0-.184-.305 27.75 27.75 0 0 0-2.769-.135Z";

const svg = { viewBox: "0 0 24 24", "aria-hidden": true } as const;
const line = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" } as const;

function ShareIcon() {
  return (
    <svg {...svg} {...line} className="size-4">
      <path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7" /><path d="m16 6-4-4-4 4" /><path d="M12 2v13" />
    </svg>
  );
}
function CheckIcon() {
  return <svg {...svg} {...line} strokeWidth={2.5} className="size-4"><path d="M20 6 9 17l-5-5" /></svg>;
}
function LinkIcon() {
  return (
    <svg {...svg} {...line} className="size-4">
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </svg>
  );
}
function MoreIcon() {
  return (
    <svg {...svg} {...line} className="size-4">
      <circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" />
    </svg>
  );
}

/** Copies text; "copied" stays true for 2 s so the button can say so. */
function useCopy() {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Older browsers / non-secure pages: the classic hidden-textarea route.
      const t = Object.assign(document.createElement("textarea"), { value: text });
      document.body.append(t);
      t.select();
      document.execCommand("copy");
      t.remove();
    }
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 2000);
  }
  return { copied, copy };
}

const ITEM =
  "flex cursor-default items-center gap-3 rounded-md px-2.5 py-2 outline-none select-none transition-colors " +
  "focus:bg-white/[0.07] focus:text-white";

/**
 * Share one finished clip: a menu with Copy link, X, Facebook, Reddit and (where the device has one) the
 * system share sheet. The link opens the clip's own page, /c/<job>/<n>.
 */
export function ClipShareButton({ path, name }: { path: string; name: string }) {
  const { copied, copy } = useCopy();
  const [url, setUrl] = useState(path);
  const [native, setNative] = useState(false);
  useEffect(() => {
    setUrl(new URL(path, window.location.origin).toString());
    setNative(typeof navigator.share === "function");
  }, [path]);

  const text = `${name} · cut with Clip Cutter`;
  const open = (href: string) => window.open(href, "_blank", "noopener,noreferrer");
  const networks = [
    { label: "X", path: X_PATH, color: "text-white",
      href: `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}` },
    { label: "Facebook", path: FACEBOOK_PATH, color: "text-[#3b82f6]",
      href: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}` },
    { label: "Reddit", path: REDDIT_PATH, color: "text-[#ff5700]",
      href: `https://www.reddit.com/submit?url=${encodeURIComponent(url)}&title=${encodeURIComponent(name)}` },
  ];

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button type="button"
          className={`btn-ghost inline-flex items-center gap-1.5 data-[state=open]:bg-white/5 ${copied ? "border-brand/50 text-brand-light" : ""}`}>
          <span key={copied ? "y" : "n"} className="cc-pop inline-flex">{copied ? <CheckIcon /> : <ShareIcon />}</span>
          {copied ? "Link copied" : "Share"}
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={8}
          className="cc-pop z-50 w-56 rounded-xl border border-white/10 bg-zinc-900/95 p-1.5 text-sm text-zinc-200 shadow-2xl shadow-black/50 backdrop-blur">
          <DropdownMenu.Item className={ITEM} onSelect={() => copy(url)}>
            <span className="grid size-7 place-items-center rounded-full bg-brand/15 text-brand"><LinkIcon /></span>
            Copy link
          </DropdownMenu.Item>
          <DropdownMenu.Separator className="my-1 h-px bg-white/5" />
          {networks.map((n) => (
            <DropdownMenu.Item key={n.label} className={ITEM} onSelect={() => open(n.href)}>
              <span className={`grid size-7 place-items-center rounded-full bg-white/[0.06] ${n.color}`}>
                <svg {...svg} className="size-[15px]" fill="currentColor"><path d={n.path} /></svg>
              </span>
              {n.label}
            </DropdownMenu.Item>
          ))}
          {native && (
            <DropdownMenu.Item className={ITEM}
              onSelect={() => navigator.share({ title: name, text, url }).catch(() => {})}>
              <span className="grid size-7 place-items-center rounded-full bg-white/[0.06] text-zinc-300"><MoreIcon /></span>
              More…
            </DropdownMenu.Item>
          )}
          <p className="px-2.5 pt-1.5 pb-1 text-[11px] leading-snug text-zinc-500">
            The link works while the clip exists (about 1 hour).
          </p>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
