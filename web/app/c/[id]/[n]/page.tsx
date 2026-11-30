import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ClipPlayer } from "@/components/ClipPlayer";
import { ClipShareButton } from "@/components/Share";
import type { Output } from "@/lib/api";
import { SITE_NAME, SITE_URL } from "@/lib/site";
import { formatBytes } from "@/lib/time";

// A shared clip: /c/<job id>/<clip number>. The job id is the 32-character random id of the cut, so only
// people who were given the link can find the page. It lives as long as the clip (about an hour) and is
// never indexed: these are other people's videos, not content of this site.

const API = process.env.API_INTERNAL_URL || "http://localhost:8000";

type Shared = { clip: Output; title: string | null; expiresAt: number | null };

async function loadClip(id: string, n: string): Promise<Shared | null> {
  const index = Number(n) - 1;
  if (!/^[0-9a-f]{32}$/.test(id) || !Number.isInteger(index) || index < 0 || index > 50) return null;
  try {
    const res = await fetch(`${API}/api/jobs/${id}`, { cache: "no-store" });
    if (!res.ok) return null;
    const job = (await res.json()) as { status: string; outputs?: Output[]; title?: string | null; expires_at?: number };
    const clip = job.status === "done" ? job.outputs?.[index] : undefined;
    if (!clip) return null;
    if (job.expires_at && job.expires_at * 1000 < Date.now()) return null;
    return { clip, title: job.title ?? null, expiresAt: job.expires_at ?? null };
  } catch {
    return null;
  }
}

type Props = { params: Promise<{ id: string; n: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id, n } = await params;
  const shared = await loadClip(id, n);
  const base: Metadata = { robots: { index: false, follow: false } };
  if (!shared) return { ...base, title: "Clip expired" };
  const { clip, title } = shared;
  const abs = (u: string) => new URL(u, SITE_URL).toString();
  const description = `${clip.duration.toFixed(0)} s · ${clip.height}p${Math.round(clip.fps)}${title ? ` · from “${title}”` : ""}. Cut with ${SITE_NAME}.`;
  return {
    ...base,
    title: clip.name,
    description,
    openGraph: {
      type: "video.other",
      title: clip.name,
      description,
      url: `/c/${id}/${n}`,
      ...(clip.poster && { images: [{ url: abs(clip.poster), width: 1280, alt: clip.name }] }),
      videos: [{ url: abs(clip.url), secureUrl: abs(clip.url), type: "video/mp4", width: clip.width, height: clip.height }],
    },
    twitter: { card: "summary_large_image", title: clip.name, description, ...(clip.poster && { images: [abs(clip.poster)] }) },
  };
}

export default function SharedClipPage({ params }: Props) {
  return (
    <Suspense fallback={<ClipSkeleton />}>
      <SharedClip params={params} />
    </Suspense>
  );
}

// Like a clip page on Kick or Twitch: the video, centred and as large as the page allows, then one line
// with its name and the actions. Nothing else competes with it.
async function SharedClip({ params }: Props) {
  const { id, n } = await params;
  const shared = await loadClip(id, n);
  if (!shared) return <Expired />;
  const { clip, title, expiresAt } = shared;
  const minsLeft = expiresAt ? Math.max(1, Math.round((expiresAt * 1000 - Date.now()) / 60_000)) : null;
  const meta = [`${clip.height}p${Math.round(clip.fps)}`, `${clip.duration.toFixed(1)} s`, formatBytes(clip.size)];
  return (
    <article className="cc-rise flex min-h-[calc(100svh-11rem)] flex-col justify-center gap-4 py-4">
      <div className="overflow-hidden rounded-xl bg-black ring-1 ring-white/10 shadow-[0_24px_80px_-24px_rgba(31,230,90,0.28)]">
        <ClipPlayer src={clip.url} title={clip.name} poster={clip.poster} downloadHref={`${clip.url}&dl=1`} />
      </div>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <h1 className="truncate text-lg font-semibold tracking-tight">{clip.name}</h1>
          <p className="truncate text-xs text-zinc-500">
            {title && <>{title} · </>}{meta.join(" · ")}
            {minsLeft && <> · <span className="text-amber-400/80">deleted in ~{minsLeft} min</span></>}
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          <ClipShareButton path={`/c/${id}/${n}`} name={clip.name} />
          <a className="btn-primary" href={`${clip.url}&dl=1`} download={clip.file.replace(/^\d+_/, "")}>Download</a>
        </div>
      </div>
    </article>
  );
}

function Expired() {
  return (
    <div className="flex min-h-[calc(100svh-11rem)] flex-col items-center justify-center gap-5 py-6 text-center">
      {/* The landing artwork, blurred and dimmed, behind the whole page. */}
      <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
        <div className="absolute -inset-10 scale-110 bg-cover bg-center opacity-60 blur-2xl brightness-[0.45] saturate-[0.6]"
          style={{
            backgroundImage:
              'image-set(url("/landing-bg@2x.avif") type("image/avif"), url("/landing-bg@2x.jpg") type("image/jpeg"))',
          }} />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_0%,rgba(7,7,7,0.55)_55%,#070707_100%)]" />
      </div>

      <div className="cc-rise relative">
        <div aria-hidden className="absolute top-[58%] left-1/2 -z-10 aspect-square w-[150%] -translate-x-1/2 -translate-y-1/2
          rounded-full bg-[radial-gradient(circle,rgba(31,230,90,0.30)_0%,rgba(31,230,90,0.10)_38%,transparent_68%)]" />
        <picture>
          <source srcSet="/mascot-sad@2x.webp" type="image/webp" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/mascot-sad@2x.png" alt="The Clip Cutter mascot, sad, holding a broken clip with a clock"
            width={360} height={403} draggable={false}
            className="pointer-events-none h-auto w-[min(300px,68vw)] select-none drop-shadow-[0_24px_40px_rgba(0,0,0,0.65)]" />
        </picture>
      </div>

      <div className="cc-rise space-y-2.5 [animation-delay:120ms]">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">This clip has expired</h1>
        <p className="mx-auto max-w-md text-[15px] leading-relaxed text-zinc-300 sm:text-base">
          Clips are deleted about an hour after they are made. Ask the sender for the file, or cut it again yourself.
        </p>
      </div>
      {/* Scissors that snip now and then, and faster on hover, while a light sweep cuts across the button. */}
      <Link href="/" className="btn-primary cc-rise cc-cut-button group/cut relative gap-2.5 overflow-hidden px-8 py-3 text-base
        [animation-delay:240ms]">
        <span aria-hidden className="cc-cut-sweep pointer-events-none absolute inset-y-0 -left-1/3 w-1/3 -skew-x-12
          bg-gradient-to-r from-transparent via-white/60 to-transparent" />
        <svg viewBox="0 0 24 24" className="cc-scissors relative size-5" fill="none" stroke="currentColor" strokeWidth="2.2"
          strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <g className="cc-blade-a"><circle cx="6" cy="6" r="3" /><path d="M8.12 8.12 20 20" /></g>
          <g className="cc-blade-b"><circle cx="6" cy="18" r="3" /><path d="M8.12 15.88 20 4" /></g>
        </svg>
        <span className="relative">Cut a clip</span>
      </Link>
    </div>
  );
}

function ClipSkeleton() {
  return (
    <div className="flex min-h-[calc(100svh-11rem)] flex-col justify-center gap-4 py-4" aria-busy="true" aria-label="Loading clip">
      <div className="cc-shimmer aspect-video rounded-xl bg-white/[0.04]" />
      <div className="h-5 w-1/2 rounded bg-white/10" />
    </div>
  );
}
