import { join } from 'node:path';
import type { ExportType, GifSize } from '../shared/exports.ts';
import { timeOf } from '../shared/frames.ts';
import { GIF_WIDTHS, gifFrameStep } from '../shared/gif.ts';
import type { ExportFormat } from './cut.ts';

const MP4: ExportFormat = {
  extension: 'mp4',
  // The pixel format is the only one that plays everywhere.
  pictures: {
    frameStep: 1,
    // Videos that play everywhere have even sizes.
    filter: 'crop=trunc(iw/2)*2:trunc(ih/2)*2:0:0',
    args: ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p'],
  },
  hasSound: true,
  joinEffort: 0,
  join: ({ run, inputs, soundArgs, file }) =>
    run([
      ...[...inputs, ...soundArgs, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k'],
      // The index goes first, so that a browser can play the file while it loads.
      ...['-movflags', '+faststart', '-f', 'mp4', file],
    ]),
};

const MP3: ExportFormat = {
  extension: 'mp3',
  pictures: null,
  hasSound: true,
  joinEffort: 0.08,
  // ffmpeg writes in the file how much silence the encoder added: players that
  // read it, as browsers do, play exactly the Segments.
  join: ({ run, inputs, soundArgs, file }) =>
    run([...inputs, ...soundArgs, '-c:a', 'libmp3lame', '-b:a', '192k', '-f', 'mp3', file]),
};

/** The palette is made from about this many frames at most: more would only take time. */
const PALETTE_FRAMES = 1000;

/**
 * A GIF has 256 colours, chosen on all its frames before the first is written.
 * That takes two runs: in one, the frames would pile up in memory.
 */
function gifOf(size: GifSize, frameRate: number): ExportFormat {
  const frameStep = gifFrameStep(frameRate);
  const width = GIF_WIDTHS[size];
  return {
    extension: 'gif',
    pictures: {
      frameStep,
      // The height follows from how the player shows the Source, also when its pixels are not square.
      filter: `scale=w='min(${width},iw)':h='max(1,round(ow/dar))':flags=lanczos,setsar=1`,
      // Nearly without loss, and still smaller than the GIF.
      args: ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '10', '-pix_fmt', 'yuv444p'],
    },
    hasSound: false,
    // Measured: drawing with a palette is slow.
    joinEffort: width / 250,
    join: async ({ run, inputs, file, workDir, media, frames }) => {
      const palette = join(workDir, 'palette.png');
      const taken = Math.ceil(frames / frameStep);
      const sample = `select='not(mod(n,${Math.ceil(taken / PALETTE_FRAMES)}))'`;
      await run([...inputs, '-vf', `${sample},palettegen`, '-update', '1', palette]);

      // A GIF counts time in hundredths of a second. Each frame goes on the nearest one,
      // counted from the start: what is rounded away never adds up.
      const hundredths = (frame: number) => Math.round(timeOf(media, frame) * 100);
      const lastFrame = (taken - 1) * frameStep;
      const clock = `settb=1/100,setpts='round(N*${timeOf(media, frameStep) * 100})'`;
      // This dither keeps still what does not move, which also makes the file smaller.
      const draw = 'paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle';
      await run([
        ...[...inputs, '-i', palette, '-filter_complex', `[0:v]${clock}[in];[in][1:v]${draw}`],
        ...['-fps_mode', 'passthrough', '-loop', '0'],
        ...['-final_delay', String(hundredths(frames) - hundredths(lastFrame))],
        ...['-f', 'gif', file],
      ]);
    },
  };
}

/** How to write an Export of a Source with this frame rate. */
export function formatOf(
  { type, gifSize = 'medium' }: { type: ExportType; gifSize?: GifSize },
  { frameRate }: { frameRate: number },
): ExportFormat {
  // No default: a new type without a format here is a type error.
  switch (type) {
    case 'video':
      return MP4;
    case 'audio':
      return MP3;
    case 'gif':
      return gifOf(gifSize, frameRate);
  }
}
