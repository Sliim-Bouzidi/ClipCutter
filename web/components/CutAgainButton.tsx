"use client";

import StoryButton, { ScissorsIcon } from "./StoryButton";

/** "Cut a clip" on the expired-clip page: the dark story button (the dot floods it green, "Cut it again"). */
export default function CutAgainButton({ className = "" }: { className?: string }) {
  return (
    <StoryButton href="/" internal variant="dark" size="lg" label="Cut a clip" hoverLabel="Cut it again"
      icon={<ScissorsIcon />} bubble="Snip!" pill className={`w-[min(17rem,80vw)] ${className}`} />
  );
}
