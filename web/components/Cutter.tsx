"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, poll, type JobState, type Output, type SiteConfig, type Source } from "@/lib/api";
import { cleanTimeInput, formatBytes, formatTime, smartParseTime } from "@/lib/time";
import { ClipPlayer } from "./ClipPlayer";
import { ClipShareButton } from "./Share";
import { CutButton, LoadButton } from "./ActionButtons";
import DoneToast from "./DoneToast";
import { playChime, primeChime } from "@/lib/chime";
import { CloseIcon, DownloadIcon, VideoFrameIcon } from "./solar/linear";
import StoryButton from "./StoryButton";
import VideoPicker, { type PickerMedia } from "./picker/VideoPicker";
import QuickClipMenu from "./QuickClipMenu";
import Turnstile from "./Turnstile";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";

type Mark = "start" | "end";
type Preview = {
  /** "clip": the whole clip (start → end); "start": only the 16 s around the start (no end yet). */
  kind: "clip" | "start";
  status: "loading" | "done" | "error";
  at: number;
  until?: number;
  url?: string;
  poster?: string;
  /** Absolute time (in the cut's clock) of the preview video's 0 s. */
  base?: number;
  error?: string;
};
type ClipRow = {
  id: number; name: string; start: string; end: string; combine: boolean; preview?: Preview; flash?: string;
  /** Fields the user has left at least once: only those (or a Cut attempt) can show errors. */
  touched?: { start?: boolean; end?: boolean };
};
type Field = "start" | "end";

/** A finished cut, kept (in this browser) until its download links expire. */
type Result = { jobId: string; title: string | null; outputs: Output[]; expiresAt: number; sigs: string[] };
const RESULTS_KEY = "clipcutter.results.v1";
/** The cut still being made, so a reload picks it back up instead of losing it (the server keeps going). */
const PENDING_KEY = "clipcutter.pending.v1";
type Pending = { jobId: string; title: string | null; sigs: string[]; startedAt: number };
/** Same as poll()'s limit: a job older than this is given up on. */
const JOB_MAX_MS = 20 * 60_000;

/** Rows become output files: a row plus the rows it is "combined with". */
function groupRows(rows: ClipRow[]): ClipRow[][] {
  const groups: ClipRow[][] = [];
  let cur: ClipRow[] = [];
  rows.forEach((r, i) => {
    cur.push(r);
    if (!(r.combine && i < rows.length - 1)) {
      groups.push(cur);
      cur = [];
    }
  });
  return groups;
}

/** End minus start, to the millisecond: 324.6 - 144.6 is 180.00000000000003 in floating point, not over 3:00. */
function clipLength(s: number, e: number): number {
  return Math.round((e - s) * 1000) / 1000;
}

