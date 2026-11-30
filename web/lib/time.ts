// Mirrors backend/clipper/timeparse.py so the UI can validate before submitting.

/** Strip invisible chars (LRM/RLM, zero-width, spaces) and map lookalike colons and Arabic/Persian digits. */
export function normalizeTime(input: string): string {
  return input
    .replace(/[\p{Cf}\p{Zs}\p{Cc}]/gu, "")
    .replace(/[;：∶ː꞉׃︓﹕]/g, ":")
    .replace(/[,٫،]/g, ".")
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[０-９]/g, (d) => String(d.charCodeAt(0) - 0xff10))
    .trim()
    .toLowerCase();
}
/** What a time field keeps as you type: normalized, then only digits, ":", "." and h/m/s. */
export function cleanTimeInput(input: string): string {
  return normalizeTime(input).replace(/[^0-9:.hms]/g, "").slice(0, 16);
}

export function parseTime(input: string | number): number | null {
  if (typeof input === "number") return Number.isFinite(input) && input >= 0 ? input : null;
  const t = normalizeTime(input);
  if (!t) return null;
  if (t.includes(":")) {
    const parts = t.split(":");
    if (parts.length > 3 || parts.some((p) => !/^\d+(\.\d+)?$/.test(p))) return null;
    if (parts.slice(0, -1).some((p) => p.includes("."))) return null;
    const nums = parts.map(Number);
    if (nums.slice(1).some((n) => n >= 60)) return null;
    return nums.reduce((acc, n) => acc * 60 + n, 0);
  }
  if (/^\d+(\.\d+)?$/.test(t)) return Number(t);
  const m = t.match(/^(?:(\d+(?:\.\d+)?)h)?(?:(\d+(?:\.\d+)?)m)?(?:(\d+(?:\.\d+)?)s)?$/);
  if (!m || !(m[1] || m[2] || m[3])) return null;
  return Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0);
}

export function formatTime(seconds: number): string {
  const msTotal = Math.round(Math.max(0, seconds) * 1000);
  const h = Math.floor(msTotal / 3_600_000);
  const m = Math.floor((msTotal % 3_600_000) / 60_000);
  const s = Math.floor((msTotal % 60_000) / 1000);
  const ms = msTotal % 1000;
  const base = h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
  return ms ? `${base}.${String(ms).padStart(3, "0")}` : base;
}

export function formatBytes(n: number): string {
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/**
 * Forgiving parse used when a time field loses focus, so the field can be rewritten in clean h:mm:ss.
 * Understands what people actually type: "2:00:31", "02:00:31", "020031" / "2 00 31" (h mm ss),
 * "130" / "1 30" (m ss), "2.00.31", "1h2m3s", "90" (seconds) and overflow such as "1:75" (= 2:15).
 * Returns seconds, or null if it really can't be read.
 */
export function smartParseTime(raw: string): number | null {
  const c = cleanTimeInput(raw);
  if (!c) return null;
  const num = c.match(/^(\d+)(\.\d+)?$/);
  if (num) {
    const d = num[1];
    const frac = num[2] ? Number(num[2]) : 0;
    if (d.length >= 5) {
      const h = Number(d.slice(0, -4)), m = Number(d.slice(-4, -2)), s = Number(d.slice(-2));
      if (m < 60 && s < 60) return h * 3600 + m * 60 + s + frac;
    } else if (d.length >= 3) {
      const m = Number(d.slice(0, -2)), s = Number(d.slice(-2));
      if (s < 60) return m * 60 + s + frac;
    }
    return Number(d) + frac;
  }
  if (!c.includes(":") && (c.match(/\./g) || []).length >= 2) {
    const p = c.split(".");
    if (p.length === 3 || p.length === 4) {
      const [h, m, s] = p.map(Number);
      const frac = p.length === 4 ? Number(`0.${p[3]}`) : 0;
      if ([h, m, s].every((n) => Number.isFinite(n))) return h * 3600 + m * 60 + s + frac;
    }
    return null;
  }
  if (c.includes(":")) {
    const p = c.split(":").filter((x) => x !== "");
    if (p.length < 1 || p.length > 3 || !p.every((x) => /^\d+(\.\d+)?$/.test(x))) return null;
    // Positional sum, so overflow like 1:75 becomes 2:15.
    return p.map(Number).reduce((acc, n) => acc * 60 + n, 0);
  }
  return parseTime(c);
}

// Live YouTube streams: the clip clock counts seconds since the stream started, which for a 24/7 stream is
// thousands of hours ("16196:42:30"). People think in time of day instead ("14:42:30"), so the page shows
// and reads those, and converts. `origin` is the stream's start (epoch seconds).

/** Stream-clock seconds -> local time of day, "14:42:30" (or "14:42:30.5"). */
export function formatClock(seconds: number, origin: number): string {
  const d = new Date((origin + seconds) * 1000);
  const tenths = Math.round((d.getMilliseconds() / 1000) * 10) % 10;
  const hms = [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, "0")).join(":");
  return tenths ? `${hms}.${tenths}` : hms;
}

/**
 * A typed time of day -> stream-clock seconds: the latest such moment that isn't in the future (a live
 * stream can only be clipped in the past). Null if it can't be read or is before the stream started.
 */
export function parseClock(raw: string, origin: number, now = Date.now() / 1000): number | null {
  const v = smartParseTime(raw);
  if (v === null || v >= 86400) return null;
  const midnight = new Date(now * 1000);
  midnight.setHours(0, 0, 0, 0);
  let at = midnight.getTime() / 1000 + v;
  if (at > now + 120) at -= 86400;
  const t = at - origin;
  return t >= 0 ? Math.round(t * 1000) / 1000 : null;
}
