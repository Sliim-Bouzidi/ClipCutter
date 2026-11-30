import type { Metadata } from "next";
import ContactEmail from "@/components/ContactEmail";

export const metadata: Metadata = {
  title: "Privacy",
  description:
    "No accounts, no tracking, no ads: what Clip Cutter keeps (temporary job data, hashed IPs) and when it is deleted (about an hour).",
  alternates: { canonical: "/privacy" },
};

export default function Privacy() {
  return (
    <article className="prose-legal">
      <h1 className="text-2xl font-bold">Privacy</h1>
      <ul className="mt-4">
        <li><strong>No accounts.</strong> No sign-up, no tracking cookies, no analytics, no ads.</li>
        <li><strong>Files are deleted after about 1 hour.</strong> Clips and preview images are removed automatically.</li>
        <li>
          <strong>Your clip list stays in your browser.</strong> Finished clips are remembered in this browser&apos;s
          local storage (not on our server) so a reload doesn&apos;t lose them, until their links expire.
        </li>
        <li>
          <strong>Job data expires.</strong> The link you pasted, your clip times and job progress are kept only as
          temporary job state that expires on its own (about 1 hour).
        </li>
        <li>
          <strong>IP addresses</strong> are used only for rate limiting and stored as a keyed hash that expires within
          an hour. The web server may keep short-lived access logs for security.
        </li>
        <li>
          <strong>Captcha.</strong> If enabled, Cloudflare Turnstile checks that you are human; Cloudflare&apos;s own
          privacy policy applies to that check.
        </li>
        <li>
          <strong>Third-party sites.</strong> Our server contacts Kick, Twitch or YouTube to fetch the parts you ask
          for. Thumbnails are loaded from those sites by your browser.
        </li>
        <li>
          <strong>YouTube player.</strong> For YouTube links, the video plays in YouTube&apos;s own embedded player
          (from youtube-nocookie.com, YouTube&apos;s privacy-enhanced mode) so you can pick the moment. YouTube&apos;s
          privacy policy applies to that player.
        </li>
      </ul>
      <p className="mt-4">Questions: <ContactEmail />.</p>
    </article>
  );
}
