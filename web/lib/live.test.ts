import { describe, expect, it } from "vitest";

import type { Source } from "./api";
import { earliestStart, runningFor } from "./live";

const NOW = 1_800_000_000;
const KEEP = 42_900; // ~12 h, what the server reports for a stream it keeps from its start

function live(extra: Partial<Source>): Source {
  return { youtube_live: true, is_live: true, probed_at: NOW - 600, ...extra } as Source;
}

// The same cases as the server's (backend/tests/test_api.py): the page must not accept what the server refuses,
// nor refuse what it accepts.
describe("earliestStart", () => {
  it("keeps 0:00 for a stream younger than 12 h, minutes after the lookup", () => {
    // Live 1 h 40 min, looked up 10 min ago: it used to say "start at 10:10 or later".
    const src = live({ duration: 6000, live_window_start: 0, live_window_keep: KEEP });
    expect(earliestStart(src, 6600, NOW)).toBe(0);
  });

  it("starts sliding once the stream outgrows what YouTube keeps", () => {
    const src = live({ duration: KEEP, live_window_start: 0, live_window_keep: KEEP });
    expect(earliestStart(src, KEEP + 600, NOW)).toBe(610); // 10 min past 12 h, +10 s margin
  });

  it("slides with the live edge for a 24/7 stream", () => {
    const zero = 360_000 - KEEP;
    const src = live({ duration: 360_000, live_window_start: zero, live_window_keep: KEEP });
    expect(earliestStart(src, 360_600, NOW)).toBe(zero + 610);
  });

  it("slides from the lookup when the server didn't say how much it keeps", () => {
    const src = live({ duration: 14_400, live_window_start: 10_800 });
    expect(earliestStart(src, 15_000, NOW)).toBe(10_800 + 600 + 10);
  });

  it("is null for anything but a live YouTube stream", () => {
    expect(earliestStart(null, null, NOW)).toBeNull();
    expect(earliestStart({ ...live({ live_window_start: 0 }), youtube_live: false }, 100, NOW)).toBeNull();
    expect(earliestStart(live({ live_window_start: null }), 100, NOW)).toBeNull();
  });
});

describe("runningFor", () => {
  it("reads like a person would say it", () => {
    expect(runningFor(4 * 60 + 30)).toBe("4 min");
    expect(runningFor(103 * 60)).toBe("1 h 43 min");
    expect(runningFor(2 * 3600)).toBe("2 h");
    expect(runningFor(72 * 86_400 + 5000)).toBe("72 days");
    expect(runningFor(-5)).toBe("0 min");
  });
});
