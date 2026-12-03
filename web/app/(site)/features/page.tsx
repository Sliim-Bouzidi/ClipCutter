import type { Metadata } from "next";
import FeaturesBody from "@/components/FeaturesBody";

export const metadata: Metadata = {
  title: "Features",
  description:
    "See Clip Cutter at work: clip a live stream from hours back, preview the exact frames, pick the moment on the " +
    "video, and share the clip with a link.",
  alternates: { canonical: "/features" },
};

export default function Features() {
  return <FeaturesBody />;
}
