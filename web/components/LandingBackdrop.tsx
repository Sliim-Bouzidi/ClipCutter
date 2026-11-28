/**
 * The landing backdrop (assets/loading/landing-bg-black@2x.png: the Real-ESRGAN 2x upscale, graded to neutral black), pinned to the top of
 * the page behind everything. The picture itself never moves; only a soft glow in each platform's brand
 * colour breathes behind its tile.
 *
 * The frame keeps the image's exact 1672:941 ratio and is centred; it never gets narrower than 760 px on
 * phones (the three tiles and the mascot stay on screen) or 995 px from md up. Glow positions are in % of
 * the image, so they stay on the tiles at every window width.
 */
// strength: peak opacity of the glow core; size: % of the image width. Red reads weaker than green on dark,
// so YouTube gets more and Kick (neon green on dark) less.
const GLOWS = [
  { name: "kick", x: 29.5, y: 27.1, color: "83, 252, 24", strength: 0.38, size: 14, delay: "0s" }, // #53FC18
  { name: "twitch", x: 62.0, y: 19.1, color: "145, 70, 255", strength: 0.55, size: 15, delay: "1.3s" }, // #9146FF
  { name: "youtube", x: 71.6, y: 31.1, color: "255, 0, 0", strength: 0.65, size: 15, delay: "2.6s" }, // #FF0000
];

export default function LandingBackdrop() {
  return (
    <div aria-hidden
      className="pointer-events-none absolute inset-x-0 top-0 -z-10 overflow-hidden [mask-image:linear-gradient(to_bottom,black_70%,transparent)]">
      <div className="relative left-1/2 aspect-[1672/941] w-[max(100%,760px)] -translate-x-1/2 md:w-[max(100%,995px)]">
        <div className="absolute inset-0 bg-size-[100%_100%] bg-no-repeat"
          style={{
            backgroundImage:
              'image-set(url("/landing-bg@2x.avif") type("image/avif"), url("/landing-bg@2x.jpg") type("image/jpeg"))',
          }} />
        {GLOWS.map((g) => (
          <div key={g.name} data-glow={g.name}
            className="cc-brand-glow absolute aspect-square -translate-x-1/2 -translate-y-1/2 rounded-full mix-blend-screen"
            style={{
              left: `${g.x}%`,
              top: `${g.y}%`,
              width: `${g.size}%`,
              background: `radial-gradient(circle, rgba(${g.color}, ${g.strength}) 0%, rgba(${g.color}, ${(g.strength * 0.4).toFixed(2)}) 35%, transparent 68%)`,
              animationDelay: g.delay,
            }} />
        ))}
      </div>
    </div>
  );
}
