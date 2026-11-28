'use client';

/**
 * Qraity's additions to the copied Video.js Neutral skin (components/videojs, from its shadcn registry):
 * the quality of our own MP4 copies, loop, the shortcuts panel, download, a floating window that keeps
 * the viewer's name, theater mode, and full screen that never hands an iPhone the bare video. They
 * reuse the skin's own classes and parts, so they look like the rest of it. The page around the
 * player (components/video/videojs-player.tsx) fills `QraityPlayerContext`.
 */
import { Menu } from '@videojs/react';
import {
  CheckIcon as CheckIconPrimitive,
  FullscreenEnterIcon,
  FullscreenExitIcon,
  PipEnterIcon,
  PipExitIcon,
  QualityIcon,
  RestartIcon,
} from '@/components/videojs/qraity/solar-icons';
import * as React from 'react';

import { Button } from '@/components/videojs/ui/button';
import { ButtonTooltip } from '@/components/videojs/ui/button-tooltip';
import { MenuChevron } from '@/components/videojs/ui/menu-chevron';
import { RadioItem } from '@/components/videojs/ui/radio-item';
import { DownloadIcon, KeyboardIcon, TheaterExitIcon, TheaterIcon } from '@/components/videojs/qraity/solar-icons';
import { cn } from '@/lib/resolve-class-name';

export interface QraityPlayerExtras {
  /** French or Arabic labels of what Video.js does not translate itself (dict.catalog.player). */
  labels: {
    quality: string;
    auto: string;
    autoNow: string;
    loop: string;
    shortcuts: string;
    download: string;
    pip: string;
    pipBack: string;
    theater: string;
    theaterExit: string;
    fullscreen: string;
    fullscreenExit: string;
  };
  /** Heights the viewer can pick (main file first); fewer than two: no quality row. */
  heights: number[];
  quality: 'auto' | number;
  level: number | null;
  chooseQuality: (q: 'auto' | number) => void;
  loop: boolean;
  setLoop: (on: boolean) => void;
  openShortcuts: () => void;
  downloadHref?: string;
  canPip: boolean;
  inPip: boolean;
  togglePip: () => void;
  theater?: boolean;
  onTheater?: () => void;
  /** No element full screen here (an iPhone): the player covers the page instead. */
  coverFull: boolean;
  covering: boolean;
  toggleCover: () => void;
}

export const QraityPlayerContext = React.createContext<QraityPlayerExtras | null>(null);
const useExtras = () => React.useContext(QraityPlayerContext);

/** The classes of the skin's menu rows (playback-rate-submenu.tsx), shared by our rows. */
const ROW = cn(
  'relative flex cursor-pointer select-none items-center gap-1.5 rounded-media-menu-item px-2 py-1.5 text-start whitespace-nowrap',
  'focus-ring-media',
  'media-highlighted:highlight-media',
  'focus-visible:outline-media-ring focus-visible:outline-offset-2',
  'text-shadow-media',
  'transition-[background-color,color] duration-media-fast ease-in-out',
  'media-anchored:duration-media-instant media-anchored:media-highlighted:duration-media-slow',
);
const ROW_ICON = 'shrink-0 drop-shadow-media-icon text-media-muted-foreground size-media-icon';

/** The submenu's own content box, as the skin writes it. */
const SUBMENU = cn(
  '[anchor-scope:--media-menu-item-highlight-anchor]',
  'media-anchored:before:anchor-media-highlight',
  'media-transitioning:before:hidden',
  'media-transitioning:[&_*]:before:hidden',
  'media-anchored:has-data-[highlighted=]:before:duration-0',
  'not-data-submenu:flex not-data-submenu:flex-col not-data-submenu:gap-0.5',
  'data-submenu:media-transitioning:pointer-events-none data-submenu:media-transitioning:overflow-hidden',
  'data-submenu:media-transitioning:blur-media-hidden',
  'absolute overflow-auto overscroll-none outline-hidden',
  'transition-[translate,filter] duration-media-menu ease-out',
  'data-submenu:inset-x-0 data-submenu:top-0 data-submenu:z-10 data-submenu:max-h-[inherit] data-submenu:p-1',
  'data-submenu:media-transitioning:translate-x-full data-submenu:media-transitioning:rtl:-translate-x-full',
);