/** "1080p30" -> "1080p", "720p60" -> "720p60": the names YouTube shows. */
// How long a live stream has been running: "4 min", "1 h 43 min", "72 days".
function runningFor(seconds: number): string {
  const min = Math.max(0, Math.floor(seconds / 60));
  if (min < 60) return `${min} min`;
  if (min < 48 * 60) return min % 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min / 60} h`;
  return `${Math.floor(min / 1440)} days`;
}

function qualityName(q: string): string {
  return q.replace(/p(24|25|30)$/, "p");
}

/** Fingerprint of one output: same video, quality, names and times = already cut, no need to redo it. */
function groupSig(source: Source, quality: string, group: ClipRow[]): string {
  return JSON.stringify([source.source_key ?? source.source_id, quality, group.map((r) => [r.name.trim(), smartParseTime(r.start), smartParseTime(r.end)])]);
}

function loadResults(): Result[] {
  try {
    const now = Date.now() / 1000;
    const list = JSON.parse(localStorage.getItem(RESULTS_KEY) || "[]") as Result[];
    return Array.isArray(list) ? list.filter((r) => r.expiresAt > now + 30) : [];
  } catch {
    return [];
  }
}
/** Every change to "Your clips" goes through here: re-read what's stored (another tab may have added or
 *  removed clips since this tab last looked), apply the change, store it. Writing this tab's own copy
 *  instead let an open tab's stale list overwrite clips made in another tab. */
function changeStoredResults(fn: (stored: Result[]) => Result[]): Result[] {
  const next = fn(loadResults());
  try {
    localStorage.setItem(RESULTS_KEY, JSON.stringify(next));
  } catch {
    /* storage full or disabled: results still work for this visit */
  }
  return next;
}

function loadPending(): Pending | null {
  try {
    const p = JSON.parse(localStorage.getItem(PENDING_KEY) || "null") as Pending | null;
    return p && typeof p.jobId === "string" && Date.now() - p.startedAt < JOB_MAX_MS ? p : null;
  } catch {
    return null;
  }
}

function savePending(p: Pending | null) {
  try {
    if (p) localStorage.setItem(PENDING_KEY, JSON.stringify(p));
    else localStorage.removeItem(PENDING_KEY);
  } catch {
    /* storage full or disabled: the cut still finishes on this visit */
  }
}

type Issue = { field: Field | "row"; msg: string } | null;

let nextId = 1;
const newRow = (n: number, start = "", end = ""): ClipRow => ({
  id: nextId++, name: `Play ${n}`, start, end, combine: false,
});

const SITE_LABEL = { kick: "Kick", twitch: "Twitch", youtube: "YouTube" } as const;

export default function Cutter() {
  const [config, setConfig] = useState<SiteConfig | null>(null);
  const [url, setUrl] = useState("");
  const [probing, setProbing] = useState(false);
  const [probeError, setProbeError] = useState<string | null>(null);
  const [source, setSource] = useState<Source | null>(null);
  const [quality, setQuality] = useState("");
  const [rows, setRows] = useState<ClipRow[]>([newRow(1)]);
  const [job, setJob] = useState<JobState | null>(null);
  const [results, setResults] = useState<Result[]>([]);
  const [jobError, setJobError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [turnstileKey, setTurnstileKey] = useState(0);
  const flashTimers = useRef<Record<number, ReturnType<typeof setTimeout>>>({});
  /** The clip the YouTube range bar edits (its row is highlighted). */
  const [activeId, setActiveId] = useState<number>(1);
  /** Why YouTube's player can't be used for this video (embedding off...): Preview clip still works. */
  const [embedError, setEmbedError] = useState<string | null>(null);
  /** The video picker is an option: typing times is the default; the button in the video card opens it. */
  const [picking, setPicking] = useState(false);
  /** Set when the user presses Cut: from then on every problem is shown, even untouched fields. */
  const [attempted, setAttempted] = useState(false);

  useEffect(() => {
    api<SiteConfig>("/config").then(setConfig).catch(() => setConfig(null));
  }, []);

  // Finished clips survive a reload until their links expire. The stored list is the truth, shared by all
  // tabs: show it on load, whenever another tab changes it, and each minute (expired clips drop out on read).
  useEffect(() => {
    const show = () => setResults(loadResults());
    show();
    const onStorage = (e: StorageEvent) => {
      if (e.key === RESULTS_KEY || e.key === null) show();
    };
    window.addEventListener("storage", onStorage);
    const id = setInterval(show, 60_000);
    return () => {
      window.removeEventListener("storage", onStorage);
      clearInterval(id);
    };
  }, []);
  const changeResults = useCallback((fn: (stored: Result[]) => Result[]) => setResults(changeStoredResults(fn)), []);

  const limits = config?.limits;

  // A live replay keeps growing after the lookup measured it: tick a clock so the page knows
  // where the stream is now (and so does every check below).
  // 0 until the browser sets it (Date.now() is not allowed while the page is prerendered).
  const [nowSec, setNowSec] = useState(0);
  useEffect(() => {
    if (!source?.is_live) return;
    setNowSec(Date.now() / 1000);
    const id = setInterval(() => setNowSec(Date.now() / 1000), 1000);
    return () => clearInterval(id);
  }, [source?.is_live]);
  const videoLength: number | null = !source?.duration ? null
    : source.is_live && source.probed_at && nowSec ? source.duration + Math.max(0, nowSec - source.probed_at)
    : source.duration;
  // YouTube, still live: it keeps live_window_keep seconds behind the live edge, never less than what it held at
  // lookup. Past that, the oldest time moves forward with the edge (+10 s margin); a stream younger than 12 h
  // keeps its start. Same rule as the server (store.earliest_start).
  const earliestStart: number | null = !(source?.youtube_live && source.live_window_start != null
    && source.probed_at && nowSec) ? null
    : source.live_window_keep != null && videoLength
      ? Math.max(source.live_window_start, videoLength - source.live_window_keep + 10)
      : source.live_window_start + Math.max(0, nowSec - source.probed_at) + 10;
  // Live YouTube: times count from 0:00, the oldest moment that could still be clipped when the stream was
  // looked up, to the live edge. A stream younger than ~12 h simply counts from its start; a 24/7 stream from
  // ~12 h ago. Its own clock (hours since it began, "16196:42:30") would mean nothing to anyone.
  const zero = source?.youtube_live && source.live_window_start ? source.live_window_start : 0;
  const ft = (sec: number) => formatTime(Math.max(0, sec - zero));
  const pt = (text: string) => {
    const v = smartParseTime(text);
    return v === null ? null : v + zero;
  };

  async function onProbe(e?: React.FormEvent) {
    e?.preventDefault();
    setProbeError(null);
    setSource(null);
    setJob(null);
    setJobError(null);
    if (!url.trim()) return;
    setProbing(true);
    try {
      const { probe_id } = await api<{ probe_id: string }>("/probe", { url });
      const res = await poll<{ status: string; result?: Source; error?: string }>(`/probe/${probe_id}`,
        undefined, 800, 3 * 60_000);
      if (res.status === "error" || !res.result) throw new ApiError(res.error || "Couldn't read this link.", 400);
      setSource(res.result);
      setEmbedError(null);
      setPicking(false);
      setQuality(res.result.qualities[0] || "1080p60");
      setRows((r) => r.map((row) => ({ ...row, preview: undefined })));
    } catch (err) {
      setProbeError(err instanceof Error ? err.message : "Couldn't read this link.");
    } finally {
      setProbing(false);
    }
  }

  const update = (id: number, patch: Partial<ClipRow>) =>
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  const requestPreview = useCallback(async (row: ClipRow) => {
    if (!source) return;
    const at = pt(row.start);
    if (at === null) {
      update(row.id, { preview: { kind: "start", status: "error", at: 0, error: "Type a start time first (e.g. 1:02:03)." } });
      return;
    }
    const endT = pt(row.end);
    const until = endT !== null && endT > at && (!limits || endT - at <= limits.max_clip_seconds) ? endT : undefined;
    const kind = until !== undefined ? "clip" : "start";
    update(row.id, { preview: { kind, status: "loading", at, until } });
    try {
      const { preview_id } = await api<{ preview_id: string }>("/preview", {
        source_id: source.source_id, at, until, quality,
      });
      const res = await poll<{ status: string; url?: string; poster?: string; base?: number; error?: string }>(
        `/preview/${preview_id}`, undefined, 800, 8 * 60_000);
      setRows((rs) => rs.map((r) => {
        if (r.id !== row.id || r.preview?.at !== at || r.preview?.until !== until) return r; // replaced meanwhile
        return { ...r, preview: res.status === "done"
          ? { kind, status: "done", at, until, url: res.url, poster: res.poster, base: res.base }
          : { kind, status: "error", at, until, error: res.error || "Preview failed." } };
      }));
    } catch (err) {
      update(row.id, { preview: { kind, status: "error", at, until, error: err instanceof Error ? err.message : "Preview failed." } });
    }
  }, [source, quality, limits]);

  function flash(id: number, msg: string) {
    update(id, { flash: msg });
    clearTimeout(flashTimers.current[id]);
    flashTimers.current[id] = setTimeout(() => update(id, { flash: undefined }), 4000);
  }

  /**
   * When a time field loses focus: rewrite it as clean h:mm:ss and fix what's obviously meant
   * (end before start: swapped; end past the video: moved to its last second).
   */
  function commitTime(id: number, field: Field, typed: string) {
    const found = rows.find((x) => x.id === id);
    if (!found) return;
    // Use what is in the field right now (state may be a render behind).
    const r: ClipRow = { ...found, [field]: cleanTimeInput(typed) };
    const next: ClipRow = { ...r, touched: { ...r.touched, [field]: true } };
    const notes: string[] = [];
    const v = pt(r[field]);
    if (v !== null) {
      next[field] = ft(v);
      let s = pt(next.start);
      let e = pt(next.end);
      if (s !== null && e !== null && e < s) {
        [s, e] = [e, s];
        next.start = ft(s);
        next.end = ft(e);
        notes.push("Swapped start and end");
      }
      const dur = videoLength;
      if (dur && e !== null && e > dur) {
        e = Math.floor(dur);
        next.end = ft(e);
        notes.push(source?.is_live ? `End moved to where the stream is now (${ft(e)})`
          : `End moved to the end of the video (${formatTime(e)})`);
      }
    }
    update(id, { start: next.start, end: next.end, touched: next.touched });
    if (notes.length) flash(id, notes.join(" · "));
  }

  /** "Set start/end here" from the preview player: keeps the other end sensible. */
  function setHere(row: ClipRow, kind: Mark, t: number) {
    const s = pt(row.start);
    const e = pt(row.end);
    const patch: Partial<ClipRow> = {};
    if (kind === "start") {
      patch.start = ft(t);
      if (e === null || e <= t) patch.end = ft(t + 30);
    } else {
      patch.end = ft(t);
      if (s === null || s >= t) patch.start = ft(Math.max(0, t - 30));
    }
    update(row.id, patch);
    flash(row.id, `${kind === "start" ? "Start" : "End"} set to ${ft(t)}`);
  }

  // Client-side validation mirrors the server's. `issueFor(r, true)` is what the user sees (only for fields
  // they have left, or everything after a Cut attempt); `issueFor(r, false)` decides whether Cut may go.
  function issueFor(r: ClipRow, gated: boolean): Issue {
    const show = (f: Field) => !gated || attempted || !!r.touched?.[f];
    const s = pt(r.start);
    const e = pt(r.end);
    const dur = videoLength;
    if (!r.start.trim()) return show("start") ? { field: "start", msg: "Add a start time." } : null;
    if (s === null) return show("start") ? { field: "start", msg: "Can't read this start time. Try h:mm:ss, e.g. 1:02:03." } : null;
    if (earliestStart !== null && s < earliestStart)
      return show("start") ? { field: "start", msg: `That part of the live stream is no longer reachable on YouTube: `
        + `start at ${ft(Math.ceil(earliestStart))} or later (or clip it once the stream ends).` } : null;
    if (dur && s >= dur)
      return show("start") ? { field: "start", msg: source?.is_live
        ? `That's ahead of the stream: it is only at ${ft(Math.floor(dur))} right now.`
        : `Start is after the end of the video (it is ${formatTime(dur)} long).` } : null;
    if (!r.end.trim()) return show("end") ? { field: "end", msg: "Add an end time." } : null;
    if (e === null) return show("end") ? { field: "end", msg: "Can't read this end time. Try h:mm:ss, e.g. 1:02:33." } : null;
    if (e <= s) return show("end") ? { field: "end", msg: "The clip needs some length: the end is the same as the start." } : null;
    if (limits && clipLength(s, e) > limits.max_clip_seconds)
      return show("end") || show("start")
        ? { field: "row", msg: `This clip is ${formatTime(clipLength(s, e))} long; the maximum is ${formatTime(limits.max_clip_seconds)} per clip.` }
        : null;
    return null;
  }
  const rowIssues = rows.map((r) => issueFor(r, true));
  const rowBlocking = rows.map((r) => issueFor(r, false));
  // Only outputs that have no finished result yet are cut; already-cut ones are skipped.
  const doneSigs = new Set(results.flatMap((r) => r.sigs));
  const groups = groupRows(rows);
  const groupDone = groups.map((g) => !!source && doneSigs.has(groupSig(source, quality, g)));
  const pendingGroups = groups.filter((_, gi) => !groupDone[gi]);
  const rowDone = new Set(groups.flatMap((g, gi) => (groupDone[gi] ? g.map((r) => r.id) : [])));
  const total = pendingGroups.flat().reduce((acc, r) => {
    const s = pt(r.start), e = pt(r.end);
    return s !== null && e !== null && e > s ? acc + clipLength(s, e) : acc;
  }, 0);
  const totalTooLong = !!limits && total > limits.max_job_total_seconds;
  const needsCaptcha = !!config?.turnstile_site_key;
  const busyJob = job && (job.status === "queued" || job.status === "running");
  // Cut stays pressable so a press can reveal what's missing; it only goes ahead when nothing blocks.
  const canCut = !!source && source.seekable && !submitting && !busyJob && (!needsCaptcha || !!token)
    && pendingGroups.length > 0;
  const cutLabel = pendingGroups.length === 0 ? "All clips are cut"
    : pendingGroups.length === groups.length ? "Cut"
    : `Cut ${pendingGroups.length} new clip${pendingGroups.length > 1 ? "s" : ""}`;
  const allValid = rowBlocking.every((x) => x === null) && !totalTooLong;
  // YouTube live: how many seconds back it reaches right now (null = no such limit).
  const liveWindow = earliestStart !== null && videoLength ? videoLength - (earliestStart - 10) : null;
  const quickOk = !!source && source.seekable && !submitting && !busyJob && (!needsCaptcha || !!token);

  // Optional: pick the times on the video itself (YouTube's own player). Typing them stays the default.
  // The player that can show this source: YouTube's or Twitch's own, or the page's (clip files, Kick streams).
  const media: PickerMedia | null = !source?.player ? null
    : source.player === "youtube" && source.video_id
      ? { kind: "youtube", videoId: source.video_id, live: !!source.youtube_live, streamStart: source.stream_start ?? null }
    : source.player === "twitch" && source.video_id ? { kind: "twitch", videoId: source.video_id }
    : (source.player === "hls" || source.player === "file") && source.stream_url
      ? { kind: "stream", url: source.stream_url, type: source.player }
    : null;
  const canPick = !!media && !!source?.seekable && !embedError;
  const scrubber = canPick && picking;
  const activeRow = rows.find((r) => r.id === activeId) ?? rows[0];

  // "Your clip is ready" (with a ding) when a cut finishes: how many clips, or null when not shown.
  const [doneToast, setDoneToast] = useState<number | null>(null);
  const closeToast = useCallback(() => setDoneToast(null), []);
  const yourClips = useRef<HTMLElement>(null);

  /** Follows a cut until it ends; finished clips go into "Your clips". Remembered across reloads meanwhile. */
  async function followJob(p: Pending) {
    savePending(p);
    try {
      const final = await poll<JobState>(`/jobs/${p.jobId}`, setJob, 1000,
        Math.max(1000, p.startedAt + JOB_MAX_MS - Date.now()));
      if (final.status === "error") setJobError(final.error || "Processing failed.");
      if (final.status === "done") {
        changeResults((rs) => [{
          jobId: p.jobId, title: p.title, outputs: final.outputs, sigs: p.sigs,
          expiresAt: final.expires_at ?? Date.now() / 1000 + (limits?.file_ttl_seconds ?? 3600),
        }, ...rs.filter((r) => r.jobId !== p.jobId)]);
        setJob(null);
        setDoneToast(final.outputs?.length || 1);
        playChime();
      }
    } finally {
      savePending(null);
    }
  }

  // After a reload: a cut that was still being made shows its progress again and lands in "Your clips".
  const resumed = useRef(false);
  useEffect(() => {
    if (resumed.current) return;
    resumed.current = true;
    const p = loadPending();
    if (!p) return savePending(null);
    setJob({ status: "queued", progress: 0, outputs: [] });
    followJob(p).catch((err) => {
      setJob(null);
      // Gone from the server (expired): nothing to show. Anything else: say so.
      if (!(err instanceof ApiError && err.status === 404)) {
        setJobError(err instanceof Error ? err.message : "Something went wrong.");
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on load
  }, []);

  /** Sends one job and follows it. */
  async function submitJob(clips: unknown[], sigs: string[]) {
    if (!source) return;
    // Still inside the click: the browser lets the page make the "ready" sound later.
    primeChime();
    setJobError(null);
    setSubmitting(true);
    setJob(null);
    try {
      const { job_id } = await api<{ job_id: string }>("/jobs", {
        source_id: source.source_id, quality, turnstile_token: token, clips,
      });
      setSubmitting(false);
      await followJob({ jobId: job_id, title: source.title, sigs, startedAt: Date.now() });
    } catch (err) {
      setJobError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setSubmitting(false);
      if (needsCaptcha) {
        setToken(null);
        setTurnstileKey((k) => k + 1);
      }
    }
  }

  async function onCut() {
    if (!source) return;
    if (!allValid) {
      setAttempted(true);
      return;
    }
    if (pendingGroups.length === 0) return;
    await submitJob(
      pendingGroups.flatMap((g) => g.map((r, j) => ({ name: r.name,
        start: pt(r.start) ?? r.start, end: pt(r.end) ?? r.end,
        combine_with_next: j < g.length - 1 }))),
      pendingGroups.map((g) => groupSig(source, quality, g)),
    );
  }

  /** One click: "the last N seconds", resolved by the server from the live edge when the job runs. */
  async function onQuickCut(seconds: number, label: string) {
    await submitJob([{ name: `Last ${label}`, last: seconds }], []);
  }

  return (
    <div className="space-y-6">
      <form onSubmit={onProbe} className="flex flex-col gap-3 sm:flex-row">
        <input
          className="input flex-1 py-3.5 text-base sm:py-2.5"
          placeholder="Paste a Kick, Twitch or YouTube link"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          aria-label="Video link"
        />
        <LoadButton busy={probing} disabled={probing || !url.trim()}
          className="py-3.5 text-base sm:w-36 sm:py-2.5 sm:text-sm" />
      </form>
      {probeError && <Alert kind="error">{probeError}</Alert>}

      {source && (
        <section className="card cc-rise relative flex flex-col gap-4 sm:flex-row">
          {canPick && (
            // Optional: watch the video here and pick the times on it. Typing them stays the default.
            <button type="button" onClick={() => setPicking((p) => !p)} aria-pressed={picking}
              aria-label={picking ? "Hide the video" : "Pick the times on the video"}
              className={`group absolute top-3 right-3 z-10 grid size-8 place-items-center rounded-lg ring-1 transition after:absolute after:-inset-1.5 after:content-[''] ${picking
                ? "bg-brand text-black ring-brand" : "bg-black/40 text-zinc-300 ring-white/15 hover:text-white hover:ring-brand/60"}`}>
              <VideoFrameIcon className="size-4" />
              <span className="pointer-events-none absolute top-full right-0 mt-1.5 rounded-md bg-zinc-800 px-2 py-1 text-[11px]
                whitespace-nowrap text-zinc-100 opacity-0 shadow-lg transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                {picking ? "Hide video" : "Pick on video"}
              </span>
            </button>
          )}
          <Thumbnail key={source.thumbnail ?? ""} src={source.thumbnail} />
          <div className="min-w-0 flex-1 space-y-2">
            <div className={`flex flex-wrap items-center gap-2 text-xs ${canPick ? "pr-10" : ""}`}>
              <span className="pill">{SITE_LABEL[source.site]}</span>
              {source.is_live ? <span className="pill inline-flex items-center gap-1.5 bg-red-600/90 text-white"><span className="size-1.5 rounded-full bg-white" aria-hidden />LIVE</span>
                : <span className="pill">Not live</span>}
              {source.is_live && videoLength ? (
                <span className="pill font-mono" title="Where the stream's replay is now. It keeps counting.">
                  Live now {formatTime(Math.max(0, Math.floor(videoLength - zero)))}
                </span>
              ) : source.is_live && source.live_since && nowSec ? (
                <span className="pill font-mono" title="How long the stream has been live. It keeps counting.">
                  Live now {formatTime(Math.max(0, Math.floor(nowSec - source.live_since)))}
                </span>
              ) : source.duration ? <span className="pill">Length {formatTime(source.duration)}</span> : null}
              {/* Only when 0:00 isn't the stream's start (a 24/7 stream): otherwise Live now already says it. */}
              {source.youtube_live && source.stream_start && nowSec && zero > 60 ? (
                <span className="pill" title={`Started ${new Date(source.stream_start * 1000).toLocaleString()}`}>
                  Live for {runningFor(nowSec - source.stream_start)}
                </span>
              ) : null}
              {zero > 0 && source.duration && (
                <span className="pill" title="This stream started long ago; YouTube keeps only its recent part. Times here count from the oldest moment it keeps.">
                  0:00 = {source.duration - zero >= 7200 ? `${Math.round((source.duration - zero) / 3600)} h`
                    : `${Math.round((source.duration - zero) / 60)} min`} ago
                </span>
              )}
              {earliestStart !== null && earliestStart - zero > 30 && (
                <span className="pill font-mono" title="The oldest moment of this live stream YouTube still lets us reach">
                  Clip from {formatTime(Math.max(0, Math.ceil(earliestStart - zero)))}
                </span>
              )}
              {source.uploader && <span className="pill">{source.uploader}</span>}
            </div>
            <h2 className="break-words text-lg font-semibold leading-snug">{source.title}</h2>
            <div className="flex items-center gap-2 text-sm">
              <span id="quality-label" className="text-zinc-400">Quality</span>
              <Select value={quality} onValueChange={(q) => {
                setQuality(q);
                // Renditions of a stream are not time-aligned: previews of another quality would mislead.
                setRows((rs) => rs.map((r) => ({ ...r, preview: undefined })));
              }}>
                <SelectTrigger aria-labelledby="quality-label" className="w-32">
                  <SelectValue placeholder="Quality" />
                </SelectTrigger>
                <SelectContent>
                  {(source.qualities.length ? source.qualities : ["1080p60"]).map((q) => (
                    <SelectItem key={q} value={q}>{qualityName(q)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {source.notice && <Alert kind={source.seekable ? "info" : "error"}>{source.notice}</Alert>}
          </div>
        </section>
      )}

      {scrubber && media && (
        <VideoPicker
          key={source?.source_id}
          media={media}
          length={videoLength}
          live={!!source?.is_live}
          earliest={earliestStart}
          start={pt(activeRow.start)}
          end={pt(activeRow.end)}
          maxClip={limits?.max_clip_seconds ?? 180}
          fmt={ft}
          parse={pt}
          clips={rows.map((r, i) => ({ id: r.id, label: r.name.trim() || `Clip ${i + 1}` }))}
          activeId={activeRow.id}
          onSelectClip={setActiveId}
          onChange={({ start, end }) => update(activeRow.id, { start: ft(start), end: ft(end) })}
          onUnavailable={setEmbedError}
        />
      )}
      {embedError && source?.seekable && <Alert kind="info">{embedError}</Alert>}

      {source?.seekable && (
        <section className="space-y-3">
          <div className="flex items-end justify-between">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-zinc-400">Clips</h3>
            {limits && (
              <span className={`text-xs ${totalTooLong ? "text-red-400" : "text-zinc-500"}`}>
                Total {Math.round(total)} s / {limits.max_job_total_seconds} s · max {limits.max_clip_seconds} s per clip
              </span>
            )}
          </div>
          {rows.map((row, i) => (
            <div key={row.id} onFocusCapture={() => setActiveId(row.id)} onPointerDownCapture={() => setActiveId(row.id)}
              className={`card cc-rise space-y-3 transition-[border-color,box-shadow] ${scrubber && row.id === activeRow.id && rows.length > 1
                ? "border-brand/40 shadow-[0_0_0_1px_rgba(31,230,90,0.25)]" : ""}`}>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_9rem_9rem_auto]">
                <input className="input col-span-2 sm:col-span-1" value={row.name} maxLength={60}
                  onChange={(e) => update(row.id, { name: e.target.value })} aria-label="Clip name" placeholder="Name" />
                <input className={`input font-mono max-[359px]:placeholder:text-xs ${rowIssues[i]?.field === "start" ? "border-red-500/60" : ""}`}
                  value={row.start} placeholder="Start 1:02:03"
                  onChange={(e) => update(row.id, { start: cleanTimeInput(e.target.value) })}
                  onBlur={(e) => commitTime(row.id, "start", e.currentTarget.value)}
                  aria-invalid={rowIssues[i]?.field === "start"}
                  inputMode="decimal" autoComplete="off" spellCheck={false} aria-label="Start" />
                <input className={`input font-mono max-[359px]:placeholder:text-xs ${rowIssues[i]?.field === "end" ? "border-red-500/60" : ""}`}
                  value={row.end} placeholder="End 1:02:33"
                  onChange={(e) => update(row.id, { end: cleanTimeInput(e.target.value) })}
                  onBlur={(e) => commitTime(row.id, "end", e.currentTarget.value)}
                  aria-invalid={rowIssues[i]?.field === "end"}
                  inputMode="decimal" autoComplete="off" spellCheck={false} aria-label="End" />
                <button type="button" className="btn-ghost col-span-2 sm:col-span-1" disabled={rows.length === 1}
                  onClick={() => setRows((rs) => rs.filter((r) => r.id !== row.id))}>Remove</button>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <button type="button" className="btn-chip" onClick={() => requestPreview(row)}
                  title="Watch the whole clip (plus 8 s around it) and set the exact start and end">
                  Preview clip
                </button>
                {source.is_live && (
                  <QuickClipMenu onPick={onQuickCut} disabled={!quickOk} maxSeconds={liveWindow} />
                )}
                {rowDone.has(row.id) && !row.flash && (
                  <span className="rounded-full bg-brand/10 px-2 py-0.5 text-xs text-brand-light"
                    title="This clip is already cut: see Your clips below. Change it to cut it again.">Already cut</span>
                )}
                {row.flash && <span className="text-xs text-brand-light">{row.flash}</span>}
                {i < rows.length - 1 && (
                  <label className="-my-2 ml-auto flex items-center gap-2 py-2 text-zinc-300">
                    <input type="checkbox" checked={row.combine} className="accent-brand"
                      onChange={(e) => update(row.id, { combine: e.target.checked })} />
                    Combine with next
                  </label>
                )}
              </div>
              {i === 0 && !row.preview && scrubber && (
                <p className="text-xs text-zinc-500">
                  Set the start and end under the video: type them or drag the two dots. <em>Preview</em> plays just
                  that part.
                </p>
              )}
              {i === 0 && !row.preview && !scrubber && (
                <p className="text-xs text-zinc-500">
                  Type rough times (h:mm:ss), then press <em>Preview clip</em> to watch it with 8 s extra on each
                  side. Play or drag to the exact moment and press <em>Set start here</em> or <em>Set end here</em>.
                  {source.is_live ? " Live replays often run ~7 s behind the live player, so checking helps." : ""}
                </p>
              )}
              {rowIssues[i] && <p className="text-sm text-red-400" role="alert">{rowIssues[i]!.msg}</p>}
              {row.preview && (
                <PreviewPanel p={row.preview} quality={quality} fmt={ft}
                  onSet={(kind, t) => setHere(row, kind, t)}
                  onClose={() => update(row.id, { preview: undefined })} />
              )}
            </div>
          ))}
          <button type="button" className="btn-ghost w-full"
            disabled={!!limits && rows.length >= limits.max_clips_per_job}
            onClick={() => setRows((rs) => {
              const last = rs[rs.length - 1];
              const lastEnd = pt(last?.end ?? "");
              return [...rs, newRow(rs.length + 1, lastEnd !== null ? ft(lastEnd) : "")];
            })}>
            + Add clip
          </button>

          {needsCaptcha && config?.turnstile_site_key && (
            <Turnstile key={turnstileKey} siteKey={config.turnstile_site_key} onToken={setToken} />
          )}

          <CutButton disabled={!canCut} busy={submitting || !!busyJob} onClick={onCut}
            label={submitting ? "Submitting…" : busyJob ? "Working…" : cutLabel}
            hoverLabel={pendingGroups.length > 1 ? `Snip all ${pendingGroups.length}` : "Snip it"} />
          {jobError && <Alert kind="error">{jobError}</Alert>}
        </section>
      )}

      {job && <JobView job={job} />}

      {results.length > 0 && (
        <section ref={yourClips} className="scroll-mt-6 space-y-3" aria-label="Your clips">
          <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-1">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-zinc-400">Your clips</h3>
            <span className="text-xs text-zinc-500">Kept until the links expire (about 1 hour)</span>
          </div>
          {results.map((r) => (
            <ResultCard key={r.jobId} result={r}
              onDismiss={() => changeResults((rs) => rs.filter((x) => x.jobId !== r.jobId))} />
          ))}
        </section>
      )}

      {doneToast !== null && (
        <DoneToast count={doneToast} onClose={closeToast} onView={() => {
          yourClips.current?.scrollIntoView({ behavior: "smooth", block: "start" });
          closeToast();
        }} />
      )}
    </div>
  );
}

/** The card's picture: the site's 720p thumbnail, or the placeholder when there is none or it won't load
 *  (a live channel's preview can vanish when the stream ends). Keyed by URL so a new source retries. */
function Thumbnail({ src }: { src: string | null }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return (
      <div className="flex aspect-video w-full items-center justify-center rounded-lg bg-white/5 text-sm text-zinc-500 sm:w-64">
        No thumbnail
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" decoding="async" onError={() => setFailed(true)} referrerPolicy="no-referrer"
      className="aspect-video w-full rounded-lg bg-white/5 object-cover sm:w-64" />
  );
}

function PreviewPanel({ p, quality, fmt, onSet, onClose }: {
  p: Preview;
  quality: string;
  fmt: (sec: number) => string;
  onSet: (kind: Mark, t: number) => void;
  onClose: () => void;
}) {
  const [playhead, setPlayhead] = useState<number | null>(null);
  const abs = p.base !== undefined && playhead !== null ? p.base + playhead : p.at;
  const last = p.until ?? p.at;
  const span = last - p.at + 16;
  // Highlight the button for the end of the clip the playhead is nearer to.
  const nearer: Mark = p.until !== undefined && Math.abs(abs - p.until) < Math.abs(abs - p.at) ? "end" : "start";
  const etaSeconds = Math.round(15 + span * 0.35);
  return (
    <div className="cc-rise space-y-2">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="text-zinc-400">
          {p.kind === "clip" ? (
            <>Clip preview <span className="text-zinc-500">(+8 s each side)</span></>
          ) : (
            <>Around the <span className="font-medium text-zinc-200">start</span></>
          )}
          <span className="ml-2 font-mono text-zinc-500">
            {fmt(Math.max(0, p.at - 8))} → {fmt(last + 8)}
          </span>
        </span>
        <button type="button" onClick={onClose} aria-label="Close preview" title="Close"
          className="relative grid size-7 place-items-center rounded-full text-zinc-500 transition after:absolute after:-inset-1.5
            after:content-[''] hover:bg-white/10 hover:text-white">
          <CloseIcon className="size-4" />
        </button>
      </div>
      {p.status === "loading" && (
        <div className="flex aspect-video flex-col items-center justify-center gap-3 rounded-xl bg-white/[0.03] px-6 text-center text-sm text-zinc-400">
          <span className="size-5 animate-spin rounded-full border-2 border-white/15 border-t-brand" aria-hidden />
          <span>Preparing {Math.round(span)} s of video at {qualityName(quality)}</span>
          <span className="text-xs text-zinc-500">About {etaSeconds < 60 ? `${etaSeconds} seconds` : `${Math.round(etaSeconds / 60)} min`}</span>
        </div>
      )}
      {p.status === "error" && (
        <p className="rounded-xl bg-red-500/10 px-3 py-2.5 text-sm text-red-300">{p.error}</p>
      )}
      {p.status === "done" && p.url && (
        <>
          <ClipPlayer src={p.url} poster={p.poster} initialTime={p.at - (p.base ?? 0)} onTime={setPlayhead} />
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pt-1">
            <div className="leading-tight">
              <div className="font-mono text-lg font-semibold text-white">{fmt(abs)}</div>
              <div className="text-[11px] text-zinc-500">Play or drag to the exact moment · 720p preview, your clip is {qualityName(quality)}</div>
            </div>
            <div className="ml-auto flex gap-2">
              <button type="button" onClick={() => onSet("start", abs)}
                className={nearer === "start" ? "btn-primary sm:py-2" : "btn-ghost"}>
                Set start here
              </button>
              <button type="button" onClick={() => onSet("end", abs)}
                className={nearer === "end" ? "btn-primary sm:py-2" : "btn-ghost"}>
                Set end here
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/** jobId: given once the job is done, adds a Share button (the clip's page is /c/<job>/<n>). */
function OutputList({ outputs, jobId }: { outputs: Output[]; jobId?: string }) {
  return (
    <ul className="space-y-4">
      {outputs.map((o, i) => (
        <li key={o.file} className="cc-pop space-y-2">
          <ClipPlayer src={o.url} title={o.name} poster={o.poster} downloadHref={`${o.url}&dl=1`} />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm">
              <div className="font-medium">{o.name}</div>
              <div className="text-xs text-zinc-400">
                {o.height}p{Math.round(o.fps)} · {o.duration.toFixed(1)} s · {formatBytes(o.size)} · {o.has_audio ? "AAC audio" : "no audio"}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {jobId && <ClipShareButton path={`/c/${jobId}/${i + 1}`} name={o.name} />}
              <SaveAsButton url={o.url} file={o.file} />
              <StoryButton href={`${o.url}&dl=1`} download={o.file.replace(/^\d+_/, "")} label="Download MP4"
                hoverLabel="Save it" icon={<DownloadIcon />} />
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

function ResultCard({ result, onDismiss }: { result: Result; onDismiss: () => void }) {
  const minsLeft = Math.max(1, Math.round((result.expiresAt - Date.now() / 1000) / 60));
  return (
    <section className="card cc-rise space-y-3">
      <div className="flex items-center justify-between gap-2 text-xs text-zinc-500">
        <span className="truncate">{result.title}</span>
        <span className="flex shrink-0 items-center gap-2">
          Expires in {minsLeft} min
          <button type="button" onClick={onDismiss} aria-label="Remove from the list" title="Remove from the list"
            className="relative grid size-7 place-items-center rounded-full transition after:absolute after:-inset-1.5 after:content-['']
              hover:bg-white/10 hover:text-white">
            <CloseIcon className="size-4" />
          </button>
        </span>
      </div>
      <OutputList outputs={result.outputs} jobId={result.jobId} />
    </section>
  );
}

function JobView({ job }: { job: JobState }) {
  const pct = Math.round((job.progress || 0) * 100);
  return (
    <section className="card cc-rise space-y-4" aria-live="polite">
      {job.status !== "done" && (<>
      <div className="flex items-center justify-between text-sm">
        <span className="font-medium">
          {job.status === "queued" && (job.queue_position ? `In queue, position ${job.queue_position}` : "In queue…")}
          {job.status === "running" && (job.stage || "Working…")}
          {job.status === "error" && "Failed"}
        </span>
        <span className="font-mono text-zinc-400">{pct}%</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-white/10">
        <div className={`h-full transition-all duration-500 ${job.status === "error" ? "bg-red-500" : "bg-brand"} ${job.status === "running" || job.status === "queued" ? "cc-shimmer" : ""}`}
          style={{ width: `${job.status === "error" ? 100 : pct}%` }} />
      </div>
      </>)}
      {job.outputs?.length > 0 && <OutputList outputs={job.outputs} />}
      {job.status === "done" && (
        <p className="text-xs text-zinc-500">Files are deleted automatically about one hour after they are made.</p>
      )}
    </section>
  );
}

type SavePicker = (opts: {
  suggestedName?: string;
  types?: { description: string; accept: Record<string, string[]> }[];
}) => Promise<{ createWritable: () => Promise<WritableStream> }>;

/** "Save as…": lets the user pick any folder and file name (File System Access API, Chromium browsers). */
function SaveAsButton({ url, file }: { url: string; file: string }) {
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [supported, setSupported] = useState(false);
  useEffect(() => setSupported(typeof window !== "undefined" && "showSaveFilePicker" in window), []);
  if (!supported) return null;

  async function save() {
    const picker = (window as unknown as { showSaveFilePicker: SavePicker }).showSaveFilePicker;
    let handle;
    try {
      handle = await picker({
        suggestedName: file.replace(/^\d+_/, ""),
        types: [{ description: "MP4 video", accept: { "video/mp4": [".mp4"] } }],
      });
    } catch {
      return; // user cancelled the dialog
    }
    setState("saving");
    try {
      const res = await fetch(`${url}&dl=1`);
      if (!res.ok || !res.body) throw new Error(String(res.status));
      await res.body.pipeTo(await handle.createWritable());
      setState("saved");
    } catch {
      setState("error");
    }
  }

  return (
    <button type="button" className="btn-ghost" onClick={save} disabled={state === "saving"}>
      {state === "saving" ? "Saving…" : state === "saved" ? "Saved" : state === "error" ? "Save failed, retry" : "Save as…"}
    </button>
  );
}

function Alert({ kind, children }: { kind: "error" | "info"; children: React.ReactNode }) {
  return (
    <div role={kind === "error" ? "alert" : "status"}
      className={`rounded-lg border px-4 py-3 text-sm ${kind === "error"
        ? "border-red-500/40 bg-red-500/10 text-red-200" : "border-sky-500/40 bg-sky-500/10 text-sky-100"}`}>
      {children}
    </div>
  );
}
