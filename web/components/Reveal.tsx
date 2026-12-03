"use client";

import { useEffect, useRef, type ReactNode } from "react";

/** Fades and lifts its content in as it scrolls into view, once. Works in every browser.
 *  Rendered visible: only after the page runs does a block below the screen get hidden to wait for its turn, so
 *  nothing stays hidden without JavaScript, and a block already on screen never blinks. delay: ms, to stagger. */
export default function Reveal({ children, delay = 0, className = "" }: { children: ReactNode; delay?: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (el.getBoundingClientRect().top < innerHeight * 0.92) return; // already in view: leave it as it is
    el.dataset.reveal = "wait";
    const seen = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      el.dataset.reveal = "in";
      seen.disconnect();
    }, { rootMargin: "0px 0px -12% 0px" });
    seen.observe(el);
    return () => seen.disconnect();
  }, []);

  return (
    <div ref={ref} className={`cc-reveal ${className}`} style={{ transitionDelay: `${delay}ms` }}>
      {children}
    </div>
  );
}
