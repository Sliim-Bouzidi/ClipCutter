import type { Source } from "./api";

/**
 * YouTube, still live: the oldest moment that can still be clipped (stream clock, seconds), or null.
 *
 * YouTube keeps `live_window_keep` seconds behind the live edge, never less than what it held at lookup
 * (`live_window_start`). Once the edge is further past that than it keeps, the oldest moment moves forward with
 * the edge (+10 s margin). A stream younger than 12 h is kept from its start, so its 0:00 stays reachable. The
 * server applies the same rule (backend/clipper/store.py, earliest_start) and refuses what this would refuse.
 *
 * `videoLength`: where the live edge is now (stream clock). `nowSec`: the time now (epoch seconds).
 */
export function earliestStart(source: Source | null | undefined, videoLength: number | null, nowSec: number): number | null {
  if (!source?.youtube_live || source.live_window_start == null || !source.probed_at || !nowSec) return null;
  if (source.live_window_keep != null && videoLength)
    return Math.max(source.live_window_start, videoLength - source.live_window_keep + 10);
  // Looked up before the server said how much it keeps: what was kept then, sliding.
  return source.live_window_start + Math.max(0, nowSec - source.probed_at) + 10;
}

/** How long a live stream has been running: "4 min", "1 h 43 min", "72 days". */
export function runningFor(seconds: number): string {
  const min = Math.max(0, Math.floor(seconds / 60));
  if (min < 60) return `${min} min`;
  if (min < 48 * 60) return min % 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min / 60} h`;
  return `${Math.floor(min / 1440)} days`;
}
