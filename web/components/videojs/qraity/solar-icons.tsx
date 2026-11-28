/** @jsxImportSource react */
import * as React from 'react';

import { SOLAR_BROKEN, type SolarName } from '@/components/solar/data';

/*
 * The video player's control icons in Solar's Broken style (Sliim's choice, November 2026),
 * under the names the player's files used from '@videojs/react/icons/neutral', so each file only changes where it
 * imports from. The loading spinner stays Video.js's own. Drawings: scripts/solar-icons.mjs (CC BY 4.0, credited
 * on the legal page).
 */
function icon(name: SolarName, displayName: string) {
  const Icon = React.forwardRef<SVGSVGElement, Omit<React.SVGProps<SVGSVGElement>, 'ref'> & { size?: number | string }>(
    function Icon({ size = 18, ...props }, ref) {
      return (
        <svg
          ref={ref}
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          strokeWidth={1.5}
          aria-hidden="true"
          focusable="false"
          {...props}
          dangerouslySetInnerHTML={{ __html: SOLAR_BROKEN[name] }}
        />
      );
    },
  );
  Icon.displayName = displayName;
  return Icon;
}

export const PlayIcon = icon('Play', 'PlayIcon');
export const PauseIcon = icon('Pause', 'PauseIcon');
export const RestartIcon = icon('Restart', 'RestartIcon');
export const VolumeHighIcon = icon('VolumeHigh', 'VolumeHighIcon');
export const VolumeLowIcon = icon('VolumeLow', 'VolumeLowIcon');
export const VolumeOffIcon = icon('VolumeOff', 'VolumeOffIcon');
export const FullscreenEnterIcon = icon('FullscreenEnter', 'FullscreenEnterIcon');
export const FullscreenExitIcon = icon('FullscreenExit', 'FullscreenExitIcon');
export const PipEnterIcon = icon('PipEnter', 'PipEnterIcon');
export const PipExitIcon = icon('PipExit', 'PipExitIcon');
export const QualityIcon = icon('Quality', 'QualityIcon');
export const SpeedIcon = icon('Speed', 'SpeedIcon');
export const GearIcon = icon('Settings', 'GearIcon');
export const CaptionsOnIcon = icon('CaptionsOn', 'CaptionsOnIcon');
export const CaptionsOffIcon = icon('CaptionsOff', 'CaptionsOffIcon');
export const CheckIcon = icon('Check', 'CheckIcon');
/** Qraity's extras (qraity/extras.tsx): download, keyboard shortcuts, theater mode. */
export const DownloadIcon = icon('Download', 'DownloadIcon');
export const KeyboardIcon = icon('Keyboard', 'KeyboardIcon');
export const TheaterIcon = icon('TheaterEnter', 'TheaterIcon');
export const TheaterExitIcon = icon('TheaterExit', 'TheaterExitIcon');
/** Points right, as Video.js's: the seek indicator mirrors it for going back. */
export const ChevronIcon = icon('ChevronRight', 'ChevronIcon');
