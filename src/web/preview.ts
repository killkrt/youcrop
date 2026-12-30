import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import type { Segment } from '../shared/segments.ts';
import type { Playback } from './playback.ts';

/**
 * How long before the end of a Segment to leave it: about two repaints. Later,
 * the first frame outside would stay on screen for as long as the skip takes,
 * and the join would look wrong. This way the last frame inside does.
 */
const EARLY_SECONDS = 0.03;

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
  /** Undoes `#cover`, while the player is covered. */
  #uncover: (() => void) | null = null;
  /** Where the last seek went, in seconds. */
  #landed: number | null = null;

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

  /** Takes the Segments as they are now, at once. A Preview left with none ends. */
  setSegments(segments: readonly Segment[]): void {
    this.#segments = segments;
    if (!this.on) return;
    if (segments.length === 0) this.stop();
    else this.#follow();
  }

  /** Plays from the first Segment. */
  readonly start = (): void => {
    const { video } = this.#playback;
    const first = this.#segments[0];
    if (this.on || video === null || first === undefined) return;

    this.#off = new AbortController();
    const { signal } = this.#off;
    signal.addEventListener('abort', this.#playback.subscribe(this.#follow));
    const onSeek = () => {
      this.#reached = this.#playback.frame;
      this.#landed = video.currentTime;
    };
    video.addEventListener('seeking', onSeek, { signal });
    video.addEventListener('seeked', this.#endCover, { signal });
    signal.addEventListener('abort', this.#endCover);
    const onDraw = (frame: number) => {
      const kept = this.#segments.some(({ start, end }) => start <= frame && frame < end);
      if (video.seeking && !video.paused && !kept) this.#cover(video);
    };
    signal.addEventListener('abort', this.#playback.onDraw(onDraw));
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
    const { video } = this.#playback;
    // Paused, the user may look anywhere. The end of the Source has its own event.
    if (video === null || video.paused || video.seeking || video.ended) return;
    // Until it moves again the player may not have drawn the frame it went to,
    // which can be all there is of a very short Segment.
    const early = video.currentTime === this.#landed ? 0 : EARLY_SECONDS;
    this.#playedTo(this.#playback.frameIn(early));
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

  /**
   * Makes the player black and silent until its seek ends. For a player that
   * goes on outside the Segments while it waits for the Source, as WebKit's
   * does. It is not paused, so what the user does meanwhile works as always.
   */
  #cover(video: HTMLVideoElement): void {
    if (this.#uncover !== null) return;
    const { muted } = video;
    video.muted = true;
    video.style.filter = 'brightness(0)';
    this.#uncover = () => {
      // Unless the user has turned the sound on in the meantime.
      if (video.muted) video.muted = muted;
      video.style.filter = '';
    };
  }

  readonly #endCover = () => {
    this.#uncover?.();
    this.#uncover = null;
  };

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
