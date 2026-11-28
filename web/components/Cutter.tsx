"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, poll, type JobState, type SiteConfig, type Source } from "@/lib/api";
import { cleanTimeInput, formatBytes, formatTime, parseTime } from "@/lib/time";
import { ClipPlayer } from "./ClipPlayer";
import Turnstile from "./Turnstile";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";

type Mark = "start" | "end";
type Preview = {
  kind: Mark;
  status: "loading" | "done" | "error";
  at: number;
  url?: string;
  poster?: string;
  /** Absolute time (in the cut's clock) of the preview video's 0 s. */
  base?: number;
  error?: string;
};
type ClipRow = {
  id: number; name: string; start: string; end: string; combine: boolean; preview?: Preview; flash?: string;
};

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
  const [jobError, setJobError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [turnstileKey, setTurnstileKey] = useState(0);
  const flashTimers = useRef<Record<number, ReturnType<typeof setTimeout>>>({});

  useEffect(() => {
    api<SiteConfig>("/config").then(setConfig).catch(() => setConfig(null));
  }, []);

  const limits = config?.limits;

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

  const requestPreview = useCallback(async (row: ClipRow, kind: Mark) => {
    if (!source) return;
    const at = parseTime(kind === "start" ? row.start : row.end);
    if (at === null) {
      update(row.id, { preview: { kind, status: "error", at: 0, error: `Type a ${kind} time first (e.g. 1:02:03).` } });
      return;
    }
    update(row.id, { preview: { kind, status: "loading", at } });
    try {
      const { preview_id } = await api<{ preview_id: string }>("/preview", { source_id: source.source_id, at, quality });
      const res = await poll<{ status: string; url?: string; poster?: string; base?: number; error?: string }>(
        `/preview/${preview_id}`, undefined, 800, 4 * 60_000);
      setRows((rs) => rs.map((r) => {
        if (r.id !== row.id || r.preview?.at !== at || r.preview?.kind !== kind) return r; // replaced meanwhile
        return { ...r, preview: res.status === "done"
          ? { kind, status: "done", at, url: res.url, poster: res.poster, base: res.base }
          : { kind, status: "error", at, error: res.error || "Preview failed." } };
      }));
    } catch (err) {
      update(row.id, { preview: { kind, status: "error", at, error: err instanceof Error ? err.message : "Preview failed." } });
    }
  }, [source, quality]);

  /** "Set start/end here" from the preview player: keeps the other end sensible. */
  function setHere(row: ClipRow, kind: Mark, t: number) {
    const s = parseTime(row.start);
    const e = parseTime(row.end);
    const patch: Partial<ClipRow> = {};
    if (kind === "start") {
      patch.start = formatTime(t);
      if (e === null || e <= t) patch.end = formatTime(t + 30);
    } else {
      patch.end = formatTime(t);
      if (s === null || s >= t) patch.start = formatTime(Math.max(0, t - 30));
    }
    patch.flash = `${kind === "start" ? "Start" : "End"} set to ${formatTime(t)}`;
    update(row.id, patch);
    clearTimeout(flashTimers.current[row.id]);
    flashTimers.current[row.id] = setTimeout(() => update(row.id, { flash: undefined }), 4000);
  }

  function lastSeconds(row: ClipRow, secs: number) {
    if (!source?.duration) return;
    const end = Math.max(0, source.duration - 2);
    update(row.id, { start: formatTime(Math.max(0, end - secs)), end: formatTime(end) });
  }

  // Client-side validation mirrors the server's, so limits show up before submitting.
  const rowIssues = rows.map((r) => {
    const s = parseTime(r.start);
    const e = parseTime(r.end);
    if (!r.start && !r.end) return "Enter start and end.";
    if (s === null) return "Invalid start time. Use h:mm:ss, e.g. 1:02:03.";
    if (e === null) return "Invalid end time. Use h:mm:ss, e.g. 1:02:33.";
    if (e <= s) return "End must be after start.";
    if (limits && e - s > limits.max_clip_seconds)
      return `Too long: ${Math.round(e - s)} s (max ${limits.max_clip_seconds} s per clip).`;
    if (source?.duration && s >= source.duration) return "Start is past the end of the video.";
    return null;
  });
  const total = rows.reduce((acc, r) => {
    const s = parseTime(r.start), e = parseTime(r.end);
    return s !== null && e !== null && e > s ? acc + (e - s) : acc;
  }, 0);
  const totalTooLong = !!limits && total > limits.max_job_total_seconds;
  const needsCaptcha = !!config?.turnstile_site_key;
  const busyJob = job && (job.status === "queued" || job.status === "running");
  const canCut = !!source && source.seekable && rowIssues.every((x) => x === null) && !totalTooLong
    && !submitting && !busyJob && (!needsCaptcha || !!token);

  async function onCut() {
    if (!source) return;
    setJobError(null);
    setSubmitting(true);
    setJob(null);
    try {
      const { job_id } = await api<{ job_id: string }>("/jobs", {
        source_id: source.source_id,
        quality,
        turnstile_token: token,
        clips: rows.map((r, i) => ({ name: r.name, start: r.start, end: r.end,
          combine_with_next: r.combine && i < rows.length - 1 })),
      });
      setSubmitting(false);
      const final = await poll<JobState>(`/jobs/${job_id}`, setJob, 1000, 20 * 60_000);
      if (final.status === "error") setJobError(final.error || "Processing failed.");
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
        <button className="btn-primary py-3.5 text-base sm:w-36 sm:py-2.5 sm:text-sm" disabled={probing || !url.trim()}>
          {probing ? (
            <span className="flex items-center gap-2">
              <span className="size-3.5 animate-spin rounded-full border-2 border-black/25 border-t-black" aria-hidden />
              Checking…
            </span>
          ) : "Load"}
        </button>
      </form>
      {probeError && <Alert kind="error">{probeError}</Alert>}

      {source && (
        <section className="card cc-rise flex flex-col gap-4 sm:flex-row">
          {source.thumbnail ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={source.thumbnail} alt="" className="aspect-video w-full rounded-lg object-cover sm:w-64" referrerPolicy="no-referrer" />
          ) : (
            <div className="flex aspect-video w-full items-center justify-center rounded-lg bg-white/5 text-sm text-zinc-500 sm:w-64">
              No thumbnail
            </div>
          )}
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="pill">{SITE_LABEL[source.site]}</span>
              {source.is_live ? <span className="pill bg-red-600/90 text-white">● LIVE</span>
                : <span className="pill">Not live</span>}
              {source.duration ? <span className="pill">Length {formatTime(source.duration)}</span> : null}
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
                    <SelectItem key={q} value={q}>{q}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {source.notice && <Alert kind={source.seekable ? "info" : "error"}>{source.notice}</Alert>}
          </div>
        </section>
      )}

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
            <div key={row.id} className="card cc-rise space-y-3">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_8rem_8rem_auto]">
                <input className="input col-span-2 sm:col-span-1" value={row.name} maxLength={60}
                  onChange={(e) => update(row.id, { name: e.target.value })} aria-label="Clip name" placeholder="Name" />
                <input className="input font-mono" value={row.start} placeholder="Start 1:02:03"
                  onChange={(e) => update(row.id, { start: cleanTimeInput(e.target.value) })}
                  inputMode="decimal" autoComplete="off" spellCheck={false} aria-label="Start" />
                <input className="input font-mono" value={row.end} placeholder="End 1:02:33"
                  onChange={(e) => update(row.id, { end: cleanTimeInput(e.target.value) })}
                  inputMode="decimal" autoComplete="off" spellCheck={false} aria-label="End" />
                <button type="button" className="btn-ghost col-span-2 sm:col-span-1" disabled={rows.length === 1}
                  onClick={() => setRows((rs) => rs.filter((r) => r.id !== row.id))}>Remove</button>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <button type="button" className="btn-chip" onClick={() => requestPreview(row, "start")}
                  title="Play the seconds around the start and pick the exact moment">
                  ▶ Check start
                </button>
                <button type="button" className="btn-chip" onClick={() => requestPreview(row, "end")}
                  title="Play the seconds around the end and pick the exact moment">
                  ▶ Check end
                </button>
                {source.is_live && source.duration && (
                  <button type="button" className="btn-chip" onClick={() => lastSeconds(row, 30)}>Last 30 s</button>
                )}
                {row.flash && <span className="text-xs text-brand-light">✓ {row.flash}</span>}
                {i < rows.length - 1 && (
                  <label className="ml-auto flex items-center gap-2 text-zinc-300">
                    <input type="checkbox" checked={row.combine} className="accent-brand"
                      onChange={(e) => update(row.id, { combine: e.target.checked })} />
                    Combine with next
                  </label>
                )}
              </div>
              {i === 0 && !row.preview && (
                <p className="text-xs text-zinc-500">
                  Type rough times (h:mm:ss), then press <em>Check start</em>: you get the 16 seconds around it.
                  Play or drag to the exact moment and press <em>Set start here</em>. Same for the end.
                  {source.is_live ? " Live replays often run ~7 s behind the live player, so checking helps." : ""}
                </p>
              )}
              {rowIssues[i] && (row.start || row.end) && <p className="text-sm text-red-400">{rowIssues[i]}</p>}
              {row.preview && (
                <PreviewPanel p={row.preview} quality={quality}
                  onSet={(kind, t) => setHere(row, kind, t)}
                  onClose={() => update(row.id, { preview: undefined })} />
              )}
            </div>
          ))}
          <button type="button" className="btn-ghost w-full"
            disabled={!!limits && rows.length >= limits.max_clips_per_job}
            onClick={() => setRows((rs) => {
              const last = rs[rs.length - 1];
              const lastEnd = parseTime(last?.end ?? "");
              return [...rs, newRow(rs.length + 1, lastEnd !== null ? formatTime(lastEnd) : "")];
            })}>
            + Add clip
          </button>

          {needsCaptcha && config?.turnstile_site_key && (
            <Turnstile key={turnstileKey} siteKey={config.turnstile_site_key} onToken={setToken} />
          )}

          <button type="button" className="btn-primary w-full py-3 text-lg" disabled={!canCut} onClick={onCut}>
            {submitting ? "Submitting…" : busyJob ? "Working…" : "Cut"}
          </button>
          {jobError && <Alert kind="error">{jobError}</Alert>}
        </section>
      )}

      {job && <JobView job={job} />}
    </div>
  );
}

