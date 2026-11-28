/**
 * The landing backdrop (assets/loading/Cute 3D Mascot Cutting Glowing Film Strip.png), pinned to the top of
 * the page behind everything. The picture itself never moves; only a soft glow in each platform's brand
 * colour breathes behind its tile.
 *
 * The frame keeps the image's exact 1672:941 ratio (at least 995 px wide, so 560 px tall) and is centred,
 * so the glow positions, in % of the image, stay on the tiles at every window width.
 */
const GLOWS = [
  { name: "kick", x: 29.5, y: 27.1, color: "83, 252, 24", delay: "0s" }, // #53FC18
  { name: "twitch", x: 62.0, y: 19.1, color: "145, 70, 255", delay: "1.3s" }, // #9146FF
  { name: "youtube", x: 71.6, y: 31.1, color: "255, 0, 0", delay: "2.6s" }, // #FF0000
];

export default function LandingBackdrop() {
  return (
    <div aria-hidden
      className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[max(56.28vw,560px)] overflow-hidden [mask-image:linear-gradient(to_bottom,black_70%,transparent)]">
      <div className="absolute top-0 left-1/2 aspect-[1672/941] w-[max(100%,995px)] -translate-x-1/2">
        <div className="absolute inset-0 bg-size-[100%_100%] bg-no-repeat"
          style={{
            backgroundImage:
              'image-set(url("/landing-bg.avif") type("image/avif"), url("/landing-bg.jpg") type("image/jpeg"))',
          }} />
        {GLOWS.map((g) => (
          <div key={g.name} data-glow={g.name}
            className="cc-brand-glow absolute aspect-square w-[15%] -translate-x-1/2 -translate-y-1/2 rounded-full mix-blend-screen"
            style={{
              left: `${g.x}%`,
              top: `${g.y}%`,
              background: `radial-gradient(circle, rgba(${g.color}, 0.55) 0%, rgba(${g.color}, 0.22) 35%, transparent 68%)`,
              animationDelay: g.delay,
            }} />
        ))}
      </div>
    </div>
  );
}
