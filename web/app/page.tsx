import Link from "next/link";
import Cutter from "@/components/Cutter";
import LandingBackdrop from "@/components/LandingBackdrop";

export default function Home() {
  return (
    <div className="space-y-8">
      <LandingBackdrop />
      {/* Room for the mascot in the backdrop (top half of the image). */}
      <div aria-hidden className="h-[clamp(130px,22vw,420px)]" />
      <div className="space-y-2 text-center">
        <h1 className="cc-rise text-[1.75rem] leading-tight sm:text-4xl font-bold tracking-tight">Cut the play, not the whole stream.</h1>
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
      <ol className="cc-rise grid grid-cols-3 gap-2 text-center text-xs text-zinc-400 sm:text-sm [animation-delay:360ms]">
        {[
          ["1", "Paste a link", "Kick, Twitch or YouTube, even live"],
          ["2", "Pick the seconds", "Check the exact first frame"],
          ["3", "Download MP4", "1080p60 + AAC, CapCut-ready"],
        ].map(([n, title, sub]) => (
          <li key={n} className="rounded-xl border border-white/5 bg-white/[0.02] px-2 py-3">
            <span className="mx-auto mb-1.5 grid size-6 place-items-center rounded-full bg-brand/15 font-semibold text-brand">
              {n}
            </span>
            <span className="block font-medium text-zinc-200">{title}</span>
            <span className="mt-0.5 hidden text-zinc-500 sm:block">{sub}</span>
          </li>
        ))}
      </ol>
      <p className="text-center text-xs text-zinc-500">
        By using this service you confirm you own the content or have the rights to clip it. See the{" "}
        <Link href="/terms" className="underline">Terms of Use</Link>.
      </p>
    </div>
  );
}
