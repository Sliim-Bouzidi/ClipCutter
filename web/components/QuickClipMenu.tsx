"use client";

import { DropdownMenu } from "radix-ui";
import { ChevronDownIcon } from "lucide-react";

const OPTIONS = [
  [30, "30 s"],
  [60, "1 min"],
  [120, "2 min"],
] as const;

/**
 * "Clip last" dropdown next to Preview clip, for live streams: one pick cuts the last N seconds straight away.
 * The server resolves "last" from the live edge when the job runs. `maxSeconds` (YouTube live) disables
 * options longer than what YouTube still lets us reach.
 */
export default function QuickClipMenu({ onPick, disabled, maxSeconds }: {
  onPick: (seconds: number, label: string) => void;
  disabled?: boolean;
  maxSeconds?: number | null;
}) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild disabled={disabled}>
        <button type="button" className="btn-chip inline-flex items-center gap-1 disabled:cursor-not-allowed disabled:opacity-40"
          title="Cut the last few seconds of the stream right away">
          Clip last
          <ChevronDownIcon className="size-3.5 text-zinc-400" aria-hidden />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="start" sideOffset={6} collisionPadding={12}
          className="z-50 min-w-44 rounded-lg border border-white/10 bg-zinc-900/95 p-1 text-sm text-zinc-100 shadow-xl shadow-black/40 backdrop-blur">
          <DropdownMenu.Label className="px-2 py-1.5 text-xs text-zinc-500">Cut right away</DropdownMenu.Label>
          {OPTIONS.map(([seconds, label]) => {
            const tooLong = maxSeconds != null && seconds > maxSeconds + 5;
            return (
              <DropdownMenu.Item key={seconds} disabled={tooLong} onSelect={() => onPick(seconds, label)}
                className="flex cursor-default items-center justify-between gap-4 rounded-md px-2 py-1.5 font-mono outline-none select-none focus:bg-brand/15 focus:text-brand-light data-[disabled]:pointer-events-none data-[disabled]:opacity-40">
                Last {label}
                {tooLong && <span className="font-sans text-[11px] text-zinc-500">not reachable</span>}
              </DropdownMenu.Item>
            );
          })}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
