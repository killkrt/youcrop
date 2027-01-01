import type { Media } from './project.ts';

/** The most that an Export for WhatsApp can weigh, in bytes. */
export const WHATSAPP_MAX_BYTES = 16_000_000;

/** Above this many seconds, the user is warned that the limit will cost some quality. */
export const LONG_WHATSAPP_SECONDS = 3 * 60;

/** Above this many seconds, what fits in the limit is not worth watching: it is refused. */
export const LONGEST_WHATSAPP_SECONDS = 15 * 60;

const LIGHT_FRAME_RATE = 30;

/** A light video takes one frame every this many: its frame rate is the nearest to 30 that allows it. */
export function lightFrameStep(frameRate: number): number {
  return Math.max(1, Math.round(frameRate / LIGHT_FRAME_RATE));
}

/**
 * The picture size of a light video: it fits in 1280x720, upright if the
 * Source is. A smaller Source keeps its own size.
 */
export function lightSize({ width, height }: Pick<Media, 'width' | 'height'>): PictureSize {
  const long = Math.max(width, height);
  const short = Math.min(width, height);
  return scaledSize({ width, height }, Math.min(1, 1280 / long, 720 / short));
}

export interface PictureSize {
  width: number;
  height: number;
}

/** Always even, as videos that play everywhere are. */
export function scaledSize({ width, height }: PictureSize, scale: number): PictureSize {
  // Without scaling, an odd size loses a line instead of being redrawn: see `EVEN_SIZE`.
  const round = scale === 1 ? Math.floor : Math.round;
  const even = (size: number) => Math.max(2, 2 * round((size * scale) / 2));
  return { width: even(width), height: even(height) };
}
