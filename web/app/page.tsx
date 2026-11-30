import type { Metadata } from "next";
import Cutter from "@/components/Cutter";
import LandingBackdrop from "@/components/LandingBackdrop";
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL } from "@/lib/site";

export const metadata: Metadata = { alternates: { canonical: "/" } };

const STEPS = [
  { title: "Paste a link", text: "A Kick, Twitch or YouTube video, past broadcast (VOD) or a stream that is still live." },
  { title: "Pick the seconds", text: "Set start and end on the preview. Add up to 10 clips from the same video at once." },
  { title: "Download the MP4", text: "An exact cut up to 1080p60 with AAC sound, ready to edit in CapCut or any other editor." },
];

// Answers match how the hosted site is configured (deploy/prod.env): keep them in sync when limits change.
const FAQ = [
  {
    q: "How do I clip a Twitch VOD or a Kick stream?",
    a: "Copy the link of the video or broadcast, paste it above, set the start and end of the moment you want and press Cut. A few seconds later you get an MP4 to download. Only the part you chose is fetched, not the whole stream.",
  },
  {
    q: "Can I clip a stream that is still live?",
    a: "Yes. Kick, Twitch and YouTube streams can be clipped while they are live, as long as the moment you want has already been broadcast.",
  },
  {
    q: "What quality are the clips?",
    a: "Up to 1080p at 60 frames per second, as an H.264 MP4 with AAC audio. That format opens directly in CapCut, Premiere, DaVinci Resolve and phone galleries.",
  },
  {
    q: "How long can a clip be?",
    a: "Up to 3 minutes per clip, and up to 10 clips (10 minutes in total) in one go.",
  },
  {
    q: "Is it free? Is there a watermark?",
    a: "It is free, with no account, no ads and no watermark. The code is open source (AGPL-3.0).",
  },
  {
    q: "Do you keep my clips?",
    a: "No. Files are deleted automatically about an hour after they are made, so download them right away.",
  },
];

// Structured data: tells search engines this is a free web app and what the FAQ answers are.
const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebApplication",
      name: SITE_NAME,
      url: `${SITE_URL}/`,
      description: SITE_DESCRIPTION,
      applicationCategory: "MultimediaApplication",
      operatingSystem: "Any (web browser)",
      browserRequirements: "Requires JavaScript",
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
    },
    {
      "@type": "FAQPage",
      mainEntity: FAQ.map(({ q, a }) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
    },
  ],
};

export default function Home() {
  return (
    <div className="space-y-8">
      <script
        type="application/ld+json"
        // JSON.stringify output is safe in a script tag once "<" is escaped.
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
      />
      <LandingBackdrop />
      {/* Room for the mascot in the backdrop (top half of the image). */}
      <div aria-hidden className="h-[clamp(130px,22vw,420px)]" />
      <div className="space-y-2 text-center">
        <h1 className="cc-rise text-xs font-semibold tracking-[0.18em] text-brand uppercase">
          Clip cutter for Kick, Twitch &amp; YouTube
        </h1>
        <p className="cc-rise text-[1.75rem] leading-tight sm:text-4xl font-bold tracking-tight [animation-delay:60ms]">
          Cut the play, not the whole stream.
        </p>
        <p className="cc-rise mx-auto max-w-xs text-[15px] text-zinc-400 sm:hidden [animation-delay:120ms]">
          Paste a link, pick the seconds, get an exact 1080p60 MP4 with sound.
        </p>
        <p className="cc-rise mx-auto hidden max-w-2xl text-zinc-400 sm:block [animation-delay:120ms]">
          Paste a Kick, Twitch or YouTube link (finished broadcasts or streams that are still live), set start and
          end, and get an exact MP4 up to 1080p60 with AAC audio that opens in CapCut and other editors. Only the
          seconds you need are downloaded.
        </p>
      </div>
      <div className="cc-rise [animation-delay:240ms]">
        <Cutter />
      </div>

      <section aria-labelledby="how" className="pt-10">
        <h2 id="how" className="text-center text-xl font-bold tracking-tight">How to clip a stream</h2>
        <ol className="mt-5 grid gap-3 sm:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.title} className="rounded-xl border border-white/5 bg-white/[0.02] p-4">
              <p className="text-xs font-semibold text-brand">Step {i + 1}</p>
              <h3 className="mt-1 font-semibold">{s.title}</h3>
              <p className="mt-1 text-sm text-zinc-400">{s.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="faq" className="pt-4">
        <h2 id="faq" className="text-center text-xl font-bold tracking-tight">Questions</h2>
        <div className="mt-5 divide-y divide-white/5 rounded-xl border border-white/5 bg-white/[0.02]">
          {FAQ.map(({ q, a }) => (
            <details key={q} className="group px-4 py-3">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium text-zinc-200 group-open:text-white [&::-webkit-details-marker]:hidden">
                {q}
                <span aria-hidden className="text-lg leading-none text-zinc-500 transition group-open:rotate-45">+</span>
              </summary>
              <p className="mt-2 text-sm text-zinc-400">{a}</p>
            </details>
          ))}
        </div>
      </section>
    </div>
  );
}
