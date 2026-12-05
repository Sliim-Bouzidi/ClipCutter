import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Script from "next/script";
import { SITE_DESCRIPTION, SITE_NAME, SITE_TITLE, SITE_URL } from "@/lib/site";
import "./globals.css";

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
    <html lang="en" className={`dark ${geistSans.variable} ${geistMono.variable} h-full antialiased [scrollbar-gutter:stable]`}>
      <body className="relative flex min-h-full flex-col font-sans">
        {/* A tab opened before a deploy asks for the old build's files, which the new one no longer has: the player
            then shows without its styles. When such a file fails to load, reload the page once to get the new build. */}
        <Script id="reload-after-deploy" strategy="beforeInteractive" dangerouslySetInnerHTML={{ __html:
          `addEventListener("error",function(e){var t=e.target,u=t&&(t.href||t.src)||"";` +
          `if(u.indexOf("/_next/static/")>-1&&!sessionStorage.getItem("reloaded")){sessionStorage.setItem("reloaded","1");location.reload()}},true);` +
          `addEventListener("load",function(){setTimeout(function(){sessionStorage.removeItem("reloaded")},10000)});` }} />
        {children}
      </body>
    </html>
  );
}
