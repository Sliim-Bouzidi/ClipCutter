"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ClipPlayer } from "@/components/ClipPlayer";
import { CloseIcon } from "@/components/solar/linear";

// The header's Promo link opens the film only on demand, keeping the landing page fast.
const SRC = "/promo/clip-cutter-promo.mp4";
const POSTER = "/promo/clip-cutter-promo.jpg";

function lockScroll() {
  const root = document.documentElement;
  const gap = window.innerWidth - root.clientWidth;
  root.style.overflow = "hidden";
  root.style.paddingRight = gap > 0 ? `${gap}px` : "";
}

function unlockScroll() {
  const root = document.documentElement;
  root.style.overflow = "";
  root.style.paddingRight = "";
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
          <div ref={backdrop} onClick={close} className="absolute inset-0 bg-black/70 backdrop-blur-md" />
          <div ref={panel} className="relative w-full max-w-5xl shadow-2xl shadow-black/80">
            <ClipPlayer src={SRC} poster={POSTER} title="Clip Cutter promo" autoPlay
              onVideoElement={(element) => { video.current = element; }} />
            <button type="button" onClick={close} aria-label="Close the promo" autoFocus
              className="absolute top-3 right-3 grid size-9 place-items-center rounded-full bg-black/60 text-zinc-200
                backdrop-blur transition hover:bg-white hover:text-black">
              <CloseIcon className="size-4" />
            </button>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