/** Quality: Auto and each height of our copies, like the skin's speed submenu. */
export function QualitySubmenu() {
  const x = useExtras();
  if (!x || x.heights.length < 2) return null;
  const label = (q: 'auto' | number) => (q === 'auto' ? x.labels.auto : `${q}p`);
  const value = x.quality === 'auto' ? x.labels.autoNow.replace('{q}', `${x.level ?? ''}p`) : label(x.quality);
  return (
    <Menu.Root>
      <Menu.Trigger className={cn('group/menu-trigger-item', ROW, 'justify-between tabular-nums text-inherit')}>
        <QualityIcon className={cn(ROW_ICON, 'group-media-highlighted/menu-trigger-item:text-inherit')} />
        <span>{x.labels.quality}</span>
        <span className="ms-auto inline-flex min-w-0 items-center gap-1 ps-2">
          <span className="max-w-32 truncate opacity-65">{value}</span>
          <MenuChevron />
        </span>
      </Menu.Trigger>
      <Menu.Content className={SUBMENU}>
        <Menu.Item className={cn('group/menu-back-item', ROW, 'mb-0.5 w-full')}>
          <MenuChevron back />
          <span>{x.labels.quality}</span>
        </Menu.Item>
        <Menu.Separator className="my-1 block border-b border-media-border media-high-contrast:border-media-foreground/25" />
        <Menu.RadioGroup
          value={String(x.quality)}
          onValueChange={(v) => x.chooseQuality(v === 'auto' ? 'auto' : Number(v))}
          className="flex flex-col gap-0.5"
        >
          {(['auto', ...x.heights] as ('auto' | number)[]).map((q) => (
            <RadioItem key={q} value={String(q)}>
              <span>
                {label(q)}
                {q !== 'auto' && q >= 720 ? <sup className="ms-0.5 text-[0.65em] font-semibold opacity-65">HD</sup> : null}
              </span>
            </RadioItem>
          ))}
        </Menu.RadioGroup>
      </Menu.Content>
    </Menu.Root>
  );
}

/** Loop on or off, a row with the skin's check. */
export function LoopItem() {
  const x = useExtras();
  if (!x) return null;
  return (
    <Menu.CheckboxItem
      checked={x.loop}
      onCheckedChange={x.setLoop}
      className={cn('group/menu-check-item', ROW, 'justify-between text-inherit')}
    >
      <RestartIcon className={cn(ROW_ICON, 'group-media-highlighted/menu-check-item:text-inherit')} />
      <span>{x.labels.loop}</span>
      <CheckIconPrimitive
        className={cn(ROW_ICON, 'ms-auto -me-1 opacity-0 group-aria-checked/menu-check-item:opacity-100')}
      />
    </Menu.CheckboxItem>
  );
}

/** Opens the shortcuts panel. */
export function ShortcutsItem() {
  const x = useExtras();
  if (!x) return null;
  return (
    <Menu.Item onSelect={x.openShortcuts} className={cn('group/menu-key-item', ROW, 'text-inherit')}>
      <KeyboardIcon size={18} className={cn(ROW_ICON, 'group-media-highlighted/menu-key-item:text-inherit')} />
      <span>{x.labels.shortcuts}</span>
    </Menu.Item>
  );
}

const ICON = 'col-start-1 row-start-1 size-media-icon drop-shadow-media-icon [text-shadow:inherit]';

/** The bar's extra buttons, after settings: download, floating window, theater. */
export function ExtraButtons() {
  const x = useExtras();
  if (!x) return null;
  return (
    <>
      {x.downloadHref ? (
        <ButtonTooltip side="top" label={x.labels.download}>
          <Button aria-label={x.labels.download} onClick={() => window.location.assign(x.downloadHref!)}>
            <DownloadIcon className={ICON} />
          </Button>
        </ButtonTooltip>
      ) : null}
      {x.canPip ? (
        <ButtonTooltip side="top" label={x.inPip ? x.labels.pipBack : x.labels.pip}>
          <Button aria-label={x.inPip ? x.labels.pipBack : x.labels.pip} onClick={x.togglePip} className="media-max-2xs:hidden">
            {x.inPip ? <PipExitIcon className={ICON} /> : <PipEnterIcon className={ICON} />}
          </Button>
        </ButtonTooltip>
      ) : null}
      {x.onTheater && !x.inPip ? (
        <ButtonTooltip side="top" label={x.theater ? x.labels.theaterExit : x.labels.theater}>
          <Button aria-label={x.theater ? x.labels.theaterExit : x.labels.theater} onClick={x.onTheater} className="media-max-sm:hidden">
            {x.theater ? <TheaterExitIcon className={ICON} /> : <TheaterIcon className={ICON} />}
          </Button>
        </ButtonTooltip>
      ) : null}
    </>
  );
}

/** Full screen where the browser can put the whole box there; otherwise the box covers the page. */
export function CoverFullscreenButton() {
  const x = useExtras();
  if (!x?.coverFull || x.inPip) return null;
  const label = x.covering ? x.labels.fullscreenExit : x.labels.fullscreen;
  return (
    <ButtonTooltip side="top" label={label}>
      <Button aria-label={label} onClick={x.toggleCover}>
        {x.covering ? <FullscreenExitIcon className={ICON} /> : <FullscreenEnterIcon className={ICON} />}
      </Button>
    </ButtonTooltip>
  );
}

/** Whether the skin's own full screen button may show (not on an iPhone, not in the floating window). */
export function useNativeFullscreen() {
  const x = useExtras();
  return !x || (!x.coverFull && !x.inPip);
}

