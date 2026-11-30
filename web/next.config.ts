import type { NextConfig } from "next";
import { createMDX } from "fumadocs-mdx/next";

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  cacheComponents: true,
  partialPrefetching: true,
  images: { unoptimized: true },
  // MCP endpoint for AI agents. In production Caddy sends /mcp straight to the API.
  async rewrites() {
    return [{ source: "/mcp", destination: "/api/mcp" }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

// Fumadocs MDX: compiles the docs in content/docs (see source.config.ts).
export default createMDX()(nextConfig);