function PreviewPanel({ p, quality, onSet, onClose }: {
  p: Preview;
  quality: string;
  onSet: (kind: Mark, t: number) => void;
  onClose: () => void;
}) {
  const [playhead, setPlayhead] = useState<number | null>(null);
  const abs = p.base !== undefined && playhead !== null ? p.base + playhead : p.at;
  return (
    <div className="cc-rise overflow-hidden rounded-lg border border-white/10 bg-black/40">
      <div className="flex items-center justify-between gap-2 border-b border-white/5 px-3 py-2 text-xs text-zinc-400">
        <span>Around the {p.kind} · {formatTime(Math.max(0, p.at - 8))} → {formatTime(p.at + 8)}</span>
        <button type="button" onClick={onClose} className="rounded px-2 py-0.5 hover:bg-white/10 hover:text-white">
          Close
        </button>
      </div>
      {p.status === "loading" && (
        <div className="flex aspect-video items-center justify-center gap-3 text-sm text-zinc-400">
          <span className="size-4 animate-spin rounded-full border-2 border-white/20 border-t-brand" aria-hidden />
          Loading the 16 s around {formatTime(p.at)} at {quality}… (about 15–20 s)
        </div>
      )}
      {p.status === "error" && <p className="p-3 text-sm text-red-400">{p.error}</p>}
      {p.status === "done" && p.url && (
        <>
          <ClipPlayer src={p.url} poster={p.poster} initialTime={p.at - (p.base ?? 0)}
            onTime={setPlayhead} className="rounded-none" />
          <div className="flex flex-wrap items-center gap-2 p-3">
            <span className="font-mono text-sm text-white">{formatTime(abs)}</span>
            <span className="text-xs text-zinc-500">Play or drag to the exact moment, then:</span>
            <div className="ml-auto flex gap-2">
              <button type="button" onClick={() => onSet("start", abs)}
                className={p.kind === "start" ? "btn-primary py-1.5" : "btn-ghost py-1.5"}>
                Set start here
              </button>
              <button type="button" onClick={() => onSet("end", abs)}
                className={p.kind === "end" ? "btn-primary py-1.5" : "btn-ghost py-1.5"}>
                Set end here
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function JobView({ job }: { job: JobState }) {
  const pct = Math.round((job.progress || 0) * 100);
  return (
    <section className="card cc-rise space-y-4" aria-live="polite">
      <div className="flex items-center justify-between text-sm">
        <span className="font-medium">
          {job.status === "queued" && (job.queue_position ? `In queue, position ${job.queue_position}` : "In queue…")}
          {job.status === "running" && (job.stage || "Working…")}
          {job.status === "done" && "Done"}
          {job.status === "error" && "Failed"}
        </span>
        <span className="font-mono text-zinc-400">{pct}%</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-white/10">
        <div className={`h-full transition-all duration-500 ${job.status === "error" ? "bg-red-500" : "bg-brand"} ${job.status === "running" || job.status === "queued" ? "cc-shimmer" : ""}`}
          style={{ width: `${job.status === "error" ? 100 : pct}%` }} />
      </div>
      {job.outputs?.length > 0 && (
        <ul className="space-y-4">
          {job.outputs.map((o) => (
            <li key={o.file} className="cc-pop space-y-2">
              <ClipPlayer src={o.url} title={o.name} downloadHref={`${o.url}&dl=1`} />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm">
                  <div className="font-medium">{o.name}</div>
                  <div className="text-xs text-zinc-400">
                    {o.height}p{Math.round(o.fps)} · {o.duration.toFixed(1)} s · {formatBytes(o.size)} · {o.has_audio ? "AAC audio" : "no audio"}
                  </div>
                </div>
                <div className="flex gap-2">
                  <SaveAsButton url={o.url} file={o.file} />
                  <a className="btn-primary" href={`${o.url}&dl=1`} download={o.file}>Download MP4</a>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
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
      {state === "saving" ? "Saving…" : state === "saved" ? "Saved ✓" : state === "error" ? "Save failed, retry" : "Save as…"}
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
