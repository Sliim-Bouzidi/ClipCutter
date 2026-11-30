"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { formatTime } from "@/lib/time";

// YouTube's own embedded player (IFrame Player API) plus a trim bar to pick a clip's start and end.
// The video streams from YouTube to the visitor: picking costs this server nothing. The cut itself is still
// made by the server, frame-exact, from the times picked here.

type YTPlayer = {
  getCurrentTime(): number;
  getDuration(): number;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  playVideo(): void;
  pauseVideo(): void;
  getPlayerState(): number;
  /** Live: the wall-clock time (epoch seconds) of the frame shown. Not in every player version. */
  getMediaReferenceTime?(): number;
  destroy(): void;
};
type YTNamespace = {
  Player: new (el: HTMLElement, opts: Record<string, unknown>) => YTPlayer;
  PlayerState: { PLAYING: number; PAUSED: number; ENDED: number };
};
declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApi: Promise<YTNamespace> | null = null;
function loadYouTubeApi(): Promise<YTNamespace> {
  if (ytApi) return ytApi;
  ytApi = new Promise((resolve) => {
    if (window.YT?.Player) return resolve(window.YT);
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previous?.();
      resolve(window.YT!);
    };
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    s.async = true;
    document.head.append(s);
  });
  return ytApi;
}

const MIN_CLIP = 1;
const round = (t: number) => Math.round(t * 10) / 10;
/** How often the video follows a handle while it is dragged (each seek makes YouTube fetch video). */
const SEEK_EVERY_MS = 150;

export type ScrubberClip = { id: number; label: string };
type Edge = "start" | "end";

