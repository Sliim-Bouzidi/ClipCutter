"use client";

import { useEffect } from "react";
import { CheckCircleIcon } from "./solar/linear";

// "Your clip is ready": a dark pill centred at the bottom of the screen when a cut finishes, rising in, with a
// green View button that scrolls to Your clips. It goes away by itself after a few seconds.

const SHOW_MS = 6000;

export default function DoneToast({ count, onView, onClose }: {
  count: number;
  onView: () => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const id = setTimeout(onClose, SHOW_MS);
    return () => clearTimeout(id);
  }, [onClose]);

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-5 z-50 flex justify-center px-4 sm:bottom-8">
      <div role="status" aria-live="polite"
        className="cc-rise pointer-events-auto flex items-center gap-3 rounded-full bg-zinc-900 py-2 ps-4 pe-2 text-sm
          font-semibold text-white shadow-[0_12px_40px_rgba(0,0,0,0.6)] ring-1 ring-white/10">
        <CheckCircleIcon className="size-5 shrink-0 text-brand" />
        <span className="whitespace-nowrap">{count > 1 ? `${count} clips are ready` : "Your clip is ready"}</span>
        <button type="button" onClick={onView}
          className="rounded-full bg-brand px-4 py-1.5 text-sm font-semibold text-black transition hover:brightness-110">
          View
        </button>
      </div>
    </div>
  );
}
