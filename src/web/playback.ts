import { useSyncExternalStore } from 'react';
import { type FrameGrid, frameAt, frameCount, frameMiddle } from '../shared/frames.ts';

/**
 * The player as the rest of the page sees it: a playhead on a frame, that can
 * be moved. Everything that reads or moves the playhead goes through here, so
 * that the frame the user sees is the frame that gets marked.
 */
export class Playback {
  readonly #grid: FrameGrid;
  readonly #listeners = new Set<() => void>();
  #video: HTMLVideoElement | null = null;
  /** The frame to go to as soon as the player ends the seek it is busy with. */
  #next: number | null = null;

  constructor(grid: FrameGrid) {
    this.#grid = grid;
  }

  /** The player's element, for playing and pausing. To seek, use `seek`. */
  get video(): HTMLVideoElement | null {
    return this.#video;
  }

  /** The frame on screen now, or the one that is about to be. */
  get frame(): number {
    return this.#next ?? frameAt(this.#grid, this.#video?.currentTime ?? 0);
  }

  /**
   * Shows a frame. A new seek makes a player abandon the one it is busy with, so
   * many in a row, as in a drag, would show nothing until the last: each waits
   * for the one before, and only the latest of those waiting is done.
   */
  seek(frame: number): void {
    if (this.#video === null) return;
    if (this.#video.seeking) this.#next = frame;
    else this.#video.currentTime = frameMiddle(this.#grid, frame);
    this.#notify();
  }

  /** Goes some frames forward, or back if negative, and stays there. */
  step(frames: number): void {
    this.#video?.pause();
    this.seek(Math.min(Math.max(this.frame + frames, 0), frameCount(this.#grid) - 1));
  }

  /** Plays, or pauses when it is playing. */
  togglePlay(): void {
    if (this.#video === null) return;
    // A Source that cannot be played is told by the player.
    if (this.#video.paused) this.#video.play().catch(() => {});
    else this.#video.pause();
  }

  /**
   * Calls back whenever the playhead may have moved: while playing, at every
   * repaint of the page (a few times per second when it is in the background).
   */
  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  };

  /** The `ref` of the `<video>` element. */
  readonly attach = (video: HTMLVideoElement): (() => void) => {
    this.#video = video;
    const off = new AbortController();
    const on = (event: string, listener: () => void) =>
      video.addEventListener(event, listener, { signal: off.signal });

    for (const event of ['loadedmetadata', 'timeupdate', 'seeking', 'seeked']) {
      on(event, this.#notify);
    }

    on('seeked', () => {
      if (this.#next === null) return;
      const time = frameMiddle(this.#grid, this.#next);
      this.#next = null;
      if (video.currentTime !== time) video.currentTime = time;
      this.#notify();
    });

    let repaint = 0;
    const follow = () => {
      this.#notify();
      repaint = requestAnimationFrame(follow);
    };
    on('play', () => {
      cancelAnimationFrame(repaint);
      follow();
    });
    on('pause', () => {
      cancelAnimationFrame(repaint);
      // A player's clock may stop a little ahead of the picture: bring them together.
      // At the end leave it alone, or pressing play would not start over.
      if (!video.ended) this.seek(this.frame);
      this.#notify();
    });

    return () => {
      off.abort();
      cancelAnimationFrame(repaint);
      this.#video = null;
      this.#next = null;
    };
  };

  readonly #notify = () => {
    for (const listener of this.#listeners) listener();
  };
}

/** The frame on screen, followed as it changes. */
export function usePlayhead(playback: Playback): number {
  return useSyncExternalStore(playback.subscribe, () => playback.frame);
}
