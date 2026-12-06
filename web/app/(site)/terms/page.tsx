import type { Metadata } from "next";
import Link from "next/link";
import ContactEmail from "@/components/ContactEmail";

export const metadata: Metadata = {
  title: "Terms of Use",
  description:
    "The rules for using Clip Cutter: clip only content you own or may use, fair-use limits, no warranty.",
  alternates: { canonical: "/terms" },
};

export default function Terms() {
  return (
    <article className="prose-legal">
      <h1 className="text-2xl font-bold">Terms of Use</h1>
      <p className="mt-2 text-xs text-zinc-500">Last updated: November 2026</p>

      <h2>1. What this service does</h2>
      <p>
        Clip Cutter is a free tool that downloads a short time range from a public Kick, Twitch or YouTube video or
        live replay you link to, and re-encodes it into an MP4 file for you to download. It does not host, index,
        publish or recommend any content.
      </p>

      <h2>2. Your responsibility for content</h2>
      <ul>
        <li>
          You may only clip content that <strong>you own, or that you have the rights or permission to use</strong>{" "}
          (for example your own streams, content whose owner allowed it, or uses permitted by law in your country).
        </li>
        <li>
          You are solely responsible for what you clip and how you use it, including following the terms of Kick,
          Twitch, YouTube and any platform you publish to.
        </li>
        <li>
          Don&apos;t use the service to infringe copyright, to get around paywalls, subscriber-only or private
          content, or to harass anyone.
        </li>
      </ul>

      <h2>3. Fair use of the service</h2>
      <ul>
        <li>
          Clips and jobs are limited in length and number per hour. Automated or bulk use, scraping, and attempts to
          bypass limits or the captcha are not allowed.
        </li>
        <li>We may block access, change limits, or stop the service at any time without notice.</li>
      </ul>

      <h2>4. Files</h2>
      <p>
        Generated files are kept for about one hour and then deleted automatically. Download them promptly; deleted
        files can&apos;t be recovered.
      </p>

      <h2>5. No warranty</h2>
      <p>
        The service is provided &quot;as is&quot;, free of charge, without any warranty. Supported sites change often and
        clips may fail or be inaccurate. To the extent permitted by law, the operator is not liable for any damages
        arising from use of the service.
      </p>

      <h2>6. Takedowns</h2>
      <p>
        See the <Link href="/dmca">DMCA / Takedown page</Link>. Contact: <ContactEmail />.
      </p>

      {/* CC BY 4.0 asks for this credit wherever the promo is shown; this is its home on the site. */}
      <h2>7. Credits</h2>
      <p>
        The promo video uses footage from <em>CHARGE</em> by the Blender Foundation (
        <a href="https://studio.blender.org" target="_blank" rel="noopener noreferrer">studio.blender.org</a>),
        licensed under{" "}
        <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>.
      </p>
    </article>
  );
}
