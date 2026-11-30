"use client";

import { useEffect, useRef, useState } from "react";
import { formatTime } from "@/lib/time";
import { PauseIcon, PlayIcon } from "../solar/linear";
import TimeField from "../TimeField";
import StreamPlayer from "./StreamPlayer";
import TwitchPlayer from "./TwitchPlayer";
import type { PickerPlayer } from "./types";
import YouTubePlayer from "./YouTubePlayer";

// "Pick on video", an option next to typing the times: the video in a player, Start/End fields, a two-dot
// slider and Preview. The player is the site's own (YouTube, Twitch) or the page's (files, Kick's HLS); the cut
// itself is still made by the server, frame-exact, from the times picked here.

/** Which player shows the source, and what it needs. */
export type PickerMedia =
  | { kind: "youtube"; videoId: string; live: boolean; streamStart: number | null }
  | { kind: "twitch"; videoId: string }
  | { kind: "stream"; url: string; type: "hls" | "file" };

const MIN_CLIP = 1;
// Longer than this, the main slider zooms in around the clip (on a 3-hour video a 30 s clip would be under a pixel
// and its two dots one blob), and a thin line above shows the whole video.
const ZOOM_FROM = 10 * 60;
/** The zoomed slider spans about three clips, never less than 3 minutes. */
const zoomWidth = (len: number) => Math.max(180, len * 3);
const round = (t: number) => Math.round(t * 10) / 10;

export type PickerClip = { id: number; label: string };
type Edge = "start" | "end" | "both";

