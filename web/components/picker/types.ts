/**
 * What the clip picker needs from a video player. Times are always in the clip clock, the one the server cuts
 * with; each player converts if its own clock differs (a live YouTube player does).
 */
export type PickerPlayer = {
  /** Show this moment; then keep playing (`play`) or stay paused on that frame. */
  seek(t: number, play: boolean): void;
  play(): void;
  pause(): void;
  /** The moment shown now, or null while the player can't tell yet. */
  time(): number | null;
  playing(): boolean;
  /** How long the video is as far as the player knows (grows for a live replay), or null. */
  duration(): number | null;
};

/** Calls every player component gets. */
export type PlayerEvents = {
  onReady: (player: PickerPlayer) => void;
  /** The video can't be played here (embedding turned off, stream refused...): the picker closes. */
  onUnavailable: (reason: string) => void;
};
