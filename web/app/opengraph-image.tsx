import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { SITE_URL } from "@/lib/site";

// The preview card shown when the site is shared (Discord, X, WhatsApp, LinkedIn...). Rendered at build time.
export const alt = "Clip Cutter: cut clips from Kick, Twitch & YouTube";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image() {
  const mark = await readFile(join(process.cwd(), "public/logo-mark.svg"));
  const markSrc = `data:image/svg+xml;base64,${mark.toString("base64")}`;
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: "0 96px",
          background: "radial-gradient(circle at 85% 20%, #10391c 0%, #070707 55%)",
          color: "#fafafa",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 24 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={markSrc} width={96} height={96} alt="" />
          <div style={{ fontSize: 64, fontWeight: 700 }}>Clip Cutter</div>
        </div>
        <div style={{ marginTop: 48, fontSize: 58, fontWeight: 700, lineHeight: 1.15 }}>
          Cut the play, not the whole stream.
        </div>
        <div style={{ marginTop: 28, fontSize: 32, color: "#a1a1aa" }}>
          Kick · Twitch · YouTube → exact 1080p60 MP4. Free, no watermark.
        </div>
        <div style={{ marginTop: 48, fontSize: 28, color: "#1fe65a" }}>{new URL(SITE_URL).host}</div>
      </div>
    ),
    size,
  );
}
