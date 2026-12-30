import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import type { Segment } from '../shared/segments.ts';
import type { Playback } from './playback.ts';

/**
 * Plays only the Segments. While a Preview is on, whatever would play outside
 * them is skipped: that is all it does, so the user can pause, seek and edit as
 * usual. It always follows the latest Segments.
 */
export class Preview {
  readonly #playback: Playback;
  readonly #listeners = new Set<() => void>();
  #segments: readonly Segment[] = [];
  /** Ends the Preview that is on. */
  #off: AbortController | null = null;
  /**
   * The last frame known to be reached, by playing or by a seek. What comes
   * next is decided from here and not from the playhead alone, which may have
   * run past a whole Segment since the last look at it.
   */
  #reached = 0;

  constructor(playback: Playback) {
    this.#playback = playback;
  }

  get on(): boolean {
    return this.#off !== null;
  }

  /** Calls back when `on` changes. */
  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  };

  /** Takes the Segments as they are now. A Preview left with none ends. */
  setSegments(segments: readonly Segment[]): void {
    this.#segments = segments;
    if (segments.length === 0 && this.on) this.stop();
  }

  /** Plays from the first Segment. */
  readonly start = (): void => {
    const { video } = this.#playback;
    const first = this.#segments[0];
    if (this.on || video === null || first === undefined) return;

    this.#off = new AbortController();
    const { signal } = this.#off;
    signal.addEventListener('abort', this.#playback.subscribe(this.#follow));
    video.addEventListener('seeking', () => (this.#reached = this.#playback.frame), { signal });
    video.addEventListener('ended', () => this.#playedTo(Infinity), { signal });

    this.#playFrom(first.start);
    this.#notify();
  };

  /** Leaves the Preview and pauses the player where it is. */
  readonly stop = (): void => {
    if (this.#off === null) return;
    this.#off.abort();
    this.#off = null;
    this.#playback.video?.pause();
    this.#notify();
  };

  readonly #follow = () => {
    const { video, frame } = this.#playback;
    // Paused, the user may look anywhere. The end of the Source has its own event.
    if (video === null || video.paused || video.seeking || video.ended) return;
    this.#playedTo(frame);
  };

  /** Goes on, skips to the next Segment, or ends, now that the player got to a frame. */
  #playedTo(frame: number): void {
    const end = keptUntil(this.#segments, this.#reached);
    if (frame < end) {
      this.#reached = frame;
      return;
    }
    const next = this.#segments.find(({ start }) => start >= end);
    if (next !== undefined) {
      this.#playFrom(next.start);
      return;
    }
    this.stop();
    const last = this.#segments.at(-1);
    if (last !== undefined && this.#playback.frame !== last.end - 1) {
      this.#playback.seek(last.end - 1);
    }
  }

  #playFrom(frame: number): void {
    this.#reached = frame;
    this.#playback.seek(frame);
    const { video } = this.#playback;
    // Refused when the Source cannot be played, which the player tells by itself.
    if (video?.paused) video.play().catch(() => {});
  }

  #notify(): void {
    for (const listener of this.#listeners) listener();
  }
}

/** Where playing from a frame must stop. Segments that touch play as one. */
function keptUntil(segments: readonly Segment[], frame: number): number {
  let end = frame;
  for (const segment of segments) {
    if (segment.start <= end && segment.end > end) end = segment.end;
  }
  return end;
}

export interface PreviewState {
  on: boolean;
  start(): void;
  stop(): void;
}

/** The Preview of the Segments on the page. */
export function usePreview(playback: Playback, segments: readonly Segment[]): PreviewState {
  const [preview] = useState(() => new Preview(playback));
  const on = useSyncExternalStore(preview.subscribe, () => preview.on);
  useLayoutEffect(() => preview.setSegments(segments), [preview, segments]);
  useEffect(() => preview.stop, [preview]);
  return { on, start: preview.start, stop: preview.stop };
}
