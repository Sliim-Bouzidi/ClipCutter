import type { Metadata } from "next";
import ContactEmail from "@/components/ContactEmail";

export const metadata: Metadata = {
  title: "DMCA / Takedown",
  description:
    "How to report a clip made with Clip Cutter: files are deleted after about an hour, and takedown requests are handled by email.",
  alternates: { canonical: "/dmca" },
};

export default function Dmca() {
  return (
    <article className="prose-legal">
      <h1 className="text-2xl font-bold">DMCA &amp; takedown requests</h1>
      <p className="mt-4">
        Clip Cutter does not host a library of content: every file is made on request from a link the user provides
        and is deleted automatically about one hour later. There are no public pages, galleries or search.
      </p>
      <p className="mt-3">
        If you hold the rights to content and believe the service is being used to infringe them, or you want your
        channel blocked from being processed, email <ContactEmail /> with:
      </p>
      <ul className="mt-3">
        <li>your name and contact details, and that you are the rights holder or authorised to act for them;</li>
        <li>the channel or video URL(s) concerned (on Kick, Twitch or YouTube);</li>
        <li>if you have one, the Clip Cutter download link involved;</li>
        <li>
          a statement that you believe in good faith the use is not authorised, and that the information in your
          notice is accurate.
        </li>
      </ul>
      <p className="mt-3">
        We aim to respond within 72 hours. Any matching file still on the server is deleted, and the channel or video
        can be added to a block list. Users who abuse the service repeatedly are blocked.
      </p>
    </article>
  );
}
