"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { LogoMark } from "@/components/Logo";
import { GREEN, hex, wires as drawWires } from "@/components/linkWires";
import SharpFrame from "@/components/SharpFrame";

/**
 * "How Clip Cutter reads a link": a few example links on the left, and on the right a small picture of what happens
 * to one, played over and over. The link types itself into the site, Load is pressed, the wire to Clip Cutter
 * brightens, the checks fill in (platform, live or not, how far back, what gets downloaded), and the wire to the
 * platform it belongs to brightens as that platform lights up. Then the next example. Clip Cutter itself stays still.
 *
 * The wires are drawn from where the boxes really are, so the picture can reflow (one row on wide screens, stacked
 * on narrow ones). It plays only while on screen; with reduced motion it shows each example's end state, and the
 * examples change only when picked.
 */

type Site = "twitch" | "kick" | "youtube";

// The platforms' marks (simple-icons paths, 24×24) and colours.
const SITES: Record<Site, { name: string; color: string; path: string }> = {
  kick: {
    name: "Kick", color: "#53fc18",
    path: "M1.333 0h8v5.333H12V2.667h2.667V0h8v8H20v2.667h-2.667v2.666H20V16h2.667v8h-8v-2.667H12v-2.666H9.333V24h-8Z",
  },
  twitch: {
    name: "Twitch", color: "#a970ff",
    path: "M11.571 4.714h1.715v5.143H11.57zm4.715 0H18v5.143h-1.714zM6 0L1.714 4.286v15.428h5.143V24l4.286-4.286h3.428L22.286 12V0zm14.571 11.143l-3.428 3.428h-3.429l-3 3v-3H6.857V1.714h13.714Z",
  },
  youtube: {
    name: "YouTube", color: "#ff3b3b",
    path: "M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z",
  },
};
const ORDER: Site[] = ["kick", "twitch", "youtube"];

const EXAMPLES: {
  site: Site; tab: string; line: ReactNode; link: string; host: string; badge: string; live: boolean;
  checks: [string, string][];
}[] = [
  {
    site: "twitch", tab: "Live on Twitch", live: true, badge: "Live",
    line: <>A stream that is still going: clip any moment since it started, almost 2 hours back.</>,
    link: "https://www.twitch.tv/somestreamer", host: "twitch.tv",
    checks: [["Platform", "Twitch"], ["Status", "Live · 1:58:40"], ["Reach", "Since it started"], ["Download", "Only your 0:30"]],
  },
  {
    site: "kick", tab: "Past broadcast on Kick", live: false, badge: "VOD",
    line: <>A past broadcast: pick any part of it and get it in up to 1080p60.</>,
    link: "https://kick.com/somestreamer/videos/1a2b3c", host: "kick.com",
    checks: [["Platform", "Kick"], ["Status", "VOD · 3:12:05"], ["Reach", "The whole broadcast"], ["Download", "Only your 1:00"]],
  },
  {
    site: "youtube", tab: "Live on YouTube", live: true, badge: "Live",
    line: <>A YouTube stream that never stops: clip anything from the last 12 hours.</>,
    link: "https://www.youtube.com/live/q7Xp2mVb9sE", host: "youtube.com",
    checks: [["Platform", "YouTube"], ["Status", "Live · 24/7"], ["Reach", "The last 12 hours"], ["Download", "Only your 2:00"]],
  },
];

// The steps of one example, in order: the link is typed, Load is pressed, the light runs to Clip Cutter (in), reaches
// it and runs on down to the checks (hit), reaches them and they fill in (read), runs to the platform (route) and
// reaches it (hold).
const STEPS = ["type", "load", "in", "hit", "read", "route", "hold"] as const;
type Step = (typeof STEPS)[number];

const TYPE_MS = 38; // per character of the link
const HOLD_MS = 3200; // how long the answer stays up before the next example
// How long the light takes to reach the box at the end of each wire.
const IN_MS = 520, DOWN_MS = 440, OUT_MS = 520;
const MINT = hex("#6cf295");

function Mark({ site, className = "size-4" }: { site: Site; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" fill={SITES[site].color}>
      <path d={SITES[site].path} />
    </svg>
  );
}

