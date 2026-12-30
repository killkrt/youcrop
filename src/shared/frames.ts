import type { Media } from './project.ts';

/**
 * How times relate to frames. Everything the user marks is a frame number,
 * counted from 0; seconds are only for showing and for talking to a player or
 * to ffmpeg. Frame `n` is on screen from `timeOf(n)` until `timeOf(n + 1)`.
 *
 * The grid is even: it comes from the measured average frame rate. In a Source
 * whose frame rate varies, a grid frame may not match one picture, but the
 * times stay exact: what is kept is decided by `timeOf`, for everyone.
 */
export type FrameGrid = Pick<Media, 'duration' | 'frameRate'>;

/** In frames. Absorbs the rounding of measured durations and of players' clocks. */
const TOLERANCE = 0.001;

/**
 * The frames that fit in the Source: they go from 0 to `frameCount - 1`. When
 * the sound outlasts the pictures, the last ones show the last picture.
 */
export function frameCount({ duration, frameRate }: FrameGrid): number {
  return Math.max(1, Math.floor(duration * frameRate + TOLERANCE));
}

/** When a frame starts, in seconds. For `frameCount`, the end of the last frame. */
export function timeOf({ frameRate }: FrameGrid, frame: number): number {
  return frame / frameRate;
}

/**
 * The time to seek to in order to see a frame: its middle, because at its very
 * start a player's rounding may show the frame before.
 */
export function frameMiddle({ frameRate }: FrameGrid, frame: number): number {
  return (frame + 0.5) / frameRate;
}

/** The frame on screen at a time in seconds. Always one of the Source's. */
export function frameAt(grid: FrameGrid, seconds: number): number {
  const frame = Math.floor(seconds * grid.frameRate + TOLERANCE);
  return Math.min(Math.max(frame, 0), frameCount(grid) - 1);
}

/**
 * The frame that starts nearest to a time in seconds: what a time written by
 * hand means. It can be any number, also outside the Source; `frameCount` is
 * the end of the last frame.
 */
export function nearestFrameStart({ frameRate }: FrameGrid, seconds: number): number {
  return Math.round(seconds * frameRate);
}
