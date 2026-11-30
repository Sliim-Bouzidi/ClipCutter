"use client";

import { useEffect, useRef } from "react";
import type { PickerPlayer, PlayerEvents } from "./types";

// YouTube's own embedded player (IFrame Player API, privacy-enhanced youtube-nocookie). The video streams from
// YouTube to the visitor: picking costs this server nothing.

type YTPlayer = {
  getCurrentTime(): number;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  playVideo(): void;
  pauseVideo(): void;
  getPlayerState(): number;
  /** Live: the wall-clock time (epoch seconds) of the frame shown. Not in every player version. */
  getMediaReferenceTime?(): number;
  destroy(): void;
};
type YTNamespace = { Player: new (el: HTMLElement, opts: Record<string, unknown>) => YTPlayer };
declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let api: Promise<YTNamespace> | null = null;
function loadApi(): Promise<YTNamespace> {
  if (api) return api;
  api = new Promise((resolve) => {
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
  return api;
}

const PLAYING = 1;
const PAUSED = 2;

export default function YouTubePlayer({ videoId, live, streamStart, onReady, onUnavailable, onApprox }: PlayerEvents & {
  videoId: string;
  /** A stream that is still live: its player's clock has to be lined up with the clip clock. */
  live: boolean;
  /** Live: when the stream started (epoch seconds), the origin of the clip clock. */
  streamStart: number | null;
  /** Live: the player never told where it is, so times may be off a little. */
  onApprox: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const events = useRef({ onReady, onUnavailable, onApprox });
  events.current = { onReady, onUnavailable, onApprox };

  useEffect(() => {
    let cancelled = false;
    let p: YTPlayer | null = null;
    // Live: YouTube's player counts seconds from its own origin, which can be far from the clip clock
    // (32 s on one stream, 35,144,004 s on a 24/7 one). The clip clock is "wall-clock time of the frame - stream
    // start" (how the server picks segments), and the player tells the wall-clock time of its frame, so the
    // offset is measured once the player shows a frame; it stays constant (checked while playing, paused and
    // after seeking). Videos (and finished streams) need no offset.
    let offset: number | null = live ? null : 0;
    const measure = () => {
      if (!p || offset !== null || streamStart === null) return;
      const ref = p.getMediaReferenceTime?.();
      if (typeof ref === "number" && ref > 1e9) offset = ref - p.getCurrentTime() - streamStart;
    };
    // A player that hasn't started ignores seeks (a live one jumps back to live when it starts), and a live one
    // can only be sent somewhere once its offset is known. So a seek waits here until it can be done.
    let pending: { t: number; play: boolean } | null = null;
    const apply = () => {
      if (!p || !pending) return;
      const state = p.getPlayerState();
      if (state !== PLAYING && state !== PAUSED) return; // no frame shown yet
      measure();
      if (offset === null) return;
      const { t, play } = pending;
      pending = null;
      p.seekTo(Math.max(0, t - offset), true);
      if (play) p.playVideo();
      else p.pauseVideo();
    };

    const handle: PickerPlayer = {
      seek(t, play) {
        if (!p) return;
        const state = p.getPlayerState();
        if (pending || (state !== PLAYING && state !== PAUSED) || offset === null) {
          if (state !== PLAYING) p.playVideo(); // start it: only then does it accept seeks and tell its clock
          pending = { t, play };
          apply();
          return;
        }
        p.seekTo(Math.max(0, t - offset), true);
        if (play) p.playVideo();
        else p.pauseVideo();
      },
      play: () => p?.playVideo(),
      pause: () => p?.pauseVideo(),
      time: () => (p && offset !== null ? p.getCurrentTime() + offset : null),
      playing: () => p?.getPlayerState() === PLAYING,
      duration: () => null, // the lookup already knows it (and a live player's own is meaningless here)
    };

    const el = document.createElement("div");
    el.className = "size-full";
    host.current?.append(el);
    let tries = 0;
    const tick = setInterval(() => {
      if (!p) return;
      apply();
      if (live && offset === null) {
        measure();
        const shown = p.getPlayerState() === PLAYING || p.getPlayerState() === PAUSED;
        if (offset === null && shown && ++tries === 25) events.current.onApprox(); // ~5 s showing, still unknown
      }
    }, 200);
    loadApi().then((YT) => {
      if (cancelled) return;
      p = new YT.Player(el, {
        videoId,
        host: "https://www.youtube-nocookie.com",
        width: "100%",
        height: "100%",
        playerVars: { playsinline: 1, rel: 0, modestbranding: 1, iv_load_policy: 3 },
        events: {
          onReady: () => !cancelled && events.current.onReady(handle),
          onStateChange: () => apply(),
          onError: (e: { data: number }) => {
            if (cancelled) return;
            events.current.onUnavailable(e.data === 101 || e.data === 150
              ? "The owner of this video doesn't allow it to be played on other sites. Type the times instead."
              : "YouTube couldn't play this video here. Type the times instead.");
          },
        },
      });
    });
    return () => {
      cancelled = true;
      clearInterval(tick);
      try {
        p?.destroy();
      } catch {
        /* already gone */
      }
      el.remove();
    };
  }, [videoId, live, streamStart]);

  return <div ref={host} className="absolute inset-0" />;
}
