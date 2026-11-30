"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { formatTime } from "@/lib/time";

// YouTube's own embedded player (IFrame Player API) plus a two-handle range bar to pick a clip's start and end.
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

export default function YouTubeScrubber({
  videoId, length, live, streamStart, earliest, start, end, maxClip, clips, activeId, onSelectClip, onChange, onUnavailable,
}: {
  videoId: string;
  /** Live: when the stream started (epoch seconds), the origin of the clip clock. */
  streamStart: number | null;
  /** Video length now, in the clip clock (for a live stream: where it is now, growing). */
  length: number;
  live: boolean;
  /** Live: the oldest moment the server can still cut (null: from 0). */
  earliest: number | null;
  start: number | null;
  end: number | null;
  maxClip: number;
  clips: ScrubberClip[];
  activeId: number;
  onSelectClip: (id: number) => void;
  onChange: (patch: { start?: number; end?: number }) => void;
  onUnavailable: (reason: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const player = useRef<YTPlayer | null>(null);
  const [ready, setReady] = useState(false);
  const [playhead, setPlayhead] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [drag, setDrag] = useState<"start" | "end" | null>(null);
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
          onReady: () => {
            if (cancelled) return;
            setReady(true);
          },
          onStateChange: (e: { data: number }) => setPlaying(e.data === YT.PlayerState.PLAYING),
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

  // Follow the playhead; stop at the end of "Play selection".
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
        if (offset.current === null && shown && ++tries === 50) setApprox(true);
      }
      const t = toClock(p.getCurrentTime());
      setPlayhead(t);
      if (playUntil.current !== null && t >= playUntil.current) {
        p.pauseVideo();
        playUntil.current = null;
      }
    }, 100);
    return () => clearInterval(id);
  }, [ready, toClock, live, measure]);

  const seek = useCallback((t: number, final = true) => {
    const p = player.current;
    if (!p) return;
    p.seekTo(Math.max(0, toPlayer(t)), final);
    setPlayhead(t);
  }, [toPlayer]);

  /** Moves one handle, pushing the other so the clip stays between 1 s and the maximum length. */
  const setEdge = useCallback((which: "start" | "end", t: number) => {
    t = round(Math.min(hi, Math.max(lo, t)));
    const s = start ?? lo;
    const e = end ?? Math.min(hi, s + 30);
    if (which === "start") {
      const ns = Math.min(t, hi - MIN_CLIP);
      let ne = e;
      if (ne < ns + MIN_CLIP) ne = ns + MIN_CLIP;
      if (ne - ns > maxClip) ne = ns + maxClip;
      onChange({ start: ns, end: round(Math.min(hi, ne)) });
    } else {
      const ne = Math.max(t, lo + MIN_CLIP);
      let ns = s;
      if (ns > ne - MIN_CLIP) ns = ne - MIN_CLIP;
      if (ne - ns > maxClip) ns = ne - maxClip;
      onChange({ start: round(Math.max(lo, ns)), end: ne });
    }
  }, [start, end, lo, hi, maxClip, onChange]);

  const track = useRef<HTMLDivElement>(null);
  const timeAt = (clientX: number) => {
    const r = track.current!.getBoundingClientRect();
    return lo + Math.min(1, Math.max(0, (clientX - r.left) / r.width)) * (hi - lo);
  };
  const pct = (t: number) => `${(Math.min(hi, Math.max(lo, t)) - lo) / (hi - lo) * 100}%`;

  function grab(which: "start" | "end") {
    return (e: React.PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      player.current?.pauseVideo();
      setDrag(which);
    };
  }
  function move(e: React.PointerEvent) {
    if (!drag) return;
    const t = timeAt(e.clientX);
    setEdge(drag, t);
    seek(t, false);
  }
  function release(e: React.PointerEvent) {
    if (!drag) return;
    const t = timeAt(e.clientX);
    setEdge(drag, t);
    seek(t, true);
    setDrag(null);
  }
  function keys(which: "start" | "end") {
    return (e: React.KeyboardEvent) => {
      const step = e.shiftKey ? 1 : 0.1;
      const delta = { ArrowLeft: -step, ArrowDown: -step, ArrowRight: step, ArrowUp: step, PageDown: -10, PageUp: 10 }[e.key];
      if (delta === undefined) return;
      e.preventDefault();
      const cur = (which === "start" ? start : end) ?? lo;
      setEdge(which, cur + delta);
      seek(cur + delta);
    };
  }

  function playSelection() {
    const p = player.current;
    if (!p || start === null || end === null) return;
    seek(start);
    playUntil.current = end;
    p.playVideo();
  }

  const s = start, e = end;
  const hasClip = s !== null && e !== null && e > s;
  const tooLong = hasClip && Math.round((e! - s!) * 1000) / 1000 > maxClip;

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
          YouTube didn&apos;t say exactly where this live player is, so the bar may be off by up to ~30 s. Press
          <em> Preview clip</em> below to check the exact frames.
        </p>
      )}

      {clips.length > 1 && (
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Clip to edit">
          {clips.map((c) => (
            <button key={c.id} type="button" role="tab" aria-selected={c.id === activeId} onClick={() => onSelectClip(c.id)}
              className={`rounded-full px-3 py-1 text-xs transition ${c.id === activeId
                ? "bg-brand text-black font-semibold" : "bg-white/[0.06] text-zinc-300 hover:bg-white/10"}`}>
              {c.label}
            </button>
          ))}
        </div>
      )}

      {/* The range bar: drag the handles, or click anywhere to jump the video there. */}
      <div className="select-none px-2 pt-6 pb-1">
        <div ref={track} className="relative h-2 cursor-pointer touch-none rounded-full bg-white/10"
          onPointerDown={(ev) => { if (!drag) seek(timeAt(ev.clientX)); }}
          onPointerMove={move} onPointerUp={release} onPointerCancel={release}>
          {hasClip && (
            <div className={`absolute inset-y-0 rounded-full ${tooLong ? "bg-red-500/70" : "bg-brand/80"} ${drag ? "" : "transition-[left,width] duration-150"}`}
              style={{ left: pct(s!), width: `calc(${pct(e!)} - ${pct(s!)})` }} />
          )}
          {/* Playhead */}
          <div className="pointer-events-none absolute -top-1.5 h-5 w-0.5 -translate-x-1/2 rounded-full bg-white/90"
            style={{ left: pct(playhead) }} />
          {(["start", "end"] as const).map((which) => {
            const t = which === "start" ? s : e;
            if (t === null) return null;
            return (
              <div key={which} role="slider" tabIndex={0}
                aria-label={which === "start" ? "Clip start" : "Clip end"}
                aria-valuemin={lo} aria-valuemax={hi} aria-valuenow={t} aria-valuetext={formatTime(t)}
                onPointerDown={grab(which)} onKeyDown={keys(which)}
                className={`group/h absolute top-1/2 grid size-6 -translate-x-1/2 -translate-y-1/2 cursor-grab place-items-center
                  rounded-full outline-none active:cursor-grabbing ${drag ? "" : "transition-[left] duration-150"}`}
                style={{ left: pct(t) }}>
                <span className={`size-4 rounded-full bg-white shadow-lg ring-[3px] transition-transform
                  ${tooLong ? "ring-red-500" : "ring-brand"} group-hover/h:scale-110 group-focus-visible/h:scale-125
                  ${drag === which ? "scale-125" : ""}`} />
                <span className={`pointer-events-none absolute -top-7 rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[11px]
                  text-zinc-100 shadow transition-opacity ${drag === which ? "opacity-100" : "opacity-0 group-hover/h:opacity-100 group-focus-visible/h:opacity-100"}`}>
                  {formatTime(t)}
                </span>
              </div>
            );
          })}
        </div>
        <div className="mt-2 flex justify-between font-mono text-[11px] text-zinc-500">
          <span>{formatTime(Math.floor(lo))}</span>
          <span>{live ? `live · ${formatTime(Math.floor(hi))}` : formatTime(Math.floor(hi))}</span>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-2">
        <button type="button" className="btn-ghost" disabled={!ready} onClick={() => { setEdge("start", playhead); }}
          title="Use the current moment of the video as the start">
          <span className="font-mono text-brand">[</span> Set start
        </button>
        <div className="min-w-24 rounded-lg bg-white/[0.04] px-3 py-2 text-center font-mono text-sm text-white tabular-nums">
          {formatTime(round(playhead))}
        </div>
        <button type="button" className="btn-ghost" disabled={!ready} onClick={() => { setEdge("end", playhead); }}
          title="Use the current moment of the video as the end">
          Set end <span className="font-mono text-brand">]</span>
        </button>
        <button type="button" className="btn-chip inline-flex items-center gap-1.5" disabled={!ready || !hasClip}
          onClick={() => (playing && playUntil.current !== null ? player.current?.pauseVideo() : playSelection())}>
          {playing && playUntil.current !== null ? "❚❚ Pause" : "▶ Play selection"}
        </button>
        {hasClip && (
          <span className={`text-xs ${tooLong ? "text-red-400" : "text-zinc-500"}`}>
            {formatTime(round(e! - s!))} long{tooLong ? ` · max ${formatTime(maxClip)}` : ""}
          </span>
        )}
      </div>
    </section>
  );
}
