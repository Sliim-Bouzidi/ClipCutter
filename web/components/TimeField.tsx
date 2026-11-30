"use client";

import { useEffect, useRef, useState } from "react";

// A time typed in parts: [hh] : [mm] : [ss] . [d]. Each part is its own small field: type digits, it moves on
// by itself; ↑/↓ step the part; the whole time is committed when focus leaves the field.

type Parts = [string, string, string, string];

/** "1:02:03.4" / "14:01:42.2" / "5:24.6" -> ["01","02","03","4"]. */
function split(text: string): Parts {
  const [clock, frac = "0"] = text.split(".");
  const p = clock.split(":").map((x) => x.padStart(2, "0"));
  while (p.length < 3) p.unshift("00");
  return [p[0], p[1], p[2], frac[0] ?? "0"];
}

const MAX = [99, 59, 59, 9];
const WIDTH = [2, 2, 2, 1];

export default function TimeField({ label, value, invalid, onCommit }: {
  label: string;
  /** The time as the page shows it (h:mm:ss.d or time of day), or null when unset. */
  value: string | null;
  invalid?: boolean;
  /** Called with "hh:mm:ss.d" when the user is done editing; the page parses it. */
  onCommit: (text: string) => void;
}) {
  const [parts, setParts] = useState<Parts>(split(value ?? "0:00:00.0"));
  const editing = useRef(false);
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  // Follow the value from outside (the slider) unless the user is typing in it.
  useEffect(() => {
    if (!editing.current) setParts(split(value ?? "0:00:00.0"));
  }, [value]);

  const text = (p: Parts) => `${p[0]}:${p[1]}:${p[2]}.${p[3]}`;
  function set(i: number, raw: string) {
    const digits = raw.replace(/\D/g, "").slice(-WIDTH[i]);
    const next = [...parts] as Parts;
    next[i] = digits;
    setParts(next);
    // Full: go on to the next part (focus, which also selects it, see onFocus).
    if (digits.length === WIDTH[i] && i < 3) refs.current[i + 1]?.focus();
  }
  function step(i: number, delta: number) {
    const next = [...parts] as Parts;
    const n = Math.min(MAX[i], Math.max(0, (Number(next[i]) || 0) + delta));
    next[i] = String(n).padStart(WIDTH[i], "0");
    setParts(next);
    onCommit(text(next));
  }
  function done(e: React.FocusEvent) {
    // Still inside the field (moving between parts): not done yet.
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    editing.current = false;
    const clean = parts.map((x, i) => (x || "0").padStart(WIDTH[i], "0")) as Parts;
    setParts(clean);
    onCommit(text(clean));
  }

  return (
    <div className="space-y-1">
      <span className="block text-[10px] font-semibold tracking-[0.14em] text-zinc-500 uppercase">{label}</span>
      <div role="group" aria-label={label} onFocus={() => { editing.current = true; }} onBlur={done}
        onMouseDown={(e) => {
          // A tap beside the digits (the parts are small for a finger): the nearest part.
          if (e.target instanceof HTMLInputElement) return;
          e.preventDefault();
          const dist = (el: HTMLInputElement | null) => {
            const r = el!.getBoundingClientRect();
            return Math.abs(e.clientX - (r.left + r.right) / 2);
          };
          refs.current.reduce((a, b) => (dist(b) < dist(a) ? b : a))?.focus();
        }}
        // 16px on phones: iOS zooms the page when focusing a smaller input.
        className={`flex h-11 cursor-text items-center justify-center rounded-lg bg-white/[0.04] font-mono text-base text-white ring-1 transition sm:text-[15px]
          tabular-nums focus-within:ring-brand/60 ${invalid ? "ring-red-500/60" : "ring-white/10"}`}>
        {parts.map((v, i) => (
          <span key={i} className="flex items-center">
            {i > 0 && <span className="px-0.5 text-zinc-500">{i === 3 ? "." : ":"}</span>}
            <input ref={(el) => { refs.current[i] = el; }} value={v} inputMode="numeric" autoComplete="off"
              aria-label={["Hours", "Minutes", "Seconds", "Tenths"][i]}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => set(i, e.target.value)}
              onPaste={(e) => {
                // A whole time pasted ("4:00:00", "1:02:03.5") fills every part, not just this one.
                const pasted = e.clipboardData.getData("text").trim();
                if (!/^\d{1,3}(:\d{1,2}){1,2}([.,]\d+)?$/.test(pasted)) return;
                e.preventDefault();
                const next = split(pasted.replace(",", "."));
                setParts(next);
                onCommit(text(next));
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                  e.preventDefault();
                  step(i, e.key === "ArrowUp" ? 1 : -1);
                } else if (e.key === "Enter") {
                  e.currentTarget.blur();
                } else if (e.key === "ArrowRight" && e.currentTarget.selectionStart === v.length && i < 3) {
                  e.preventDefault();
                  refs.current[i + 1]?.focus();
                } else if (e.key === "ArrowLeft" && e.currentTarget.selectionStart === 0 && i > 0) {
                  e.preventDefault();
                  refs.current[i - 1]?.focus();
                }
              }}
              className={`${WIDTH[i] === 2 ? "w-[2.1ch]" : "w-[1.1ch]"} rounded bg-transparent p-0 text-center outline-none
                selection:bg-brand/30 focus:bg-white/10`} />
          </span>
        ))}
      </div>
    </div>
  );
}
