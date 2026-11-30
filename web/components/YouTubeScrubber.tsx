"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { formatTime } from "@/lib/time";
import TimeField from "./TimeField";

// YouTube's own embedded player (IFrame Player API) plus Start/End fields and a two-dot slider to pick a clip.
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

export type ScrubberClip = { id: number; label: string };
type Edge = "start" | "end";

export default function YouTubeScrubber({
  videoId, length, live, streamStart, earliest, start, end, maxClip, fmt, parse, clips, activeId, onSelectClip,
  onChange, onUnavailable,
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
  /** Clip clock -> what the page shows (for a live stream, counted from the oldest clip-able moment). */
  fmt: (seconds: number) => string;
  /** What the page shows -> clip clock (null if it can't be read). */
  parse: (text: string) => number | null;
  clips: ScrubberClip[];
  activeId: number;
  onSelectClip: (id: number) => void;
  onChange: (range: { start: number; end: number }) => void;
  onUnavailable: (reason: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const player = useRef<YTPlayer | null>(null);
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const playUntil = useRef<number | null>(null);

  // The slider's range: the whole video, or for a live stream the part the server can still reach.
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

  // A player that hasn't started yet ignores seeks (a live one jumps back to live when it starts), and a live
  // player can only be sent somewhere once its clock offset is known: its own clock can be far from the
  // stream's (35,144,004 s on a 24/7 stream, 2026-11-30), so a seek with an unknown offset lands nowhere and it
  // falls back to live. So the seek waits here; the player is started, and the jump happens as soon as the
  // offset is known (applyPending). It then pauses on that frame unless Preview is running.
  const pendingSeek = useRef<number | null>(null);
  const applyPending = useCallback(() => {
    const p = player.current;
    const t = pendingSeek.current;
    if (!p || t === null) return;
    const state = p.getPlayerState();
    if (state !== 1 && state !== 2) return; // not showing a frame yet
    if (live && offset.current === null) measure();
    if (live && offset.current === null) return; // still unknown: try again on the next tick
    pendingSeek.current = null;
    p.seekTo(Math.max(0, toPlayer(t)), true);
    if (playUntil.current === null) p.pauseVideo();
  }, [live, measure, toPlayer]);
  const applyPendingRef = useRef(applyPending);
  applyPendingRef.current = applyPending;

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
            if (e.data === YT.PlayerState.PLAYING) applyPendingRef.current();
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

  // Learn the live clock as soon as the player shows a frame; stop Preview at the clip's end.
  useEffect(() => {
    if (!ready) return;
    let tries = 0;
    const id = setInterval(() => {
      const p = player.current;
      if (!p) return;
      applyPending();
      if (live && offset.current === null) {
        measure();
        // Still unknown after ~5 s of playing (or paused on a frame): this player can't tell, so say so.
        const shown = p.getPlayerState() === 1 || p.getPlayerState() === 2;
        if (offset.current === null && shown && ++tries === 25) setApprox(true);
      }
      if (playUntil.current !== null && toClock(p.getCurrentTime()) >= playUntil.current) {
        p.pauseVideo();
        playUntil.current = null;
      }
    }, 200);
    return () => clearInterval(id);
  }, [ready, toClock, live, measure, applyPending]);

  const seek = useCallback((t: number) => {
    const p = player.current;
    if (!p) return;
    const state = p.getPlayerState();
    if (pendingSeek.current !== null || state === -1 || state === 5 || (live && offset.current === null)) {
      // Can't jump yet: remember only the latest moment; applyPending jumps there when it can.
      if (state !== 1) p.playVideo();
      pendingSeek.current = t;
      applyPending();
      return;
    }
    p.seekTo(Math.max(0, toPlayer(t)), true);
  }, [toPlayer, live, applyPending]);

  // Slider values are milliseconds (native range inputs: smooth on every device). While a dot moves only this
  // component re-renders, and the video stays put; the clip's times (and the rest of the page) update, and the
  // video shows the frame, when the dot is let go.
  const [moving, setMoving] = useState<{ edge: Edge; start: number; end: number } | null>(null);
  const s = moving ? moving.start : start;
  const e = moving ? moving.end : end;
  const ms = (t: number) => Math.round(t * 1000);

  /** Commits a range: in order, inside the video, at least 1 s long. Too long is shown in red, not prevented. */
  function commit(a: number, b: number) {
    let [ns, ne] = a <= b ? [a, b] : [b, a];
    ns = Math.min(hi, Math.max(lo, ns));
    ne = Math.min(hi, Math.max(lo, ne));
    if (ne - ns < MIN_CLIP) {
      if (ns + MIN_CLIP <= hi) ne = ns + MIN_CLIP;
      else ns = ne - MIN_CLIP;
    }
    onChange({ start: round(ns), end: round(ne) });
  }
  function slide(edge: Edge, v: number) {
    const t = v / 1000;
    const base = moving ?? { edge, start: start ?? lo, end: end ?? Math.min(hi, (start ?? lo) + 30) };
    // The dots may cross (on a long stream they often sit on top of each other): whichever is earlier becomes
    // the start when it is let go.
    setMoving(edge === "start" ? { ...base, edge, start: t } : { ...base, edge, end: t });
  }
  function letGo() {
    if (!moving) return;
    commit(moving.start, moving.end);
    playUntil.current = null;
    seek(moving.edge === "start" ? moving.start : moving.end);
    player.current?.pauseVideo();
    setMoving(null);
  }
  function typed(edge: Edge, text: string) {
    const t = parse(text);
    if (t === null) return;
    if (edge === "start") commit(t, end !== null && end > t ? end : t + 30);
    else commit(start !== null && start < t ? start : t - 30, t);
  }
  function preview() {
    const p = player.current;
    if (!p || start === null || end === null) return;
    playUntil.current = end;
    seek(start);
    p.playVideo();
  }

  /** One decimal, always ("14:01:42.0", "5:24.6"), so the fields keep their width. */
  const fixed = (t: number) => {
    const [whole, frac = "0"] = fmt(round(t)).split(".");
    return `${whole}.${frac[0]}`;
  };
  const hasClip = s !== null && e !== null;
  const lenNow = hasClip ? Math.round(Math.abs(e! - s!) * 1000) / 1000 : 0;
  const tooLong = lenNow > maxClip;
  const [lenWhole, lenFrac = "0"] = formatTime(round(lenNow)).split(".");
  const pct = (t: number) => ((Math.min(hi, Math.max(lo, t)) - lo) / (hi - lo)) * 100;
  const previewing = playing && playUntil.current !== null;

  return (
    <section className="card cc-rise space-y-5" aria-label="Pick the clip on the video">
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
          YouTube didn&apos;t say exactly where this live player is, so Preview may be off by up to ~30 s. Use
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

      <div className="grid grid-cols-2 gap-3">
        <TimeField label="Start" value={s === null ? null : fixed(s)}
          onCommit={(text) => typed("start", text)} />
        <TimeField label="End" value={e === null ? null : fixed(e)} invalid={tooLong}
          onCommit={(text) => typed("end", text)} />
      </div>

      {/* Two dots on one thin line. */}
      <div className="cc-range relative h-5">
        <div aria-hidden className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-white/10" />
        {hasClip && (
          <div aria-hidden className={`absolute top-1/2 h-1 -translate-y-1/2 rounded-full ${tooLong ? "bg-red-500" : "bg-brand"}`}
            style={{ left: `${pct(Math.min(s!, e!))}%`, width: `${pct(Math.max(s!, e!)) - pct(Math.min(s!, e!))}%` }} />
        )}
        {(["start", "end"] as const).map((edge) => {
          const t = edge === "start" ? s : e;
          return (
            <input key={edge} type="range" aria-label={edge === "start" ? "Clip start" : "Clip end"}
              aria-valuetext={t === null ? undefined : fixed(t)}
              min={ms(lo)} max={ms(hi)} step={100} value={ms(t ?? (edge === "start" ? lo : hi))}
              onChange={(ev) => slide(edge, Number(ev.target.value))}
              onPointerUp={letGo} onKeyUp={letGo} onBlur={letGo}
              className={tooLong ? "cc-range-red" : undefined} />
          );
        })}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <button type="button" disabled={!ready || !hasClip} onClick={() => (previewing ? player.current?.pauseVideo() : preview())}
          className="inline-flex h-11 items-center justify-center gap-2 rounded-lg text-sm font-semibold text-brand ring-1 ring-brand/60
            transition hover:bg-brand/10 disabled:opacity-40">
          {previewing ? (
            <svg viewBox="0 0 24 24" className="size-3.5" fill="currentColor" aria-hidden><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
          ) : (
            <svg viewBox="0 0 24 24" className="size-3.5" fill="currentColor" aria-hidden><path d="M7 4.5v15l13-7.5z" /></svg>
          )}
          {previewing ? "Pause" : "Preview"}
        </button>
        <div title={tooLong ? `Clips can be at most ${formatTime(maxClip)}` : "Length of the clip"}
          className={`flex h-11 items-center justify-center rounded-lg bg-white/[0.04] font-mono text-[15px] tabular-nums ring-1
            ${tooLong ? "text-red-400 ring-red-500/50" : "text-white ring-white/10"}`}>
          {hasClip ? `${lenWhole}.${lenFrac[0]}` : "—"}
          {tooLong && <span className="ml-2 font-sans text-xs">max {formatTime(maxClip)}</span>}
        </div>
      </div>
    </section>
  );
}
