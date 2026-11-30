import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { Geist, Geist_Mono } from "next/font/google";
import { Logo } from "@/components/Logo";
import UpdateBanner from "@/components/UpdateBanner";
import { SITE_DESCRIPTION, SITE_NAME, SITE_TITLE, SITE_URL } from "@/lib/site";
import "./globals.css";

const SOURCE_URL = process.env.NEXT_PUBLIC_SOURCE_URL || "https://github.com/Sliim-Bouzidi/ClipCutter";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

// Each page sets its own canonical URL (alternates.canonical): one set here would be inherited by every page.
export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: SITE_TITLE, template: `%s · ${SITE_NAME}` },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    url: "/",
    locale: "en_US",
  },
  twitter: { card: "summary_large_image", title: SITE_TITLE, description: SITE_DESCRIPTION },
};

export const viewport: Viewport = { themeColor: "#070707", colorScheme: "dark" };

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
      </body>
    </html>
  );
}