export default function VideoPicker({
  media, length, live, earliest, start, end, maxClip, fmt, parse, clips, activeId, onSelectClip, onChange, onUnavailable,
}: {
  media: PickerMedia;
  /** Video length now, in the clip clock (for a live stream: where it is now, growing), or null if the lookup
   *  couldn't tell (a Kick/Twitch replay still being recorded): then the player's own is used. */
  length: number | null;
  /** Still live: a new clip starts as the last 30 s instead of the first. */
  live: boolean;
  /** The oldest moment that can still be cut (YouTube live), or null: from 0. */
  earliest: number | null;
  start: number | null;
  end: number | null;
  maxClip: number;
  /** Clip clock -> what the page shows. */
  fmt: (seconds: number) => string;
  /** What the page shows -> clip clock (null if it can't be read). */
  parse: (text: string) => number | null;
  clips: PickerClip[];
  activeId: number;
  onSelectClip: (id: number) => void;
  onChange: (range: { start: number; end: number }) => void;
  onUnavailable: (reason: string) => void;
}) {
  const [player, setPlayer] = useState<PickerPlayer | null>(null);
  const [approx, setApprox] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const playUntil = useRef<number | null>(null);

  // The player's idea of the length, for when the lookup has none (it grows while a replay is recorded).
  const [playerLength, setPlayerLength] = useState<number | null>(null);
  const known = length ?? playerLength;
  // The slider's range: the whole video (or replay so far), or what YouTube still keeps of a live stream.
  const lo = earliest !== null ? Math.max(0, earliest) : 0;
  const hi = Math.max(lo + MIN_CLIP, known ?? lo + MIN_CLIP);

  // Preview stops at the clip's end; the button follows the player (it has its own controls too).
  useEffect(() => {
    if (!player) return;
    const id = setInterval(() => {
      const t = player.time();
      if (playUntil.current !== null && t !== null && t >= playUntil.current) {
        player.pause();
        playUntil.current = null;
      }
      setPreviewing(playUntil.current !== null && player.playing());
      const d = player.duration();
      if (d !== null) setPlayerLength((old) => (old !== null && Math.abs(old - d) < 1 ? old : d));
    }, 200);
    return () => clearInterval(id);
  }, [player]);

  // A clip with no times yet gets a starting range once the length is known, so there are dots to drag: the
  // first 30 s of a video, or the last 30 s of a stream that is still live.
  useEffect(() => {
    if (known === null || start !== null || end !== null) return;
    const len = known;
    if (live) onChange({ start: round(Math.max(lo, len - 30)), end: round(len) });
    else onChange({ start: lo, end: round(Math.min(len, lo + 30)) });
    // Only when the length first becomes known for an empty clip.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [known === null, activeId]);

  // Slider values are milliseconds (native range inputs: smooth on every device). While a dot moves only this
  // component re-renders, and the video stays put; the clip's times (and the rest of the page) update, and the
  // video shows the frame, when the dot is let go.
  const [moving, setMoving] = useState<{ edge: Edge; start: number; end: number } | null>(null);
  const s = moving ? moving.start : start;
  const e = moving ? moving.end : end;
  const ms = (t: number) => Math.round(t * 1000);

  // The main slider's span: the whole video, or (long videos) a window around the clip. Worked out from the clip
  // as committed and frozen while a dot moves, so the line never shifts under the finger; after a dot is let go
  // it re-centres, so dragging further continues from there.
  const zoomed = hi - lo > ZOOM_FROM;
  const lastView = useRef<[number, number]>([lo, hi]);
  if (!moving) {
    if (!zoomed || start === null || end === null) lastView.current = [lo, hi];
    else {
      const w = Math.min(hi - lo, zoomWidth(Math.abs(end - start)));
      const mid = (start + end) / 2;
      const a = Math.min(hi - w, Math.max(lo, mid - w / 2));
      lastView.current = [a, a + w];
    }
  }
  const [vlo, vhi] = lastView.current;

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
    if (edge === "both") {
      // The overview line moves the whole clip, keeping its length.
      const len = Math.abs(base.end - base.start);
      const from = Math.min(hi - len, Math.max(lo, t));
      setMoving({ edge, start: from, end: from + len });
      return;
    }
    // The dots may cross (when they sit close together): whichever is earlier becomes the start when let go.
    setMoving(edge === "start" ? { ...base, edge, start: t } : { ...base, edge, end: t });
  }
  function letGo() {
    if (!moving) return;
    commit(moving.start, moving.end);
    playUntil.current = null;
    player?.seek(moving.edge === "end" ? moving.end : moving.start, false);
    setMoving(null);
  }
  function typed(edge: Edge, text: string) {
    const t = parse(text);
    if (t === null) return;
    if (edge === "start") commit(t, end !== null && end > t ? end : t + 30);
    else commit(start !== null && start < t ? start : t - 30, t);
  }
  function preview() {
    if (!player || start === null || end === null) return;
    playUntil.current = end;
    player.seek(start, true);
    setPreviewing(true);
  }
  function stopPreview() {
    playUntil.current = null;
    player?.pause();
    setPreviewing(false);
  }

  /** One decimal, always ("1:02:03.0", "5:24.6"), so the fields keep their width. */
  const fixed = (t: number) => {
    const [whole, frac = "0"] = fmt(round(t)).split(".");
    return `${whole}.${frac[0]}`;
  };
  const hasClip = s !== null && e !== null;
  const lenNow = hasClip ? Math.round(Math.abs(e! - s!) * 1000) / 1000 : 0;
  const tooLong = lenNow > maxClip;
  const [lenWhole, lenFrac = "0"] = formatTime(round(lenNow)).split(".");
  // Positions on the main slider (its span, maybe zoomed) and on the overview line (the whole video).
  const pct = (t: number) => ((Math.min(vhi, Math.max(vlo, t)) - vlo) / (vhi - vlo)) * 100;
  const pctAll = (t: number) => ((Math.min(hi, Math.max(lo, t)) - lo) / (hi - lo)) * 100;
  const events = { onReady: setPlayer, onUnavailable };

  return (
    <section className="card cc-rise space-y-5" aria-label="Pick the clip on the video">
      <div className="relative aspect-video overflow-hidden rounded-lg bg-black ring-1 ring-white/10">
        {media.kind === "youtube" && (
          <YouTubePlayer videoId={media.videoId} live={media.live} streamStart={media.streamStart}
            onApprox={() => setApprox(true)} {...events} />
        )}
        {media.kind === "twitch" && <TwitchPlayer videoId={media.videoId} {...events} />}
        {media.kind === "stream" && <StreamPlayer url={media.url} type={media.type} {...events} />}
        {/* The site's player has its own loading indicator; the embeds get this one. */}
        {!player && media.kind !== "stream" && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center">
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
              // after: a taller touch area than the small pill.
              className={`relative rounded-full px-3 py-1 text-xs transition after:absolute after:inset-x-0 after:-inset-y-2
                after:content-[''] ${c.id === activeId
                ? "bg-brand font-semibold text-black" : "bg-white/[0.06] text-zinc-300 hover:bg-white/10"}`}>
              {c.label}
            </button>
          ))}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <TimeField label="Start" value={s === null ? null : fixed(s)} onCommit={(text) => typed("start", text)} />
        <TimeField label="End" value={e === null ? null : fixed(e)} invalid={tooLong} onCommit={(text) => typed("end", text)} />
      </div>

      {/* Long videos: the whole video on a thin line, the clip as a green mark and the zoomed span around it.
          Drag the mark, or tap anywhere, to move the clip there (it keeps its length). */}
      {zoomed && hasClip && (
        <div className="space-y-1">
          <div className="cc-range cc-range-overview relative h-4">
            <div aria-hidden className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-white/10" />
            <div aria-hidden className="absolute top-1/2 h-2.5 -translate-y-1/2 rounded-sm bg-white/15"
              style={{ left: `${pctAll(vlo)}%`, width: `${pctAll(vhi) - pctAll(vlo)}%` }} />
            <input type="range" aria-label="Move the clip within the whole video"
              aria-valuetext={fixed(Math.min(s!, e!))}
              min={ms(lo)} max={ms(Math.max(lo, hi - lenNow))} step={1000} value={ms(Math.min(s!, e!))}
              onChange={(ev) => slide("both", Number(ev.target.value))}
              onPointerUp={letGo} onKeyUp={letGo} onBlur={letGo}
              className={tooLong ? "cc-range-red" : undefined} />
          </div>
          <div className="flex justify-between font-mono text-[10px] text-zinc-500 tabular-nums">
            <span>{fmt(Math.ceil(lo))}</span>
            <span>whole video</span>
            <span>{fmt(Math.floor(hi))}</span>
          </div>
        </div>
      )}

      {/* Two dots on one thin line (zoomed in around the clip on long videos). */}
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
              min={ms(vlo)} max={ms(vhi)} step={100} value={ms(t ?? (edge === "start" ? vlo : vhi))}
              onChange={(ev) => slide(edge, Number(ev.target.value))}
              onPointerUp={letGo} onKeyUp={letGo} onBlur={letGo}
              className={tooLong ? "cc-range-red" : undefined} />
          );
        })}
      </div>
      {zoomed && hasClip && (
        <div className="-mt-3 flex justify-between font-mono text-[10px] text-zinc-500 tabular-nums">
          <span>{fmt(Math.ceil(vlo))}</span>
          <span>zoomed in</span>
          <span>{fmt(Math.floor(vhi))}</span>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <button type="button" disabled={!player || !hasClip} onClick={() => (previewing ? stopPreview() : preview())}
          className="inline-flex h-11 items-center justify-center gap-2 rounded-lg text-sm font-semibold text-brand ring-1 ring-brand/60
            transition hover:bg-brand/10 disabled:opacity-40">
          {previewing ? (
            <PauseIcon className="size-4" />
          ) : (
            <PlayIcon className="size-4" />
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
