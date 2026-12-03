// The public address of the site: canonical URLs, sitemap, robots.txt and social previews use it.
// Self-hosting under another domain: build the web image with NEXT_PUBLIC_SITE_URL=https://your.domain
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://clip-cutter.app").replace(/\/+$/, "");
export const SITE_NAME = "Clip Cutter";
export const SITE_TITLE = "Clip Cutter: cut clips from Kick, Twitch & YouTube";
export const SITE_DESCRIPTION =
  "Free clip cutter for Kick, Twitch & YouTube. Clip any moment of a live stream, even hours back, " +
  "or a past VOD. Exact 1080p60 MP4, no account, no watermark.";
