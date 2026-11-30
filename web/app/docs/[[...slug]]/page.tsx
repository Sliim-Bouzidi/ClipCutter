import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createRelativeLink } from "fumadocs-ui/mdx";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { DocsToc } from "@/components/docs/DocsToc";
import { getMDXComponents } from "@/components/docs-mdx";
import { docLinks, source } from "@/lib/source";

export default async function Page({ params }: PageProps<"/docs/[[...slug]]">) {
  const page = source.getPage((await params).slug);
  if (!page) notFound();
  const MDX = page.data.body;
  const links = docLinks();
  const i = links.findIndex((l) => l.url === page.url);
  const prev = links[i - 1];
  const next = links[i + 1];

  return (
    <div className="flex gap-12">
      <article className="min-w-0 max-w-3xl flex-1 py-6 md:py-10 md:pl-8 lg:pl-12">
        <h1 className="text-3xl font-semibold tracking-tight text-white sm:text-4xl">{page.data.title}</h1>
        {page.data.description && <p className="mt-3 text-base text-zinc-400">{page.data.description}</p>}
        <div className="docs-prose prose mt-10 max-w-none">
          <MDX components={getMDXComponents({ a: createRelativeLink(source, page) })} />
        </div>
        <nav className="mt-16 flex items-center justify-between gap-4 border-t border-white/5 pt-6 text-sm">
          {prev ? (
            <Link href={prev.url} className="btn-ghost inline-flex items-center gap-2">
              <ArrowLeft className="size-4" /> {prev.title}
            </Link>
          ) : <span />}
          {next && (
            <Link href={next.url} className="btn-ghost inline-flex items-center gap-2">
              {next.title} <ArrowRight className="size-4" />
            </Link>
          )}
        </nav>
      </article>
      <aside className="sticky top-16 hidden h-[calc(100dvh-4rem)] w-56 shrink-0 overflow-y-auto py-10 xl:block">
        <DocsToc toc={page.data.toc} />
      </aside>
    </div>
  );
}

export function generateStaticParams() {
  return source.generateParams();
}

export async function generateMetadata({ params }: PageProps<"/docs/[[...slug]]">): Promise<Metadata> {
  const page = source.getPage((await params).slug);
  if (!page) notFound();
  return {
    title: page.data.title,
    description: page.data.description,
    alternates: { canonical: page.url },
  };
}
