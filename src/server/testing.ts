import { execFile } from 'node:child_process';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { FastifyInstance } from 'fastify';
import { onTestFinished } from 'vitest';
import { type AppOptions, buildApp } from './app.ts';
import type { Downloader } from './downloader.ts';

/** A temporary folder, removed when the test ends. */
export async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'youcrop-'));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

/**
 * Stands in for an external program (yt-dlp, ffmpeg): a real executable whose
 * behaviour is the given shell script. Returns its path.
 */
export async function fakeProgram(script: string): Promise<string> {
  const path = join(await tempDir(), 'program');
  await writeFile(path, `#!/bin/sh\n${script}\n`);
  await chmod(path, 0o755);
  return path;
}

/** The app on temporary folders, closed when the test ends. Reaches no external site. */
export async function testApp(options: Partial<AppOptions> = {}): Promise<FastifyInstance> {
  const app = buildApp({
    webDir: await tempDir(),
    dataDir: await tempDir(),
    ytDlpPath: '/nonexistent/yt-dlp',
    ffmpegPath: '/nonexistent/ffmpeg',
    ffprobePath: 'ffprobe',
    cookiesFile: null,
    downloader: fakeDownloader(),
    ...options,
  });
  onTestFinished(() => app.close());
  return app;
}

const samples = new Map<string, Buffer>();

/** A real MP4 of 2 seconds, 320x180 at 25 frames per second, with sound. */
export async function sampleVideo(videoCodec = 'libx264'): Promise<Buffer> {
  let sample = samples.get(videoCodec);
  if (sample === undefined) {
    const path = join(await tempDir(), 'sample.mp4');
    await promisify(execFile)('ffmpeg', [
      ...['-v', 'error'],
      ...['-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=25:duration=2'],
      ...['-f', 'lavfi', '-i', 'sine=duration=2'],
      ...['-c:v', videoCodec, '-pix_fmt', 'yuv420p', '-c:a', 'aac', path],
    ]);
    sample = await readFile(path);
    samples.set(videoCodec, sample);
  }
  return sample;
}

/** A downloader that knows one video. Pass functions to change what it does. */
export function fakeDownloader(overrides: Partial<Downloader> = {}): Downloader {
  return {
    inspect: async () => ({
      link: 'https://videos.example/watch/1',
      title: 'Surfing at dawn',
      qualities: [1440, 1080, 720],
      defaultQuality: 1080,
    }),
    download: async ({ workDir }) => {
      const path = join(workDir, 'video.mp4');
      await writeFile(path, await sampleVideo());
      return path;
    },
    ...overrides,
  };
}
