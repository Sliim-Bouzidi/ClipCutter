/** @jsxImportSource react */

'use client';

import { ButtonTooltip } from '@/components/videojs/ui/button-tooltip';
import { MuteButton } from '@/components/videojs/ui/mute-button';
import { VolumeSlider } from '@/components/videojs/ui/volume-slider';
import { cn } from '@/lib/resolve-class-name';

/**
 * Speaker button with the volume slider sliding out right beside it (YouTube-style).
 *
 * It replaces the hover popover, whose popup could open away from the button: moving the mouse to it
 * left the hover area and it closed. Here the slider lives in the same box as the button, so hovering
 * either keeps it open; it also stays open while dragging or while it has keyboard focus. Phones have
 * no hover and use the device's buttons: there the speaker button only mutes.
 */
export function VolumeInline({ className }: { className?: string }) {
  return (
    <div className={cn('group/volume flex items-center', className)}>
      <ButtonTooltip side="top">
        <MuteButton />
      </ButtonTooltip>
      <div
        className={cn(
          'flex w-0 items-center overflow-hidden opacity-0 transition-[width,opacity] duration-200 ease-out',
          'pointer-coarse:hidden',
          'group-hover/volume:w-24 group-hover/volume:opacity-100',
          'group-focus-within/volume:w-24 group-focus-within/volume:opacity-100',
          'has-data-dragging:w-24 has-data-dragging:opacity-100'
        )}
      >
        <VolumeSlider orientation="horizontal" className="mx-2 min-w-0!" />
      </div>
    </div>
  );
}
