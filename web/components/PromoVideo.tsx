"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ClipPlayer } from "@/components/ClipPlayer";
import { CloseIcon } from "@/components/solar/linear";

// The header's Promo link opens the film only on demand, keeping the landing page fast.
// Served from Cloudflare R2 (bucket clip-cutter-media) as HLS in 1080p, 720p and 480p: the player picks the quality
// from the viewer's speed (Auto) or the one chosen in its settings. A new cut gets a new folder name, never the same.
const MEDIA = "https://media.clip-cutter.app";
const HLS = `${MEDIA}/promo-v2-hls/master.m3u8`;
const POSTER = `${MEDIA}/clip-cutter-promo-v2.jpg`;

// The page keeps its scrollbar's space while locked (scrollbar-gutter on <html>, layout.tsx), so nothing shifts.
function lockScroll() {
  document.documentElement.style.overflow = "hidden";
}

function unlockScroll() {
  document.documentElement.style.overflow = "";
}

export default function PromoVideo() {
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const backdrop = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement | null>(null);
  const [open, setOpen] = useState(false);
  const closing = useRef(false);
  const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

  useEffect(() => {
    if (!open || !panel.current) return;
    closing.current = false;
    const reduced = still();
    const ms = reduced ? 120 : 180;
    lockScroll();
    backdrop.current?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ms, easing: "ease-out" });
    panel.current.animate(reduced
      ? [{ opacity: 0 }, { opacity: 1 }]
      : [{ opacity: 0, transform: "scale(0.98)" }, { opacity: 1, transform: "none" }],
      { duration: ms, easing: "ease-out" });
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") close(); };
    addEventListener("keydown", onKey);
    return () => {
      removeEventListener("keydown", onKey);
      unlockScroll();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only once per opening
  }, [open]);

  async function close() {
    if (closing.current || !panel.current) return;
    closing.current = true;
    video.current?.pause();
    const reduced = still();
    const ms = reduced ? 120 : 140;
    backdrop.current?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms, easing: "ease-in", fill: "forwards" });
    await panel.current.animate(reduced
      ? [{ opacity: 1 }, { opacity: 0 }]
      : [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(0.98)" }],
      { duration: ms, easing: "ease-in", fill: "forwards" }).finished.catch(() => {});
    setOpen(false);
    button.current?.focus();
  }

  return (
    <>
      <button ref={button} type="button" onClick={() => setOpen(true)} aria-haspopup="dialog"
        aria-label="Watch the Clip Cutter promo" title="Watch the Clip Cutter promo"
        className="py-2 transition-colors hover:text-white">
        Promo
      </button>
      {open && createPortal(
        <div role="dialog" aria-modal="true" aria-label="Clip Cutter promo"
          className="fixed inset-0 z-[80] grid place-items-center p-4 sm:p-8">
          {/* No backdrop blur: under a playing video it is re-drawn every frame (the page's glows move) and makes
              playback choppy on some machines. */}
          <div ref={backdrop} onClick={close} className="absolute inset-0 bg-black/85" />
          <div ref={panel} className="relative w-full max-w-5xl shadow-2xl shadow-black/80">
            <ClipPlayer hls={HLS} poster={POSTER} title="Clip Cutter promo" autoPlay
              onVideoElement={(element) => { video.current = element; }} />
            <button type="button" onClick={close} aria-label="Close the promo" autoFocus
              className="absolute top-3 right-3 p-1.5 text-white/70 transition-colors hover:text-white">
              <CloseIcon className="size-4" />
            </button>
            {/* The promo's clip footage is CC BY 4.0, which asks for this credit wherever the film is shown. */}
            <p className="absolute top-full right-0 left-0 mt-2 text-center text-xs text-zinc-500">
              Footage: CHARGE (CC BY 4.0) Blender Foundation ·{" "}
              <a href="https://studio.blender.org" target="_blank" rel="noopener noreferrer"
                className="underline-offset-2 hover:text-zinc-300 hover:underline">studio.blender.org</a>
            </p>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
