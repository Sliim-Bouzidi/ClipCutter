"use client";

import { useEffect, useState } from "react";

const MINE = process.env.NEXT_PUBLIC_BUILD_ID || "dev";

async function buildOf(path: string): Promise<string | null> {
  try {
    const r = await fetch(path, { cache: "no-store" });
    if (!r.ok) return null;
    const { build } = await r.json();
    return typeof build === "string" && build ? build : null;
  } catch {
    return null; // offline or restarting: try again later
  }
}

/** Checks every minute and on tab focus. Tells a tab left open across a deploy that it runs old code, instead of failing in odd ways.
 *  Watches the website's build and the API's: a deploy that only changes the API leaves the website as it was. */
export default function UpdateBanner() {
  const [stale, setStale] = useState(false);
  useEffect(() => {
    let alive = true;
    let apiAtLoad: string | null = null; // the API build this tab first saw
    const check = async () => {
      const [web, apiBuild] = await Promise.all([buildOf("/version"), buildOf("/api/version")]);
      if (!alive) return;
      if (apiBuild && !apiAtLoad) apiAtLoad = apiBuild;
      if ((web && web !== MINE) || (apiBuild && apiBuild !== apiAtLoad)) setStale(true);
    };
    check();
    const id = setInterval(check, 60_000);
    const onFocus = () => document.visibilityState === "visible" && check();
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      alive = false;
      clearInterval(id);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, []);
  if (!stale) return null;
  return (
    <div role="status" className="fixed inset-x-0 bottom-4 z-[80] flex justify-center px-4">
      <div className="flex items-center gap-3 rounded-xl border border-brand/40 bg-zinc-900 px-4 py-3 text-sm shadow-2xl">
        <span>Clip Cutter was updated. Reload to get the new version.</span>
        <button type="button" className="btn-primary py-1.5" onClick={() => window.location.reload()}>
          Reload
        </button>
      </div>
    </div>
  );
}
