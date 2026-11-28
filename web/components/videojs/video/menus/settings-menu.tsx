/** @jsxImportSource react */

import type { ComponentProps } from 'react';

import { LoopItem, QualitySubmenu, ShortcutsItem } from '@/components/videojs/qraity/extras';
import { PlaybackRateSubmenu } from '@/components/videojs/ui/playback-rate-submenu';
import { SettingsMenu } from '@/components/videojs/ui/settings-menu';

export type VideoSettingsMenuProps = Omit<NonNullable<ComponentProps<typeof SettingsMenu>>, 'children'>;

export function VideoSettingsMenu(props: VideoSettingsMenuProps = {}) {
  return (
    <SettingsMenu {...props}>
      {/* Qraity: our MP4 copies' quality, then speed, loop and the keys (no subtitles or audio tracks). */}
      <QualitySubmenu />
      <PlaybackRateSubmenu />
      <LoopItem />
      <ShortcutsItem />
    </SettingsMenu>
  );
}
