"use client";

import { useCallback, useSyncExternalStore, useState } from "react";
import DoneToast from "@/components/DoneToast";
import { playChime, primeChime } from "@/lib/chime";

const LOCAL = ["localhost", "127.0.0.1", "[::1]"];
const isLocal = () => LOCAL.includes(window.location.hostname);

export default function ToastTester() {
  const local = useSyncExternalStore(() => () => {}, isLocal, () => false);
  const [toast, setToast] = useState<{ count: number; key: number } | null>(null);
  const close = useCallback(() => setToast(null), []);

  if (!local) return null;
  const show = (n: number) => {
    primeChime();
    playChime();
    // A fresh toast each time (and its timer), as when a cut finishes.
    setToast((t) => ({ count: n, key: (t?.key ?? 0) + 1 }));
  };

  return (
    <div className="mx-auto max-w-md space-y-4 py-16 text-center">
      <h1 className="text-lg font-semibold text-white">Ready toast</h1>
      <p className="text-sm text-zinc-400">What shows (and sounds) when a cut finishes.</p>
      <div className="flex justify-center gap-3">
        <button type="button" onClick={() => show(1)} className="btn-primary px-4 py-2.5">One clip</button>
        <button type="button" onClick={() => show(3)}
          className="rounded-lg px-4 py-2.5 text-sm font-semibold text-brand ring-1 ring-brand/60 transition hover:bg-brand/10">
          Three clips
        </button>
      </div>
      {toast && <DoneToast key={toast.key} count={toast.count} onClose={close} onView={close} />}
    </div>
  );
}
