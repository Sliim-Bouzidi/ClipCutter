import Link from "next/link";
import type { ReactNode } from "react";
import DemoVideo from "@/components/DemoVideo";
import GutterFibres from "@/components/GutterFibres";
import LinkRouter from "@/components/LinkRouter";
import Reveal from "@/components/Reveal";
import { ArrowRightIcon } from "@/components/solar/linear";

// The Features page: a section per feature, each with a real recording of the site (public/demo; the waits,
// loading a link and cutting, are sped up).

const FEATURES: {
  id: string; short: string; title: ReactNode; text: string; tags: string[]; label: string;
}[] = [
  {
    id: "live-rewind", short: "Live rewind",
    title: <>Clip hours back in a stream that&apos;s <span className="text-red-400">still live</span></>,
    text: "The platforms' own clip buttons only reach the last minute or two. Paste the link of a stream that is " +
      "still going and clip any moment since it started: this one had been live for almost 2 hours, and the clip " +
      "comes from minute 20.",
    tags: ["Twitch", "Kick", "YouTube (last 12 h)"],
    label: "Clipping minute 20 of a Twitch stream that has been live for almost 2 hours",
  },
  {
    id: "preview", short: "Frame preview",
    title: <>Preview the <span className="text-brand">exact frame</span></>,
    text: "Type rough times and press Preview clip: you watch the moment with 8 seconds extra on each side. Pause " +
      "where it should start and press Set start here. No guessing, no re-cutting.",
    tags: ["+8 s each side", "Set start here", "Set end here"],
    label: "Previewing a clip and setting its start on the exact frame",
  },
  {
    id: "slider", short: "Drag to pick",
    title: <>Drag the dots, <span className="text-brand">skip the typing</span></>,
    text: "Open the video next to your clip and drag the two dots to the part you want. Preview plays just that " +
      "part, and the times fill in for you.",
    tags: ["Two dots", "Plays your selection", "Max 3 min per clip"],
    label: "Dragging the start and end dots on the video, then previewing the part",
  },
  {
    id: "share", short: "Share link",
    title: <>One link, <span className="text-brand">its own page</span></>,
    text: "Every clip gets a page of its own. Copy the link or post it to X, Facebook or Reddit: whoever opens it " +
      "can watch and download the clip, without an account.",
    tags: ["Copy link", "X · Facebook · Reddit", "Works for about 1 hour"],
    label: "Opening the Share menu, copying the link and opening the clip's own page",
  },
];

const take = (i: number) => String(i + 1).padStart(2, "0");

/** With moving lines in the side margins, between the first two sections and between the last two (wide screens),
 *  and "How Clip Cutter reads a link", the animated Kick / Twitch / YouTube picture, before the takes. */
