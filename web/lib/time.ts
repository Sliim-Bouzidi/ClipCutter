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
