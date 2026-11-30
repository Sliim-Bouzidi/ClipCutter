import Link from "next/link";
import { RootProvider } from "fumadocs-ui/provider/next";
import { DocsSidebar, DocsTabs } from "@/components/docs/DocsSidebar";
import { Logo } from "@/components/Logo";
import { SiteNav } from "@/components/SiteNav";
import { docLinks } from "@/lib/source";
import "./docs.css";

// Docs shell: the site's header across the top, pages on the left, the page's headings on the right
// (in page.tsx). Fumadocs renders the content (MDX, code blocks, tabs); dark only, no search.
export default function Layout({ children }: LayoutProps<"/docs">) {
  const links = docLinks();
  return (
    <RootProvider theme={{ enabled: false }} search={{ enabled: false }}>
      <header className="sticky top-0 z-40 border-b border-white/5 bg-background/80 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-screen-2xl items-center justify-between px-4 md:px-6">
          <Link href="/" aria-label="Clip Cutter home">
            <Logo />
          </Link>
          <SiteNav />
        </div>
      </header>
      <div className="mx-auto flex w-full max-w-screen-2xl flex-1 px-4 md:px-6">
        <aside className="sticky top-16 hidden h-[calc(100dvh-4rem)] w-60 shrink-0 overflow-y-auto py-10 pr-6 md:block">
          <DocsSidebar links={links} />
        </aside>
        <div className="min-w-0 flex-1">
          <DocsTabs links={links} />
          {children}
        </div>
      </div>
    </RootProvider>
  );
}
