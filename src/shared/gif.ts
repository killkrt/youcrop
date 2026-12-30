import type { GifSize } from './exports.ts';
import type { Media } from './project.ts';

/** In pixels. A smaller Source keeps its own width: enlarging would only make a heavier file. */
export const GIF_WIDTHS: Record<GifSize, number> = { small: 320, medium: 480, large: 640 };

/** Smooth enough, and still a file of a size that can be shared. */
const GIF_FRAME_RATE = 15;

/**
 * A GIF takes one frame every this many of the Segments. Always the same step,
 * so that movement is even: its frame rate is the nearest to 15 that allows it.
 */
export function gifFrameStep(frameRate: number): number {
  return Math.max(1, Math.round(frameRate / GIF_FRAME_RATE));
}

/** Above this many seconds, the user is warned before making a GIF. */
export const LONG_GIF_SECONDS = 30;

/** Pixels of a GIF of this size, made from a Source of these measures. */
export function gifWidth(size: GifSize, source: Pick<Media, 'width'>): number {
  return Math.min(GIF_WIDTHS[size], source.width);
}

/**
 * Bytes that a pixel takes in each frame, in the middle of what was measured
 * at 480 pixels: 0.67 for a shaky film with grain, 0.6 for an action film,
 * 0.25 for an interview, 0.22 for a cartoon, 0.03 for a recording of a screen.
 */
const BYTES_PER_PIXEL = 0.4;

/**
 * A rough guess of the size in bytes of a GIF with this many frames of the
 * Source. Only the pictures decide the real one, which nobody knows before.
 */
export function guessGifBytes(size: GifSize, source: Media, frames: number): number {
  const width = gifWidth(size, source);
  const height = (source.height * width) / source.width;
  const taken = Math.ceil(frames / gifFrameStep(source.frameRate));
  return taken * width * height * BYTES_PER_PIXEL;
}
