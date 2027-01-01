import { execFile } from 'node:child_process';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { cutTogether } from './cut.ts';
import { limitedOf } from './formats.ts';
import { probeMp4 } from './media.ts';
import { tempDir } from './testing.ts';

const run = promisify(execFile);

/** Six seconds full of noise, which weigh a lot. */
let folder: string;
let source: string;
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'youcrop-'));
  source = join(folder, 'noise.mp4');
  await run('ffmpeg', [
    ...['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=25:d=6,noise=alls=30:allf=t'],
    ...['-f', 'lavfi', '-i', 'anoisesrc=d=6:c=pink', '-c:v', 'libx264', '-preset', 'ultrafast'],
    ...['-pix_fmt', 'yuv420p', '-c:a', 'aac', source],
  ]);
});
afterAll(() => rm(folder, { recursive: true, force: true }));

/** Makes the whole Source into a video of at most `maxBytes`. */
async function fitIn(maxBytes: number) {
  const { media } = await probeMp4('ffprobe', source);
  const progress: number[] = [];
  const file = await cutTogether({
    ffmpegPath: 'ffmpeg',
    source,
    media,
    segments: [{ start: 0, end: 150 }],
    format: limitedOf(media, maxBytes),
    workDir: await tempDir(),
    signal: new AbortController().signal,
    onProgress: (done) => progress.push(done),
  });
  const { size } = await stat(file);
  return { size, progress, ...(await probeMp4('ffprobe', file)) };
}

test('a video that is light enough already keeps its size', async () => {
  const { size, media } = await fitIn(50_000_000);

  expect(size).toBeGreaterThan(600_000);
  expect(media).toMatchObject({ width: 640, height: 360, frameRate: 25, hasAudio: true });
});

test('a video that is too heavy is brought just below the limit, with smaller pictures', async () => {
  const { size, media, progress } = await fitIn(400_000);

  expect(size).toBeLessThanOrEqual(400_000);
  expect(size).toBeGreaterThan(300_000);
  expect(media.width).toBeLessThan(640);
  expect(media.width / media.height).toBeCloseTo(16 / 9, 1);
  expect(Math.min(media.width, media.height)).toBeGreaterThanOrEqual(240);
  expect(media).toMatchObject({ frameRate: 25, hasAudio: true });
  expect(media.duration).toBeCloseTo(6, 1);
  expect(progress).toEqual(progress.toSorted((a, b) => a - b));
  expect(progress.at(-1)).toBeLessThanOrEqual(1);
});

test('a video that cannot fit fails, and the user is told what to do', async () => {
  await expect(fitIn(20_000)).rejects.toThrow('does not fit in 0.02 MB: make it shorter');
});
