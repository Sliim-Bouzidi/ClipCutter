"use client";

import "@/components/videojs/qraity/no-blur.css";

import { Video, VideoPlayer as VjsPlayer } from "@videojs/react/video";
import * as React from "react";

import { QraityPlayerContext, type QraityPlayerExtras } from "@/components/videojs/qraity/extras";
import { VideoSkin } from "@/components/videojs/video/skin";
import { cn } from "@/lib/utils";

/**
 * Clip preview player: Sliim's Video.js 10 player from Qrayti (components/video/videojs-player.tsx +
 * components/videojs, Neutral skin with Solar icons), trimmed for Clip Cutter. Kept: the skin, hotkeys,
 * gestures, loop, the keyboard-shortcuts panel, download, iPhone "cover the page" full screen.
 * Dropped (Qrayti-only): viewer watermark, resume, quality copies, floating window, theater mode.
 */
export function ClipPlayer({
  src,
  hls,
  title,
  poster,
  downloadHref,
  className,
  accent = "#1fe65a",
  initialTime,
  autoPlay,
  muted = false,
  onTime,
  onVideoElement,
}: {
  /** The file to play. Leave it out when something else feeds the video (hls, or a stream fed through onVideoElement). */
  src?: string;
  /** An HLS playlist with several qualities (the promo): played with hls.js, and the settings menu gets a
   *  Quality row (Auto + each height). Safari on iPhone/iPad plays it itself, choosing the quality on its own. */
  hls?: string;
  title?: string;
  poster?: string;
  downloadHref?: string;
  className?: string;
  accent?: string;
  /** Seconds to jump to once the video's length is known. */
  initialTime?: number;
  autoPlay?: boolean;
  muted?: boolean;
  /** Playhead position, on every timeupdate and seek. */
  onTime?: (seconds: number) => void;
  /** The <video> element, for callers that drive it themselves (the clip picker's HLS stream). */
  onVideoElement?: (el: HTMLVideoElement | null) => void;
}) {
  const video = React.useRef<HTMLVideoElement | null>(null);
  const [loop, setLoop] = React.useState(false);
  const [keysOpen, setKeysOpen] = React.useState(false);
  const [coverFull, setCoverFull] = React.useState(false);
  const [covering, setCovering] = React.useState(false);
  const [heights, setHeights] = React.useState<number[]>([]);
  const [quality, setQuality] = React.useState<"auto" | number>("auto");
  const [level, setLevel] = React.useState<number | null>(null);
  const hlsRef = React.useRef<import("hls.js").default | null>(null);

  React.useEffect(() => {
    const el = video.current;
    if (!hls || !el) return;
    let gone = false;
    import("hls.js").then(({ default: Hls }) => {
      if (gone) return;
      if (!Hls.isSupported()) {
        el.src = hls; // iPhone/iPad: the browser's own HLS
        return;
      }
      const h = new Hls({ capLevelToPlayerSize: false });
      hlsRef.current = h;
      h.on(Hls.Events.MANIFEST_PARSED, (_e, data) => {
        setHeights([...new Set(data.levels.map((l) => l.height))].sort((a, b) => b - a));
      });
      h.on(Hls.Events.LEVEL_SWITCHED, (_e, data) => setLevel(h.levels[data.level]?.height ?? null));
      h.loadSource(hls);
      h.attachMedia(el);
    }).catch(() => { if (!gone) el.src = hls; });
    return () => {
      gone = true;
      hlsRef.current?.destroy();
      hlsRef.current = null;
    };
  }, [hls]);

  const chooseQuality = (q: "auto" | number) => {
    const h = hlsRef.current;
    setQuality(q);
    if (!h) return;
    // Auto: hls.js picks from the measured speed. A height: switch now (the buffered part is dropped).
    h.currentLevel = q === "auto" ? -1 : h.levels.findIndex((l) => l.height === q);
  };

  React.useEffect(() => setCoverFull(!document.documentElement.requestFullscreen), []);
  const elementCallback = React.useRef(onVideoElement);
  elementCallback.current = onVideoElement;
  React.useEffect(() => {
    elementCallback.current?.(video.current);
    return () => elementCallback.current?.(null);
  }, []);

  // Let go of the file when the player leaves the page (checked a tick later: React's dev double-mount).
  React.useEffect(() => {
    const el = video.current;
    return () => {
      if (!el) return;
      setTimeout(() => {
        if (el.isConnected) return;
        el.pause();
        el.removeAttribute("src");
        el.load();
      }, 0);
    };
  }, []);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const k = e.key.toLowerCase();
    if (k === "?") {
      e.preventDefault();
      setKeysOpen((o) => !o);
    } else if (k === "escape" && keysOpen) {
      e.preventDefault();
      setKeysOpen(false);
    } else if (k === "escape" && covering) {
      e.preventDefault();
      setCovering(false);
    }
  };

  const extras: QraityPlayerExtras = {
    labels: {
      quality: "Quality",
      auto: "Auto",
      autoNow: "Auto ({q})",
      loop: "Loop",
      shortcuts: "Keyboard shortcuts",
      download: "Download",
      pip: "Floating window",
      pipBack: "Back to the page",
      theater: "Theater mode",
      theaterExit: "Exit theater mode",
      fullscreen: "Full screen",
      fullscreenExit: "Exit full screen",
    },
    heights,
    quality,
    level,
    chooseQuality,
    loop,
    setLoop,
    openShortcuts: () => setKeysOpen(true),
    downloadHref,
    canPip: false,
    inPip: false,
    togglePip: () => undefined,
    coverFull,
    covering,
    toggleCover: () => setCovering((c) => !c),
  };

  const shortcuts: [string, string][] = [
    ["Space · K", "Play / pause"],
    ["← →", "Back / forward 5 s"],
    ["J L", "Back / forward 10 s"],
    ["↑ ↓", "Volume"],
    ["0–9", "Jump to 0–90 %"],
    ["< >", "Slower / faster"],
    ["M", "Mute"],
    ["F", "Full screen"],
    ["?", "Show shortcuts"],
  ];

  return (
    <div
      onKeyDown={onKeyDown}
      data-covering={covering || undefined}
      className={cn(covering ? "fixed inset-0 z-[70] bg-black" : "aspect-video w-full", className)}
    >
      <QraityPlayerContext.Provider value={extras}>
        <VjsPlayer title={title}>
          <VideoSkin
            className="size-full"
            style={
              {
                "--media-accent-color": accent,
                "--media-accent-text-color": "#000",
                "--media-border-radius": covering ? "0" : "0.75rem",
                "--media-font-family": "var(--font-sans)",
              } as React.CSSProperties
            }
          >
            <Video
              ref={video}
              {...(src !== undefined && { src })}
              poster={poster}
              playsInline
              autoPlay={autoPlay}
              muted={muted}
              preload="auto"
              onLoadedMetadata={(e) => {
                if (initialTime) e.currentTarget.currentTime = initialTime;
                onTime?.(e.currentTarget.currentTime);
              }}
              onTimeUpdate={(e) => onTime?.(e.currentTarget.currentTime)}
              onSeeked={(e) => onTime?.(e.currentTarget.currentTime)}
              loop={loop}
              disablePictureInPicture
              controlsList="nodownload noremoteplayback"
            />
            {keysOpen ? (
              <div
                role="dialog"
                aria-label="Keyboard shortcuts"
                className="absolute top-1/2 left-1/2 z-50 w-[min(400px,calc(100%-24px))] -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-black/80 p-2 text-white shadow-2xl"
              >
                <div className="flex items-center justify-between px-3 pt-2 pb-1.5">
                  <p className="text-[11px] font-bold tracking-[0.08em] text-white/55 uppercase">Keyboard shortcuts</p>
                  <button
                    type="button"
                    onClick={() => setKeysOpen(false)}
                    className="cursor-pointer rounded-lg px-2 py-1 text-[13px] font-semibold text-white/75 hover:bg-white/10 hover:text-white"
                  >
                    Close
                  </button>
                </div>
                <ul className="max-h-[60cqh] overflow-y-auto">
                  {shortcuts.map(([keys, label]) => (
                    <li key={keys} className="flex items-center justify-between gap-4 px-3 py-1.5 text-sm">
                      <span className="text-white/85">{label}</span>
                      <kbd className="rounded-md bg-white/12 px-2 py-0.5 font-sans text-[13px] font-bold whitespace-nowrap">
                        {keys}
                      </kbd>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </VideoSkin>
        </VjsPlayer>
      </QraityPlayerContext.Provider>
    </div>
  );
}
