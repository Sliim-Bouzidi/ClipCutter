"use client";

import { useEffect, useRef } from "react";
import type { PickerPlayer, PlayerEvents } from "./types";

// The page's own player for an HLS stream straight from the site's CDN (Kick: replays, and the replay of a
// stream that is still live). Kick allows other sites to play it (CORS *), so the video goes from Kick to the
// visitor, never through this server. Its time counts from the playlist's first segment, the same clock the
// server cuts with (it sums the same segment durations).

export default function HlsPlayer({ url, onReady, onUnavailable }: PlayerEvents & { url: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const events = useRef({ onReady, onUnavailable });
  events.current = { onReady, onUnavailable };

  useEffect(() => {
    const v = video.current;
    if (!v) return;
    let cancelled = false;
    let destroy: (() => void) | null = null;
    const handle: PickerPlayer = {
      seek(t, play) {
        v.currentTime = Math.max(0, t);
        if (play) void v.play().catch(() => {});
        else v.pause();
      },
      play: () => void v.play().catch(() => {}),
      pause: () => v.pause(),
      time: () => v.currentTime,
      playing: () => !v.paused && !v.ended,
      // A replay still being recorded has no fixed duration: how far it can be played so far.
      duration: () => (Number.isFinite(v.duration) && v.duration > 0 ? v.duration
        : v.seekable.length ? v.seekable.end(v.seekable.length - 1) : null),
    };
    const ready = () => !cancelled && events.current.onReady(handle);
    const failed = () => !cancelled && events.current.onUnavailable(
      "This stream couldn't be played here. Type the times instead.");

    if (v.canPlayType("application/vnd.apple.mpegurl")) {
      // Safari and iOS play HLS themselves.
      v.src = url;
      v.addEventListener("loadedmetadata", ready, { once: true });
      v.addEventListener("error", failed, { once: true });
      destroy = () => v.removeAttribute("src");
    } else {
      import("hls.js").then(({ default: Hls }) => {
        if (cancelled) return;
        if (!Hls.isSupported()) return failed();
        // A replay still being recorded is an open playlist: start at its beginning, not at the live end.
        const hls = new Hls({ startPosition: 0, maxBufferLength: 20 });
        hls.on(Hls.Events.MANIFEST_PARSED, ready);
        hls.on(Hls.Events.ERROR, (_e, data) => {
          if (data.fatal) failed();
        });
        hls.loadSource(url);
        hls.attachMedia(v);
        destroy = () => hls.destroy();
      }).catch(failed);
    }
    return () => {
      cancelled = true;
      destroy?.();
    };
  }, [url]);

  return <video ref={video} className="absolute inset-0 size-full bg-black" controls playsInline preload="metadata" />;
}
