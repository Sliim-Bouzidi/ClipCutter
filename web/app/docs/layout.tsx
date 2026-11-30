import { DocsLayout } from "fumadocs-ui/layouts/docs";
import { RootProvider } from "fumadocs-ui/provider/next";
import { Logo } from "@/components/Logo";
import { source } from "@/lib/source";
import "./docs.css";

// Docs: Fumadocs, dark only (the site has no light theme), no search (a handful of pages).
export default function Layout({ children }: LayoutProps<"/docs">) {
  return (
    <RootProvider theme={{ enabled: false }} search={{ enabled: false }}>
      <DocsLayout
        tree={source.getPageTree()}
        nav={{ title: <Logo />, url: "/" }}
        links={[{ text: "Open Clip Cutter", url: "/", active: "none" }]}
      >
        {children}
      </DocsLayout>
    </RootProvider>
  );
}
