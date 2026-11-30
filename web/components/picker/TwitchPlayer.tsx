"use client";

import { useEffect, useId, useRef } from "react";
import type { PickerPlayer, PlayerEvents } from "./types";

// Twitch's own embedded player (Embed API v1) for a VOD: a past broadcast, or the archive of a stream that is
// still live (that is what the server clips from too). Its time is seconds from the VOD's start, the clip clock.
// Twitch's video files can't be played by another site's player (no CORS), so its embed is the way.

type TwitchPlayerApi = {
  addEventListener(event: string, cb: () => void): void;
  seek(seconds: number): void;
  play(): void;
  pause(): void;
  isPaused(): boolean;
  getCurrentTime(): number;
  getDuration(): number;
};
type TwitchNamespace = {
  Player: (new (id: string, opts: Record<string, unknown>) => TwitchPlayerApi) & { READY: string; OFFLINE: string };
};
declare global {
  interface Window {
    Twitch?: TwitchNamespace;
  }
}

let api: Promise<TwitchNamespace> | null = null;
function loadApi(): Promise<TwitchNamespace> {
  if (api) return api;
  api = new Promise((resolve, reject) => {
    if (window.Twitch?.Player) return resolve(window.Twitch);
    const s = document.createElement("script");
    s.src = "https://player.twitch.tv/js/embed/v1.js";
    s.async = true;
    s.onload = () => (window.Twitch?.Player ? resolve(window.Twitch) : reject(new Error("no Twitch player")));
    s.onerror = () => {
      api = null;
      reject(new Error("Twitch player didn't load"));
    };
    document.head.append(s);
  });
  return api;
}

export default function TwitchPlayer({ videoId, onReady, onUnavailable }: PlayerEvents & { videoId: string }) {
  const id = `twitch-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const events = useRef({ onReady, onUnavailable });
  events.current = { onReady, onUnavailable };

  useEffect(() => {
    let cancelled = false;
    let p: TwitchPlayerApi | null = null;
    const handle: PickerPlayer = {
      seek(t, play) {
        if (!p) return;
        p.seek(Math.max(0, t));
        if (play) p.play();
        else p.pause();
      },
      play: () => p?.play(),
      pause: () => p?.pause(),
      time: () => (p ? p.getCurrentTime() : null),
      playing: () => (p ? !p.isPaused() : false),
      duration: () => {
        const d = p?.getDuration();
        return d && Number.isFinite(d) && d > 0 ? d : null;
      },
    };
    loadApi().then((Twitch) => {
      if (cancelled) return;
      // Twitch only plays inside pages whose domain is listed as "parent".
      p = new Twitch.Player(id, {
        video: videoId,
        parent: [window.location.hostname],
        width: "100%",
        height: "100%",
        autoplay: false,
      });
      p.addEventListener(Twitch.Player.READY, () => !cancelled && events.current.onReady(handle));
    }).catch(() => {
      if (!cancelled) events.current.onUnavailable("Twitch's player couldn't load here. Type the times instead.");
    });
    return () => {
      cancelled = true;
      const el = document.getElementById(id);
      if (el) el.innerHTML = "";
    };
  }, [id, videoId]);

  return <div id={id} className="absolute inset-0 [&>iframe]:size-full" />;
}
