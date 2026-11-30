"use client";

import { AnchorProvider, TOCItem, type TOCItemType } from "fumadocs-core/toc";

// Right column: the page's headings; the one being read turns white.
export function DocsToc({ toc }: { toc: TOCItemType[] }) {
  if (toc.length === 0) return null;
  return (
    <AnchorProvider toc={toc} single>
      <p className="mb-3 text-xs font-medium text-zinc-500">On This Page</p>
      <ul className="space-y-2.5 text-[13px]">
        {toc.map((item) => (
          <li key={item.url} style={{ paddingLeft: Math.max(0, item.depth - 2) * 12 }}>
            <TOCItem
              href={item.url}
              className="block text-zinc-400 transition-colors hover:text-white data-[active=true]:text-white"
            >
              {item.title}
            </TOCItem>
          </li>
        ))}
      </ul>
    </AnchorProvider>
  );
}
