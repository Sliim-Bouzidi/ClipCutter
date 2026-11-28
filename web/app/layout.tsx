import type { Metadata } from "next";
import Link from "next/link";
import { Geist, Geist_Mono } from "next/font/google";
import { Logo } from "@/components/Logo";
import UpdateBanner from "@/components/UpdateBanner";
import "./globals.css";

const SOURCE_URL = process.env.NEXT_PUBLIC_SOURCE_URL || "https://github.com/Sliim-Bouzidi/ClipCutter";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Clip Cutter: cut clips from Kick, Twitch & YouTube",
  description:
    "Paste a Kick, Twitch or YouTube link, pick the seconds you want, download a 1080p60 MP4. Free, no account.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="relative flex min-h-full flex-col font-sans">
        <header className="mx-auto flex w-full max-w-3xl items-center justify-between px-4 py-5">
          <Link href="/" aria-label="Clip Cutter home">
            <Logo />
          </Link>
          <span className="hidden text-xs text-zinc-500 sm:inline">Kick · Twitch · YouTube</span>
        </header>
        <UpdateBanner />
        <main className="mx-auto w-full max-w-3xl flex-1 px-4 pb-16">{children}</main>
        <footer className="border-t border-white/5 py-6 text-center text-xs text-zinc-500">
          <nav className="flex flex-wrap justify-center gap-x-4 gap-y-1 px-4 [&>*]:whitespace-nowrap">
            <Link href="/terms" className="hover:text-zinc-300">Terms of Use</Link>
            <Link href="/dmca" className="hover:text-zinc-300">DMCA / Takedown</Link>
            <Link href="/privacy" className="hover:text-zinc-300">Privacy</Link>
            {/* AGPL-3.0 §13: users of the hosted service are offered the source code. */}
            <a href={SOURCE_URL} className="hover:text-zinc-300" target="_blank" rel="noopener noreferrer">
              Source code (AGPL-3.0)
            </a>
          </nav>
          <p className="mt-2 px-4">
            Only clip content you own or have permission to use. Not affiliated with Kick, Twitch or YouTube.
          </p>
          <div className="mt-5 flex justify-center px-4">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] py-1 ps-4 pe-1 text-zinc-400">
              <span>
                Developed by{" "}
                <a href="https://www.linkedin.com/in/slim-bouzidi/" target="_blank" rel="noopener noreferrer"
                  className="font-medium text-zinc-200 transition hover:text-brand">Slim Bouzidi</a>
              </span>
              <span aria-hidden className="h-4 w-px bg-white/10" />
              <a href="https://www.linkedin.com/in/slim-bouzidi/" target="_blank" rel="noopener noreferrer"
                aria-label="Slim Bouzidi on LinkedIn" title="LinkedIn"
                className="grid size-7 place-items-center rounded-full transition hover:bg-white/5 hover:text-[#0A66C2]">
                <svg viewBox="0 0 24 24" className="size-3.5 fill-current" aria-hidden="true"><path d="M20.45 20.45h-3.56v-5.57c0-1.33-.02-3.04-1.85-3.04-1.86 0-2.14 1.45-2.14 2.94v5.67H9.35V9h3.41v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28zM5.34 7.43a2.06 2.06 0 1 1 0-4.13 2.06 2.06 0 0 1 0 4.13zM7.12 20.45H3.56V9h3.56v11.45zM22.22 0H1.77C.79 0 0 .77 0 1.73v20.54C0 23.23.79 24 1.77 24h20.45c.98 0 1.78-.77 1.78-1.73V1.73C24 .77 23.2 0 22.22 0z" /></svg>
              </a>
              <a href="https://github.com/Sliim-Bouzidi" target="_blank" rel="noopener noreferrer"
                aria-label="Slim Bouzidi on GitHub" title="GitHub"
                className="grid size-7 place-items-center rounded-full transition hover:bg-white/5 hover:text-white">
                <svg viewBox="0 0 24 24" className="size-3.5 fill-current" aria-hidden="true"><path d="M12 .3a12 12 0 0 0-3.8 23.38c.6.12.82-.26.82-.57v-2c-3.34.73-4.04-1.6-4.04-1.6-.55-1.4-1.34-1.77-1.34-1.77-1.08-.74.09-.73.09-.73 1.2.09 1.83 1.24 1.83 1.24 1.07 1.83 2.8 1.3 3.49 1 .1-.78.42-1.31.76-1.61-2.67-.3-5.47-1.33-5.47-5.93 0-1.31.47-2.38 1.24-3.22-.13-.3-.54-1.52.11-3.18 0 0 1-.32 3.3 1.23a11.5 11.5 0 0 1 6 0c2.29-1.55 3.3-1.23 3.3-1.23.65 1.66.24 2.88.12 3.18.77.84 1.23 1.91 1.23 3.22 0 4.61-2.8 5.63-5.48 5.92.43.37.82 1.1.82 2.22v3.29c0 .32.21.69.82.57A12 12 0 0 0 12 .3" /></svg>
              </a>
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}