export default function FeaturesBody() {
  return (
    // Wider than the site's reading column: up to 72rem, never wider than the window less its margins.
    // cc-features: globals.css clips the window sideways on this page, so the lines in the margins (wider than this
    // column) never make it scroll sideways.
    <div className="cc-features relative left-1/2 w-[min(72rem,calc(100vw-2rem))] -translate-x-1/2 space-y-24 pt-6 pb-10
      sm:space-y-32">
      <header className="relative text-center">
        {/* The glow reaches up over the site's header (this column is drawn above it): clicks go through it. */}
        <div aria-hidden
          className="pointer-events-none absolute -top-40 left-1/2 -z-10 h-[34rem] w-[52rem] max-w-[100vw] -translate-x-1/2 rounded-full
            bg-[radial-gradient(closest-side,rgba(31,230,90,0.16),transparent)] blur-3xl" />
        <div className="cc-rise space-y-6">
          <h1 className="text-[2.6rem] leading-[1.05] font-bold tracking-tight sm:text-6xl">
            What <span className="bg-gradient-to-r from-brand via-brand-light to-white bg-clip-text text-transparent">Clip Cutter</span> can do
          </h1>
          <p className="mx-auto max-w-xl text-zinc-400 sm:text-lg">
            Clip hours back in a live stream, preview the exact frame, pick the part on the video and share it with a
            link. Each video below is a real recording of the site.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <Link href="/"
              className="group/btn inline-flex items-center gap-2 rounded-full bg-brand px-6 py-3 font-semibold text-black
                shadow-lg shadow-brand/20 transition duration-300 ease-[var(--cc-out)] hover:brightness-105 active:scale-[0.97]">
              Cut a clip
              <ArrowRightIcon className="size-4 transition-transform duration-300 ease-[var(--cc-out)] group-hover/btn:translate-x-1" />
            </Link>
            <a href={`#${FEATURES[0].id}`}
              className="rounded-full border border-white/15 px-6 py-3 font-semibold text-zinc-200 transition-colors
                duration-300 hover:border-white/30 hover:bg-white/[0.04]">
              Watch the takes
            </a>
          </div>
        </div>
      </header>

      <Reveal><LinkRouter /></Reveal>

      {FEATURES.map((f, i) => (
        <section key={f.id} id={f.id} aria-labelledby={`${f.id}-title`}
          className="relative grid scroll-mt-24 items-center gap-8 lg:grid-cols-12 lg:gap-12">
          {/* From the middle of the first section to the middle of the second. */}
          {/* The light runs right to left here, and left to right in the mirrored lines further down. */}
          {i === 1 && <GutterFibres towards="left" className="-top-[22rem] bottom-1/3" />}
          {/* And from the middle of the third to the middle of the fourth, the other way round. */}
          {i === 3 && <GutterFibres mirror className="-top-[22rem] bottom-1/3" />}
          {/* Each take's text keeps clear of the column's outer edge, where the lines in the margins meet it: in from
              the left when the text is on the left, in from the right when it is on the right. */}
          <Reveal className={`lg:col-span-4 ${i % 2 ? "lg:order-last lg:pr-10" : "lg:pl-10"}`}>
            <div className="space-y-4">
              {/* The big outlined number: in the flow above the "Take" line and inside the column, so it never
                  overlaps the line. */}
              <span aria-hidden
                className="block text-[6.5rem] leading-[0.85] font-black text-transparent select-none
                  [-webkit-text-stroke:1px_rgba(31,230,90,0.3)] sm:text-[8rem]">
                {take(i)}
              </span>
              <p className="font-mono text-[11px] tracking-[0.2em] text-brand uppercase">Take {take(i)} · {f.short}</p>
              <h2 id={`${f.id}-title`} className="text-3xl leading-tight font-bold tracking-tight sm:text-4xl">{f.title}</h2>
              <p className="leading-relaxed text-zinc-400">{f.text}</p>
              <ul className="flex flex-wrap gap-2 pt-1">
                {f.tags.map((t) => (
                  <li key={t} className="rounded-md border border-white/10 bg-white/[0.04] px-2.5 py-1 font-mono text-[11px] text-zinc-300">
                    {t}
                  </li>
                ))}
              </ul>
            </div>
          </Reveal>
          <Reveal delay={140} className="lg:col-span-8">
            <DemoVideo name={f.id} label={f.label} />
          </Reveal>
        </section>
      ))}

      <Reveal className="space-y-6 text-center">
        <Link href="/"
          className="group/btn inline-flex items-center gap-2 rounded-full bg-brand px-7 py-3.5 text-base font-semibold text-black
            shadow-lg shadow-brand/20 transition duration-300 ease-[var(--cc-out)] hover:brightness-105 hover:shadow-brand/30 active:scale-[0.97]">
          Cut a clip
          <ArrowRightIcon className="size-4 transition-transform duration-300 ease-[var(--cc-out)] group-hover/btn:translate-x-1" />
        </Link>
        <p className="text-xs text-zinc-600">
          Takes 01 and 02: LIRIK&apos;s stream on Twitch. Takes 03 and 04: Big Buck Bunny (© Blender Foundation, CC BY 3.0).
        </p>
      </Reveal>
    </div>
  );
}
