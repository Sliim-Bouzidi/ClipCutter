"use client";

import { useEffect, useRef } from "react";

/** A short silent loop recorded from the real app (public/demo/<name>.mp4 and its poster <name>.jpg).
 *  Nothing is fetched until it scrolls near the screen, and it pauses when it leaves it, so the page stays fast. */
export default function DemoVideo({ name, label, className = "rounded-xl border border-white/10 shadow-2xl shadow-black/50" }: {
  name: string;
  label: string;
  className?: string;
}) {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const seen = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        if (video.preload !== "auto") {
          video.preload = "auto";
          video.load();
        }
        if (!still) video.play().catch(() => {});
      } else {
        video.pause();
      }
    }, { rootMargin: "200px" });
    seen.observe(video);
    return () => seen.disconnect();
  }, []);

  return (
    <video ref={ref} muted loop playsInline preload="none" poster={`/demo/${name}.jpg`} width={1280} height={800}
      aria-label={label} controls={false}
      className={`block h-auto w-full bg-black ${className}`}>
      {/* H.264 MP4 only: every browser plays it (a VP9 WebM failed to decode in Edge). */}
      <source src={`/demo/${name}.mp4`} type="video/mp4" />
    </video>
  );
}
