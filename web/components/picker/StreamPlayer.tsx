"use client";

import { useEffect, useRef, useState } from "react";
import { ClipPlayer } from "../ClipPlayer";
import type { PickerPlayer, PlayerEvents } from "./types";

// The site's own player (ClipPlayer: its skin, controls and shortcuts) on a video straight from the site's CDN,
// never through this server:
//   file: a plain video file (clips, any site): a <video> may play another site's file as it is.
//   hls:  an HLS stream (Kick replays, and the replay of a stream that is still live): Kick's CDN allows other
//         sites to load it (CORS *). Kick's own embed can't be used: it only shows live channels and can't be
//         told to jump to a time. The time counts from the playlist's first segment, the same clock the server
//         cuts with (it sums the same segment durations).

export default function StreamPlayer({ url, type, onReady, onUnavailable }: PlayerEvents & {
  url: string;
  type: "hls" | "file";
}) {
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);
  const events = useRef({ onReady, onUnavailable });
  events.current = { onReady, onUnavailable };

  useEffect(() => {
    const v = video;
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
    const failed = (why: string) => {
      if (cancelled) return;
      console.warn("[picker] stream error:", why);
      events.current.onUnavailable("This stream couldn't be played here. Type the times instead.");
    };
    const native = () => {
      // A plain file, or HLS on iPhone/iPad Safari (no MediaSource, but HLS built in).
      v.src = url;
      v.addEventListener("loadedmetadata", ready, { once: true });
      v.addEventListener("error", () => failed("native playback"), { once: true });
      destroy = () => {
        v.removeAttribute("src");
        v.load();
      };
    };

    if (type === "file") {
      native();
      return () => {
        cancelled = true;
        destroy?.();
      };
    }

    // hls.js first wherever it can run: some browsers (recent Chrome) say they "maybe" play HLS themselves,
    // then fail on these playlists. The browser's own HLS only where hls.js can't (iOS).
    import("hls.js").then(({ default: Hls }) => {
      if (cancelled) return;
      if (!Hls.isSupported()) {
        if (v.canPlayType("application/vnd.apple.mpegurl")) native();
        else failed("no HLS support");
        return;
      }
      // A replay still being recorded is an open playlist: start at its beginning, not at the live end.
      const hls = new Hls({ startPosition: 0, maxBufferLength: 20 });
      hls.on(Hls.Events.MANIFEST_PARSED, ready);
      hls.on(Hls.Events.ERROR, (_e, data) => {
        if (data.fatal) failed(`${data.type} ${data.details} ${data.response?.code ?? ""}`);
      });
      hls.loadSource(url);
      hls.attachMedia(v);
      destroy = () => hls.destroy();
    }).catch(() => failed("hls.js didn't load"));

    return () => {
      cancelled = true;
      destroy?.();
    };
  }, [video, url, type]);

  return (
    <div className="absolute inset-0">
      <ClipPlayer onVideoElement={setVideo} className="size-full" />
    </div>
  );
}
