import Link from "next/link";
import PromoVideo from "@/components/PromoVideo";

// Top-right of the header, on the site and in the docs: quiet grey text, white on hover.
export function SiteNav() {
  return (
    <nav className="flex items-center gap-4 text-xs text-zinc-500">
      <span className="hidden sm:inline">Kick · Twitch · YouTube</span>
      <Link href="/features" className="py-2 transition-colors hover:text-white">Features</Link>
      <Link href="/docs/mcp" className="py-2 transition-colors hover:text-white">MCP</Link>
      <Link href="/docs" className="py-2 transition-colors hover:text-white">Docs</Link>
      <PromoVideo />
    </nav>
  );
}
