// A short two-note "ding" when clips are ready, made with the Web Audio API (no sound file to load).
// Browsers only let a page make sound after the user did something on it, so primeChime() is called from the
// Cut click; playChime() then works when the cut finishes, even minutes later.

let ctx: AudioContext | null = null;

export function primeChime() {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === "suspended") void ctx.resume();
  } catch {
    ctx = null; // No Web Audio: the toast alone.
  }
}

export function playChime() {
  if (!ctx) return;
  const now = ctx.currentTime;
  // Two soft bell-like notes, a fifth apart (E6, B6), each fading out quickly.
  [
    [1318.5, 0],
    [1975.5, 0.12],
  ].forEach(([freq, delay]) => {
    const osc = ctx!.createOscillator();
    const gain = ctx!.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    const t = now + delay;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(0.18, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
    osc.connect(gain).connect(ctx!.destination);
    osc.start(t);
    osc.stop(t + 0.65);
  });
}
