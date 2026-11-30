import Link from "next/link";
import { Logo } from "@/components/Logo";
import UpdateBanner from "@/components/UpdateBanner";

const SOURCE_URL = process.env.NEXT_PUBLIC_SOURCE_URL || "https://github.com/Sliim-Bouzidi/ClipCutter";

// The site's pages (header, column, footer). The docs under /docs have their own layout.
export default function SiteLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <header className="mx-auto flex w-full max-w-3xl items-center justify-between px-4 py-5">
        <Link href="/" aria-label="Clip Cutter home">
          <Logo />
        </Link>
        <nav className="flex items-center gap-1 text-sm">
          <span className="mr-3 hidden text-xs text-zinc-500 md:inline">Kick · Twitch · YouTube</span>
          <Link href="/docs/mcp" className="rounded-md px-2.5 py-1.5 font-medium text-zinc-300 transition hover:bg-white/5 hover:text-brand">
            MCP
          </Link>
          <Link href="/docs" className="rounded-md px-2.5 py-1.5 font-medium text-zinc-300 transition hover:bg-white/5 hover:text-brand">
            Docs
          </Link>
        </nav>
      </header>
      <UpdateBanner />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 pb-16">{children}</main>
      <footer className="border-t border-white/5 py-6 text-center text-xs text-zinc-500">
        <nav className="flex flex-wrap justify-center gap-x-4 px-4 sm:gap-y-1 [&>*]:whitespace-nowrap [&>*]:py-2.5 sm:[&>*]:py-0">
          <Link href="/terms" className="hover:text-zinc-300">Terms of Use</Link>
          <Link href="/dmca" className="hover:text-zinc-300">DMCA / Takedown</Link>
          <Link href="/privacy" className="hover:text-zinc-300">Privacy</Link>
          {/* AGPL-3.0 §13: users of the hosted service are offered the source code. */}
          <a href={SOURCE_URL} className="hover:text-zinc-300" target="_blank" rel="noopener noreferrer">
            Source code (AGPL-3.0)
          </a>
        </nav>
        <p className="px-4 sm:mt-2">
          Only clip content you own or have permission to use. Not affiliated with Kick, Twitch or YouTube.
        </p>
        {/* Developer credit: bottom-right corner on wide screens (xl: below that it would sit over the page's
            column), end of the footer on smaller ones. */}
        <a href="https://www.linkedin.com/in/slim-bouzidi/" target="_blank" rel="noopener noreferrer"
          className="group mt-4 inline-block text-[11px] text-zinc-600 transition hover:text-zinc-400 xl:fixed xl:right-5 xl:bottom-3 xl:z-40 xl:mt-0">
          Developed by{" "}
          <span className="font-semibold text-zinc-500 transition group-hover:text-brand">@Slim Bouzidi</span>
        </a>
      </footer>
    </>
  );
}
