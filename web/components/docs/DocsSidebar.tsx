"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { DocLink } from "@/lib/source";

function useActive() {
  const path = usePathname();
  return (url: string) => path === url || path === `${url}/`;
}

// Left column on wide screens: a plain list, the current page on a grey pill.
export function DocsSidebar({ links }: { links: DocLink[] }) {
  const isActive = useActive();
  return (
    <nav aria-label="Docs">
      <p className="mb-3 px-3 text-xs font-medium text-zinc-500">Sections</p>
      <ul className="space-y-0.5">
        {links.map((l) => (
          <li key={l.url}>
            <Link
              href={l.url}
              aria-current={isActive(l.url) ? "page" : undefined}
              className="block rounded-lg px-3 py-1.5 text-sm font-medium text-zinc-400 transition-colors hover:text-white aria-[current=page]:bg-white/[0.08] aria-[current=page]:text-white"
            >
              {l.title}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

// Phones and tablets: the same pages as a row of pills under the header.
export function DocsTabs({ links }: { links: DocLink[] }) {
  const isActive = useActive();
  return (
    <nav aria-label="Docs" className="-mx-4 flex gap-1 overflow-x-auto px-4 py-3 md:hidden">
      {links.map((l) => (
        <Link
          key={l.url}
          href={l.url}
          aria-current={isActive(l.url) ? "page" : undefined}
          className="shrink-0 rounded-lg px-3 py-1.5 text-sm font-medium text-zinc-400 transition-colors hover:text-white aria-[current=page]:bg-white/[0.08] aria-[current=page]:text-white"
        >
          {l.title}
        </Link>
      ))}
    </nav>
  );
}
