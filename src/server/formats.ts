import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { ExportSettings, GifSize, VideoQuality } from '../shared/exports.ts';
import { timeOf } from '../shared/frames.ts';
import { GIF_WIDTHS, gifFrameStep } from '../shared/gif.ts';
import type { Media } from '../shared/project.ts';
import {
  lightFrameStep,
  lightSize,
  scaledSize,
  WHATSAPP_MAX_BYTES,
} from '../shared/video-quality.ts';
import { EVEN_SIZE, type ExportFormat, type PictureFormat } from './cut.ts';

/** The pixel format is the only one that plays everywhere. */
const H264 = ['-c:v', 'libx264', '-pix_fmt', 'yuv420p'];
/** The index goes first, so that a browser can play the file while it loads. */
const MP4_FILE = ['-movflags', '+faststart', '-f', 'mp4'];

/** An MP4 whose pieces have the pictures it needs already: joining copies them. */
function mp4Of(pictures: PictureFormat, soundRate: string): ExportFormat {
  return {
    extension: 'mp4',
    pictures,
    hasSound: true,
    joinEffort: 0,
    join: ({ run, inputs, soundArgs, file }) =>
      run([
        ...[...inputs, ...soundArgs, '-c:v', 'copy', '-c:a', 'aac', '-b:a', soundRate],
        ...[...MP4_FILE, file],
      ]),
  };
}

const ORIGINAL = mp4Of(
  {
    frameStep: 1,
    filter: EVEN_SIZE,
    args: [...H264, '-preset', 'veryfast', '-crf', '20'],
  },
  '192k',
);

const LIGHT_SOUND_RATE = 128_000;

function lightOf(media: Media): ExportFormat {
  const { width, height } = lightSize(media);
  const isSmaller = width < media.width - 1 || height < media.height - 1;
  return mp4Of(
    {
      frameStep: lightFrameStep(media.frameRate),
      filter: isSmaller ? `scale=${width}:${height}:flags=lanczos` : EVEN_SIZE,
      args: [...H264, '-preset', 'medium', '-crf', '24'],
    },
    String(LIGHT_SOUND_RATE),
  );
}

/** What an MP4 adds to pictures and sound, in bits per second: where each frame is. */
const MP4_OVERHEAD = 6_000;
/** Shorter than this, in pixels, the smaller side of a picture shows too little. */
const SMALLEST_SIDE = 240;
/** How many times to try: the first is nearly always enough. */
const TRIES = 3;

/**
 * A light video that weighs `maxBytes` at most. How much a video weighs depends
 * on what it shows, so the light one is made first: if it is too heavy, it is
 * encoded again to the measure of the limit, with smaller pictures where the
 * same size would look worse.
 */
export function limitedOf(media: Media, maxBytes: number): ExportFormat {
  const light = lightOf(media);
  return {
    ...light,
    // Measured: the two runs together take about as long as cutting.
    joinEffort: 1,
    join: async (joining) => {
      const { run, inputs, soundArgs, file, workDir, frames } = joining;
      await light.join({ ...joining, run: (args) => run(args, [0, 0]) });
      const { size: lightBytes } = await stat(file);
      if (lightBytes <= maxBytes) return;

      // All in bits per second. A little below the limit, which is never to be passed.
      const perSecond = (bytes: number) => (bytes * 8) / timeOf(media, frames);
      const total = perSecond(maxBytes * 0.98) - MP4_OVERHEAD;
      const hasSound = soundArgs.length > 0;
      const soundRate = hasSound
        ? Math.round(Math.min(LIGHT_SOUND_RATE, Math.max(48_000, total * 0.2)))
        : 0;
      let pictureRate = total - soundRate;

      const lightRate = perSecond(lightBytes) - (hasSound ? LIGHT_SOUND_RATE : 0);
      const size = lightSize(media);
      // At half the bits, pictures of the same size still look well. Below that they
      // shrink; the bits that a picture needs grow a little slower than its pixels.
      const scale = Math.min(
        1,
        Math.max(
          ((2 * pictureRate) / lightRate) ** (2 / 3),
          SMALLEST_SIDE / Math.min(size.width, size.height),
        ),
      );
      const { width, height } = scaledSize(size, scale);
      // The first run measures the pictures, so that the second spends the bits where they are needed.
      const encode = (pass: number) => [
        ...['-vf', `scale=${width}:${height}:flags=lanczos`, ...H264, '-preset', 'medium'],
        ...['-b:v', String(Math.round(pictureRate))],
        ...['-pass', String(pass), '-passlogfile', join(workDir, 'passes')],
      ];
      if (pictureRate > 0) await run([...inputs, ...encode(1), '-an', '-f', 'null', '-'], [0, 0.4]);
      for (let tried = 1; tried <= TRIES && pictureRate > 0; tried += 1) {
        await run(
          [
            ...[...inputs, ...soundArgs, ...encode(2), '-c:a', 'aac', '-b:a', String(soundRate)],
            ...[...MP4_FILE, file],
          ],
          tried === 1 ? [0.4, 1] : [1, 1],
        );
        const { size: bytes } = await stat(file);
        if (bytes <= maxBytes) return;
        pictureRate -= perSecond(bytes - maxBytes * 0.97);
      }
      throw new Error(`The video does not fit in ${maxBytes / 1e6} MB: make it shorter`);
    },
  };
}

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

function videoOf(quality: VideoQuality, media: Media): ExportFormat {
  switch (quality) {
    case 'original':
      return ORIGINAL;
    case 'light':
      return lightOf(media);
    case 'whatsapp':
      return limitedOf(media, WHATSAPP_MAX_BYTES);
  }
}

/** How to write an Export of this Source. */
export function formatOf(
  { type, gifSize = 'medium', videoQuality = 'original' }: ExportSettings,
  media: Media,
): ExportFormat {
  // No default: a new type without a format here is a type error.
  switch (type) {
    case 'video':
      return videoOf(videoQuality, media);
    case 'audio':
      return MP3;
    case 'gif':
      return gifOf(gifSize, media.frameRate);
  }
}