export default function YouTubeScrubber({
  videoId, length, live, streamStart, earliest, start, end, maxClip, fmt, clips, activeId, onSelectClip, onChange,
  onUnavailable,
}: {
  videoId: string;
  /** Video length now, in the clip clock (for a live stream: where it is now, growing). */
  length: number;
  live: boolean;
  /** Live: when the stream started (epoch seconds), the origin of the clip clock. */
  streamStart: number | null;
  /** Live: the oldest moment the server can still cut (null: from 0). */
  earliest: number | null;
  start: number | null;
  end: number | null;
  maxClip: number;
  /** Clip clock -> what the page shows (h:mm:ss, or time of day for a live stream). */
  fmt: (seconds: number) => string;
  clips: ScrubberClip[];
  activeId: number;
  onSelectClip: (id: number) => void;
  onChange: (range: { start: number; end: number }) => void;
  onUnavailable: (reason: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const player = useRef<YTPlayer | null>(null);
  const [ready, setReady] = useState(false);
  const [playhead, setPlayhead] = useState(0);
  const [playing, setPlaying] = useState(false);
  const playUntil = useRef<number | null>(null);

  // The bar's range: the whole video, or for a live stream the part the server can still reach.
  const lo = live && earliest !== null ? Math.max(0, earliest) : 0;
  const hi = Math.max(lo + MIN_CLIP, length);

  // Live: YouTube's player counts seconds from its own origin, ~30 s off the clip clock. The clip clock is
  // "wall-clock time of the frame - stream start" (how the server picks segments), and the player tells the
  // wall-clock time of its frame, so the offset is measured, and it stays constant (checked while playing,
  // paused and after seeking back). Videos (and finished streams) need no offset.
  const offset = useRef<number | null>(live ? null : 0);
  const [approx, setApprox] = useState(false);
  const measure = useCallback(() => {
    const p = player.current;
    if (!live || !p || streamStart === null) return;
    const ref = p.getMediaReferenceTime?.();
    if (typeof ref === "number" && ref > 1e9) offset.current = ref - p.getCurrentTime() - streamStart;
  }, [live, streamStart]);
  const toClock = useCallback((t: number) => t + (offset.current ?? 0), []);
  const toPlayer = useCallback((t: number) => t - (offset.current ?? 0), []);
  // The player's event handlers are set once; they reach the current functions through these.
  const measureRef = useRef(measure);
  measureRef.current = measure;
  const toPlayerRef = useRef(toPlayer);
  toPlayerRef.current = toPlayer;

  useEffect(() => {
    let cancelled = false;
    const el = document.createElement("div");
    el.className = "size-full";
    host.current?.append(el);
    loadYouTubeApi().then((YT) => {
      if (cancelled) return;
      player.current = new YT.Player(el, {
        videoId,
        host: "https://www.youtube-nocookie.com",
        width: "100%",
        height: "100%",
        playerVars: { playsinline: 1, rel: 0, modestbranding: 1, iv_load_policy: 3 },
        events: {
          onReady: () => !cancelled && setReady(true),
          onStateChange: (e: { data: number }) => {
            const p = player.current;
            if (e.data === YT.PlayerState.PLAYING && p && pendingSeek.current !== null) {
              const t = pendingSeek.current;
              pendingSeek.current = null;
              measureRef.current();
              p.seekTo(Math.max(0, toPlayerRef.current(t)), true);
              if (playUntil.current === null) p.pauseVideo();
            }
            setPlaying(e.data === YT.PlayerState.PLAYING);
          },
          onError: (e: { data: number }) => {
            if (cancelled) return;
            onUnavailable(e.data === 101 || e.data === 150
              ? "The owner of this video doesn't allow it to be played on other sites. Use Preview clip instead."
              : "YouTube couldn't play this video here. Use Preview clip instead.");
          },
        },
      });
    });
    return () => {
      cancelled = true;
      try {
        player.current?.destroy();
      } catch {
        /* already gone */
      }
      player.current = null;
      el.remove();
    };
    // onUnavailable is a fresh function each render; the player must not be rebuilt for it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoId]);

  // Follow the playhead; stop at the end of "Play clip".
  useEffect(() => {
    if (!ready) return;
    let tries = 0;
    const id = setInterval(() => {
      const p = player.current;
      if (!p) return;
      if (live && offset.current === null) {
        measure();
        // Still unknown after ~5 s of playing (or paused on a frame): this player can't tell, so say so.
        const shown = p.getPlayerState() === 1 || p.getPlayerState() === 2;
        if (offset.current === null && shown && ++tries === 25) setApprox(true);
      }
      const t = toClock(p.getCurrentTime());
      setPlayhead(t);
      if (playUntil.current !== null && t >= playUntil.current) {
        p.pauseVideo();
        playUntil.current = null;
      }
    }, 200);
    return () => clearInterval(id);
  }, [ready, toClock, live, measure]);

  // A player that hasn't started yet ignores seeks (a live one jumps back to live when it starts), and before
  // it plays a live player can't tell its clock. So the first seek starts it, and the jump happens once it
  // plays (see onStateChange), then it pauses on that frame.
  const pendingSeek = useRef<number | null>(null);
  const lastSeek = useRef(0);
  const seek = useCallback((t: number, final: boolean) => {
    const p = player.current;
    if (!p) return;
    const state = p.getPlayerState();
    if (pendingSeek.current !== null || state === -1 || state === 5) {
      // Starting (or about to): remember only the latest moment; it is applied once the player plays.
      if (pendingSeek.current === null) p.playVideo();
      pendingSeek.current = t;
      setPlayhead(t);
      return;
    }
    const now = performance.now();
    if (!final && now - lastSeek.current < SEEK_EVERY_MS) return;
    lastSeek.current = now;
    p.seekTo(Math.max(0, toPlayer(t)), final);
    setPlayhead(t);
  }, [toPlayer]);

  // While an edge is dragged it moves here, locally, every frame; the clip's times (and the rest of the page)
  // update once, on release. That keeps dragging smooth.
  const [drag, setDrag] = useState<{ edge: Edge; start: number; end: number } | null>(null);
  const s = drag ? drag.start : start;
  const e = drag ? drag.end : end;
  const clamp = (t: number) => round(Math.min(hi, Math.max(lo, t)));

  const track = useRef<HTMLDivElement>(null);
  const timeAt = (clientX: number) => {
    const r = track.current!.getBoundingClientRect();
    return lo + Math.min(1, Math.max(0, (clientX - r.left) / r.width)) * (hi - lo);
  };
  const pos = (t: number) => ((Math.min(hi, Math.max(lo, t)) - lo) / (hi - lo)) * 100;

  /** Commits a range: in order and at least 1 s long. Longer than the maximum is shown in red, not prevented. */
  function commit(a: number, b: number) {
    let [ns, ne] = a <= b ? [a, b] : [b, a];
    if (ne - ns < MIN_CLIP) {
      if (ns + MIN_CLIP <= hi) ne = ns + MIN_CLIP;
      else ns = ne - MIN_CLIP;
    }
    onChange({ start: round(ns), end: round(ne) });
  }

  function grab(edge: Edge) {
    return (ev: React.PointerEvent) => {
      ev.preventDefault();
      ev.stopPropagation();
      (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
      player.current?.pauseVideo();
      playUntil.current = null;
      if (live && offset.current === null) seek(start ?? lo, true); // start the player so its clock is known
      const s0 = start ?? lo;
      setDrag({ edge, start: s0, end: end ?? Math.min(hi, s0 + 30) });
    };
  }
  function move(ev: React.PointerEvent) {
    if (!drag) return;
    const t = clamp(timeAt(ev.clientX));
    setDrag({ ...drag, [drag.edge]: t });
    seek(t, false);
  }
  function release(ev: React.PointerEvent) {
    if (!drag) return;
    const t = clamp(timeAt(ev.clientX));
    const next = { ...drag, [drag.edge]: t };
    setDrag(null);
    commit(next.start, next.end);
    seek(t, true);
  }
  function keys(edge: Edge) {
    return (ev: React.KeyboardEvent) => {
      const step = ev.shiftKey ? 1 : 0.1;
      const delta = ({ ArrowLeft: -step, ArrowDown: -step, ArrowRight: step, ArrowUp: step, PageDown: -10, PageUp: 10 } as
        Record<string, number>)[ev.key];
      if (delta === undefined || start === null || end === null) return;
      ev.preventDefault();
      const t = clamp((edge === "start" ? start : end) + delta);
      if (edge === "start") commit(t, end);
      else commit(start, t);
      seek(t, true);
    };
  }
  /** "Use video time": this end of the clip goes to the frame the video shows. */
  function markHere(edge: Edge) {
    const t = clamp(playhead);
    if (edge === "start") commit(t, end !== null && end > t ? end : Math.min(hi, t + 30));
    else commit(start !== null && start < t ? start : Math.max(lo, t - 30), t);
  }
  function playClip() {
    const p = player.current;
    if (!p || start === null || end === null) return;
    playUntil.current = end;
    seek(start, true);
    p.playVideo();
  }

  /** Always one decimal ("14:01:42.0", "5:24.6"): the text keeps its width while the time changes. */
  const fixed = (t: number) => {
    const [whole, frac = "0"] = fmt(round(t)).split(".");
    return `${whole}.${frac[0]}`;
  };
  const fixedLen = (t: number) => {
    const [whole, frac = "0"] = formatTime(round(t)).split(".");
    return `${whole}.${frac[0]}`;
  };

  const hasClip = s !== null && e !== null;
  const lenNow = hasClip ? Math.round(Math.abs(e! - s!) * 1000) / 1000 : 0;
  const tooLong = lenNow > maxClip;
  const left = hasClip ? Math.min(pos(s!), pos(e!)) : 0;
  const right = hasClip ? Math.max(pos(s!), pos(e!)) : 0;
  const clipPlaying = playing && playUntil.current !== null;
  const accent = tooLong ? "bg-red-500" : "bg-brand";

  return (
    <section className="card cc-rise space-y-4" aria-label="Pick the clip on the video">
      <div className="relative aspect-video overflow-hidden rounded-lg bg-black ring-1 ring-white/10">
        <div ref={host} className="absolute inset-0" />
        {!ready && (
          <div className="absolute inset-0 grid place-items-center">
            <span className="size-6 animate-spin rounded-full border-2 border-white/15 border-t-brand" aria-hidden />
          </div>
        )}
      </div>

      {approx && (
        <p className="text-xs text-amber-300/80">
          YouTube didn&apos;t say exactly where this live player is, so the bar may be off by up to ~30 s. Use
          <em> Preview clip</em> below to check the exact frames.
        </p>
      )}

      {clips.length > 1 && (
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Clip to edit">
          {clips.map((c) => (
            <button key={c.id} type="button" role="tab" aria-selected={c.id === activeId} onClick={() => onSelectClip(c.id)}
              className={`rounded-full px-3 py-1 text-xs transition ${c.id === activeId
                ? "bg-brand font-semibold text-black" : "bg-white/[0.06] text-zinc-300 hover:bg-white/10"}`}>
              {c.label}
            </button>
          ))}
        </div>
      )}

      {/* Trim bar: drag the two edges; click anywhere else to move the video there. */}
      <div className="select-none px-4 pt-7">
        <div ref={track} onPointerMove={move} onPointerUp={release} onPointerCancel={release}
          onPointerDown={(ev) => { if (!drag) seek(timeAt(ev.clientX), true); }}
          className="relative h-7 cursor-pointer touch-none rounded-md bg-white/[0.035] ring-1 ring-white/10 ring-inset">
          {/* Faint ticks so the bar reads as time. */}
          <div aria-hidden className="pointer-events-none absolute inset-0 rounded-md opacity-60
            [background:repeating-linear-gradient(90deg,transparent_0,transparent_calc(10%-1px),rgba(255,255,255,0.07)_calc(10%-1px),rgba(255,255,255,0.07)_10%)]" />
          {hasClip && (
            <div aria-hidden className={`pointer-events-none absolute inset-y-0 border-y-2 ${tooLong
              ? "border-red-500 bg-red-500/15" : "border-brand bg-brand/[0.13]"}`}
              style={{ left: `${left}%`, width: `${right - left}%` }} />
          )}
          {/* Playhead: where the video is. */}
          <div aria-hidden className="pointer-events-none absolute -inset-y-1 w-0.5 -translate-x-1/2 rounded-full bg-white shadow-[0_0_6px_rgba(255,255,255,0.6)]"
            style={{ left: `${pos(playhead)}%` }} />
          {hasClip && (["start", "end"] as const).map((edge) => {
            const t = edge === "start" ? s! : e!;
            const active = drag?.edge === edge;
            // Each grip sits just outside the selection, like a trim handle in a video editor.
            const onLeft = t === Math.min(s!, e!) && !(s === e && edge === "end");
            return (
              <div key={edge} role="slider" tabIndex={0}
                aria-label={edge === "start" ? "Clip start" : "Clip end"}
                aria-valuemin={lo} aria-valuemax={hi} aria-valuenow={t} aria-valuetext={fmt(t)}
                onPointerDown={grab(edge)} onKeyDown={keys(edge)}
                className={`group/h absolute inset-y-0 z-10 flex w-2.5 cursor-ew-resize items-center justify-center outline-none
                  ${onLeft ? "-translate-x-full rounded-l-md" : "rounded-r-md"} ${accent}
                  before:absolute before:-inset-x-2 before:-inset-y-1.5 before:content-['']
                  focus-visible:ring-2 focus-visible:ring-white/70`}
                style={{ left: `${pos(t)}%` }}>
                <span aria-hidden className="h-3 w-px rounded-full bg-black/50" />
                <span className={`pointer-events-none absolute -top-7 left-1/2 -translate-x-1/2 rounded-md px-1.5 py-0.5 font-mono
                  text-[11px] font-semibold whitespace-nowrap text-black tabular-nums shadow-lg transition-opacity duration-150 ${accent}
                  ${active ? "opacity-100" : "opacity-0 group-hover/h:opacity-100 group-focus-visible/h:opacity-100"}`}>
                  {fixed(t)}
                </span>
              </div>
            );
          })}
        </div>
        <div className="mt-1.5 flex justify-between font-mono text-[11px] text-zinc-500 tabular-nums">
          <span>{fmt(Math.ceil(lo))}</span>
          <span>{live ? <><span className="text-red-400">●</span> live · {fmt(Math.floor(hi))}</> : fmt(Math.floor(hi))}</span>
        </div>
      </div>

      {/* The two ends of the clip, each with a way to use the frame the video shows. */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-[minmax(0,1fr)_7.5rem_minmax(0,1fr)]">
        {(["start", "end"] as const).map((edge, i) => {
          const t = edge === "start" ? s : e;
          return (
            <div key={edge} className={`flex items-center justify-between gap-2 rounded-lg bg-white/[0.035] px-3 py-2 ring-1 ring-white/10
              ${i === 1 ? "sm:order-3" : ""}`}>
              <button type="button" className="min-w-0 text-left" disabled={t === null}
                onClick={() => { if (t !== null) seek(t, true); }} title="Show this moment in the video">
                <span className="block text-[10px] font-semibold tracking-[0.14em] text-zinc-500 uppercase">{edge}</span>
                <span className="block font-mono text-[15px] whitespace-nowrap text-white tabular-nums">{t === null ? "—" : fixed(t)}</span>
              </button>
              <button type="button" disabled={!ready} onClick={() => markHere(edge)}
                className="shrink-0 rounded-md bg-white/[0.06] px-2 py-1.5 text-xs text-zinc-200 transition hover:bg-brand hover:text-black disabled:opacity-40"
                title={`Move the ${edge} to the moment the video shows (${fmt(playhead)})`}>
                Use video time
              </button>
            </div>
          );
        })}
        <div className="col-span-2 flex items-center justify-center gap-3 sm:order-2 sm:col-span-1 sm:flex-col sm:gap-1">
          <button type="button" disabled={!ready || !hasClip}
            onClick={() => (clipPlaying ? player.current?.pauseVideo() : playClip())}
            className="inline-flex items-center gap-1.5 rounded-full bg-brand px-4 py-2 text-sm font-semibold text-black transition hover:brightness-110 disabled:opacity-40">
            {clipPlaying ? (
              <svg viewBox="0 0 24 24" className="size-3.5" fill="currentColor" aria-hidden><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
            ) : (
              <svg viewBox="0 0 24 24" className="size-3.5" fill="currentColor" aria-hidden><path d="M7 4.5v15l13-7.5z" /></svg>
            )}
            {clipPlaying ? "Pause" : "Play clip"}
          </button>
          <span className={`h-4 font-mono text-xs whitespace-nowrap tabular-nums ${tooLong ? "text-red-400" : "text-zinc-400"}`}
            title={tooLong ? `Longer than the ${formatTime(maxClip)} maximum` : undefined}>
            {hasClip ? fixedLen(lenNow) : ""}{tooLong ? " · too long" : ""}
          </span>
        </div>
      </div>
    </section>
  );
}
