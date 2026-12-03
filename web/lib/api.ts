export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function detailText(detail: unknown): string {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail) && detail.length) {
    const d = detail[0] as { msg?: string; loc?: unknown[] };
    return d.msg ? `Invalid input: ${d.msg}` : "Invalid input.";
  }
  return "Something went wrong.";
}

export async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  let data: Record<string, unknown> = {};
  try {
    data = await res.json();
  } catch {
    /* non-JSON */
  }
  if (!res.ok) throw new ApiError(detailText(data.detail), res.status, data.code as string | undefined);
  return data as T;
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function poll<T extends { status: string }>(path: string, onUpdate?: (v: T) => void,
  intervalMs = 1000, maxMs = 20 * 60_000): Promise<T> {
  const until = Date.now() + maxMs;
  let failures = 0;
  while (Date.now() < until) {
    let v: T;
    try {
      v = await api<T>(path);
      failures = 0;
    } catch (err) {
      // Ride out restarts/deploys and flaky connections; give up on real errors (e.g. 404 expired).
      const transient = !(err instanceof ApiError) || err.status >= 500 || err.status === 429;
      if (!transient || ++failures > 30) throw err;
      await sleep(Math.min(5000, intervalMs * failures));
      continue;
    }
    onUpdate?.(v);
    if (v.status === "done" || v.status === "error") return v;
    await sleep(intervalMs);
  }
  throw new ApiError("Timed out waiting for the server.", 504);
}

export type Limits = {
  max_clip_seconds: number;
  max_job_total_seconds: number;
  max_clips_per_job: number;
  jobs_per_hour: number;
  max_active_jobs: number;
  file_ttl_seconds: number;
  max_height: number;
  max_fps: number;
};

export type SiteConfig = {
  site_name: string;
  contact_email: string;
  turnstile_site_key: string | null;
  limits: Limits;
};

export type Source = {
  source_id: string;
  /** Stable per video link (source_id changes with every lookup). */
  source_key?: string;
  site: "kick" | "twitch" | "youtube";
  title: string;
  duration: number | null;
  is_live: boolean;
  seekable: boolean;
  thumbnail: string | null;
  uploader: string | null;
  qualities: string[];
  /** Epoch seconds when the length was measured (a live replay keeps growing after it). */
  probed_at?: number;
  /** YouTube, still live: clipped from its rolling ~1-hour window. */
  youtube_live?: boolean;
  /** Earliest clip-able time at lookup, in the stream's clock. */
  live_window_start?: number | null;
  /** How far behind the live edge YouTube keeps (seconds): the earliest time moves forward only once the live
   *  edge is more than this past live_window_start (a stream younger than 12 h keeps its start). */
  live_window_keep?: number | null;
  /** YouTube, still live: when the stream started (epoch seconds), the origin of its clip clock. */
  stream_start?: number | null;
  /** Still live, replay length unknown (Kick): when the stream went live, epoch seconds (display only). */
  live_since?: number | null;
  /** "Pick on video": which player can show this source (youtube/twitch: their own embed; hls/file: the
   *  page's own player on stream_url). */
  player?: "youtube" | "twitch" | "hls" | "file" | null;
  /** YouTube video id, or Twitch VOD id. */
  video_id?: string | null;
  /** hls/file: a light rendition, played straight from the site's CDN. */
  stream_url?: string | null;
  notice: string | null;
};

export type Output = {
  name: string;
  file: string;
  url: string;
  size: number;
  width: number;
  height: number;
  fps: number;
  duration: number;
  has_audio: boolean;
  /** A still from the clip (older jobs may not have one). */
  poster?: string;
};

export type JobState = {
  status: "queued" | "running" | "done" | "error";
  progress: number;
  stage?: string;
  error?: string;
  outputs: Output[];
  queue_position?: number | null;
  expires_at?: number;
  title?: string | null;
};