export default function LinkRouter() {
  const [active, setActive] = useState(0);
  const [run, setRun] = useState(0); // bumped to play the same example again
  const [typed, setTyped] = useState(0);
  const [step, setStep] = useState<Step>("type");
  const [visible, setVisible] = useState(false);
  const [reduced, setReduced] = useState(false);

  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const lines = useRef<ReturnType<typeof drawWires> | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const table = useRef<HTMLDListElement>(null);
  const hub = useRef<HTMLDivElement>(null);
  const pills = useRef<Partial<Record<Site, HTMLLIElement | null>>>({});

  const ex = EXAMPLES[active];
  const at = STEPS.indexOf(step);
  const hit = at >= STEPS.indexOf("hit"); // the light has reached Clip Cutter
  const read = at >= STEPS.indexOf("read"); // the checks are in
  const routed = at >= STEPS.indexOf("hold"); // the platform is lit

  // Plays only while on screen; reduced motion shows the end state.
  useEffect(() => {
    setReduced(matchMedia("(prefers-reduced-motion: reduce)").matches);
    const el = stage.current;
    if (!el) return;
    const seen = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { rootMargin: "0px 0px -10% 0px" });
    seen.observe(el);
    return () => seen.disconnect();
  }, []);

  // The wires, drawn from where the boxes are: the site to Clip Cutter, Clip Cutter down to the checks and on to
  // each platform.
  useEffect(() => {
    const el = stage.current, c = canvas.current, from = hub.current;
    if (!el || !c || !from || !card.current || !table.current) return;
    const w = drawWires(el, c);
    const ends: Parameters<typeof w.set>[0] = {
      in: { from: card.current, to: from },
      down: { from, to: table.current, down: true },
    };
    for (const s of ORDER) { const p = pills.current[s]; if (p) ends[s] = { from, to: p }; }
    w.set(ends);
    lines.current = w;
    return () => { w.destroy(); lines.current = null; };
  }, []);

  // The light, step by step; the wires it has gone along stay a little brighter. The platform is knocked as the
  // light reaches it (Clip Cutter stays still).
  useEffect(() => {
    const w = lines.current;
    if (!w) return;
    w.lit({ in: hit, down: read, [ex.site]: routed });
    if (reduced) return;
    const platform = hex(SITES[ex.site].color);
    if (step === "type") w.stop();
    if (step === "in") w.run("in", IN_MS, [GREEN, MINT]);
    if (step === "hit") w.run("down", DOWN_MS, [GREEN, MINT]);
    if (step === "route") w.run(ex.site, OUT_MS, [GREEN, platform]);
    if (step === "hold") {
      // The wires always come in from the left, so the knock is sideways.
      pills.current[ex.site]?.animate([0, 3, -1, 0].map((v) => ({ transform: `translateX(${v}px)` })),
        { duration: 260, easing: "cubic-bezier(0.165, 0.84, 0.44, 1)" });
    }
  }, [step, ex.site, hit, read, routed, reduced]);

  // One example's run: type, load, read, route, hold; then the next.
  useEffect(() => {
    const link = EXAMPLES[active].link;
    if (reduced) { setTyped(link.length); setStep("hold"); return; }
    setTyped(0);
    setStep("type");
    if (!visible) return;
    const timers: number[] = [];
    const later = (ms: number, fn: () => void) => timers.push(window.setTimeout(fn, ms));
    let t = 300;
    for (let i = 1; i <= link.length; i++) later(t + i * TYPE_MS, () => setTyped(i));
    t += link.length * TYPE_MS + 350;
    later(t, () => setStep("load")); t += 260;
    later(t, () => setStep("in")); t += IN_MS;
    later(t, () => setStep("hit")); t += DOWN_MS;
    later(t, () => setStep("read")); t += 800;
    later(t, () => setStep("route")); t += OUT_MS;
    later(t, () => setStep("hold")); t += HOLD_MS;
    later(t, () => setActive((a) => (a + 1) % EXAMPLES.length));
    return () => timers.forEach(clearTimeout);
  }, [active, run, visible, reduced]);

  const pick = (i: number) => { setActive(i); setRun((r) => r + 1); };

  // The typed link, its platform's part tinted once it has been read.
  const shown = ex.link.slice(0, typed);
  const h0 = ex.link.indexOf(ex.host), h1 = h0 + ex.host.length;
  const color = SITES[ex.site].color;

  return (
    // The words on top (the explanation, and the examples beside it on wide screens), and the picture below them
    // across the whole width, so its boxes have room between them.
    // In a sharp frame (cut corners, a stepped edge, a light running round it), behind everything in it.
    <section aria-labelledby="link-router-title" className="relative space-y-14 p-6 sm:p-10 lg:p-14">
      <SharpFrame tint className="inset-0 -z-10" />
      <div className="grid items-start gap-10 lg:grid-cols-2 lg:gap-16">
        <div className="space-y-6">
          <p className="font-mono text-[11px] tracking-[0.2em] text-brand uppercase">Kick · Twitch · YouTube</p>
          <h2 id="link-router-title" className="text-3xl leading-tight font-bold tracking-tight sm:text-4xl">
            How Clip Cutter reads a link
          </h2>
          <p className="leading-relaxed text-zinc-400">
            Paste a link from Kick, Twitch or YouTube. Clip Cutter works out the platform, whether the stream is still
            live and how far back you can go, then downloads only the seconds you pick.
          </p>
        </div>
        <ol className="space-y-1 border-l border-white/10 lg:mt-8">
          {EXAMPLES.map((e, i) => {
            const on = i === active;
            return (
              <li key={e.tab}>
                <button type="button" aria-pressed={on} onClick={() => pick(i)}
                  className={`relative -ml-px block w-full border-l py-2.5 pl-4 text-left transition-colors duration-300
                    ${on ? "border-white" : "border-transparent hover:border-white/30"}`}>
                  <span className={`flex items-center gap-2 font-semibold ${on ? "text-white" : "text-zinc-500"}`}>
                    <Mark site={e.site} className={`size-3.5 transition-opacity ${on ? "" : "opacity-50"}`} />
                    {e.tab}
                  </span>
                  <span className={`grid transition-[grid-template-rows,opacity] duration-500 ease-[var(--cc-out)]
                    ${on ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}>
                    <span className="overflow-hidden">
                      <span className="block pt-1.5 text-sm leading-relaxed text-zinc-400">{e.line}</span>
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>

      <div className="mx-auto max-w-4xl">
        <div ref={stage} aria-hidden="true" className="relative select-none">
          <canvas ref={canvas} className="pointer-events-none absolute inset-0" />

          <div className="relative grid grid-cols-[minmax(0,1fr)] items-center gap-x-12 gap-y-10 md:grid-cols-[minmax(0,1fr)_auto_auto] md:gap-y-14
            lg:gap-x-16">
            {/* The site, with the link going in. */}
            <div ref={card} className="rounded-xl border border-white/10 bg-zinc-950 p-5 shadow-2xl shadow-black/50">
              <p className="flex items-center gap-1.5 text-[11px] text-zinc-500">
                <i className="size-1.5 rounded-full bg-white/15" /><i className="size-1.5 rounded-full bg-white/15" />
                <i className="size-1.5 rounded-full bg-white/15" />
                <LogoMark className="ml-2 size-3.5" />
                clip-cutter.app
              </p>
              <div className="mt-4 flex items-center gap-2">
                <p className="min-h-[2.25rem] min-w-0 flex-1 truncate rounded-lg border border-white/10 bg-black/40 px-3 py-2
                  font-mono text-[12.5px] text-zinc-200">
                  {shown.slice(0, Math.min(typed, h0))}
                  <span className="transition-colors duration-500" style={{ color: read ? color : undefined }}>
                    {shown.slice(h0, h1)}
                  </span>
                  {shown.slice(h1)}
                  {step === "type" && !reduced && <span className="ml-px inline-block h-3.5 w-px translate-y-0.5 animate-pulse bg-zinc-300" />}
                </p>
                <span className={`shrink-0 rounded-full bg-brand px-3.5 py-2 text-xs font-semibold text-black transition
                  duration-200 ${step === "load" ? "scale-90 brightness-125" : ""}`}>
                  Load →
                </span>
              </div>
            </div>

            {/* Clip Cutter with the platforms beside it, on every screen: on narrow ones the two sit in a row of
                their own between the site and the checks (on wider ones they are columns of the grid), so the wires
                always go across to the platforms, never between or behind them. */}
            <div className="flex items-center justify-center gap-8 md:contents">
              {/* Clip Cutter. */}
              <div ref={hub} className={`grid size-12 shrink-0 place-items-center rounded-2xl border bg-zinc-950 transition
                duration-500 md:mx-auto md:size-14
                ${hit ? "border-white/25 shadow-[0_0_20px_rgba(255,255,255,0.08)]"
                  : "border-white/10"}`}>
                <LogoMark className="size-7 md:size-8" />
              </div>

              {/* The platforms. */}
              <ul className="flex min-w-[9.5rem] flex-col items-start gap-3 md:min-w-40 md:gap-4">
                <li className="hidden w-full text-[11px] text-zinc-500 md:block">Platform</li>
                {ORDER.map((s) => {
                  const on = routed && s === ex.site;
                  const ink = on && !reduced ? "cc-ink" : ""; // the colour sweep, once, as it lights up
                  return (
                    // At rest the whole pill is faint, on black with a fine ring. Lit, it lifts: a lighter fill, a
                    // brighter ring and a soft shadow, everything in it at full strength, its badge grown in and a
                    // sweep of the light's colours across its text. Solid, so a wire behind it never shows through.
                    <li key={s} ref={(n) => { pills.current[s] = n; }}
                      className={`relative flex h-10 items-center gap-2.5 rounded-full px-3.5 text-sm font-medium
                        whitespace-nowrap text-zinc-100 transition-[background-color,box-shadow] duration-[280ms]
                        ease-[cubic-bezier(0.165,0.84,0.44,1)] *:transition-opacity *:duration-[280ms]
                        *:ease-[cubic-bezier(0.165,0.84,0.44,1)]
                        ${on ? "bg-[#141416] shadow-[0_0_0_1px_#38383e,0_1px_2px_rgba(0,0,0,0.3),0_6px_14px_-4px_rgba(0,0,0,0.6)] *:opacity-100"
                          : "bg-black shadow-[0_0_0_1px_#2e2e33] *:opacity-45"}`}
                      style={{ "--cc-ink": SITES[s].color } as CSSProperties}>
                      <Mark site={s} className="size-4 shrink-0" />
                      <b className="font-medium"><span key={`${ink}${active}${run}`} className={ink}>{SITES[s].name}</span></b>
                      {/* Grows out of nothing as the light lands: quickly, then gently (it pushes the pill wider). */}
                      <em className={`overflow-hidden rounded-full py-0.5 text-[11.5px] leading-4 font-medium not-italic
                        transition-[max-width,margin-left,padding,opacity] duration-[360ms]
                        ease-[cubic-bezier(0.165,0.84,0.44,1)]
                        ${on ? "ml-0 max-w-[120px] px-2 opacity-100" : "-ml-2.5 max-w-0 px-0 opacity-0"}`}
                        style={{ color: SITES[s].color, background: `${SITES[s].color}24` }}>
                        <span key={`${ink}${active}${run}`} className={ink}>{ex.badge}</span>
                      </em>
                    </li>
                  );
                })}
              </ul>
            </div>

            {/* What it worked out. */}
            <div className="mx-auto w-full max-w-md md:col-span-3">
              {/* One row after another: the row brightens for a moment, its dot ticks in and its value comes into
                  focus. */}
              <dl ref={table} className="divide-y divide-white/[0.06] overflow-hidden rounded-xl border border-white/10
                bg-zinc-900/60 text-sm">
                {ex.checks.map(([k, v], n) => {
                  const after = { animationDelay: `${n * 140}ms` };
                  return (
                    <div key={`${k}${read}`} className={`flex items-center gap-3 px-4 py-2.5 ${read ? "cc-row-read" : ""}`}
                      style={after}>
                      <span className={`size-1.5 shrink-0 rounded-full ${read ? "cc-tick bg-brand" : "bg-white/15"}`} style={after} />
                      <dt className="text-zinc-400">{k}</dt>
                      <dd className={`ml-auto font-medium text-white ${read ? "cc-focus-in" : "opacity-0"}`} style={after}>
                        {v}
                      </dd>
                    </div>
                  );
                })}
              </dl>
            </div>
          </div>
        </div>
        <p className="mt-6 text-center text-xs text-zinc-600">Examples. Each link is looked up when you press Load.</p>
      </div>
    </section>
  );
}
