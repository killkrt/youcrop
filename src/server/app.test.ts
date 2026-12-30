import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { buildApp } from './app.ts';
import { fakeProgram, tempDir } from './testing.ts';

test('status reports the versions of yt-dlp and ffmpeg', async () => {
  const app = buildApp({
    webDir: await tempDir(),
    ytDlpPath: await fakeProgram('[ "$1" = --version ] && echo 2026.12.12'),
    ffmpegPath: await fakeProgram(
      '[ "$1" = -version ] && echo "ffmpeg version 8.1.2 Copyright (c) 2000-2026 the FFmpeg developers" && echo "built with gcc"',
    ),
  });

  const response = await app.inject('/api/status');

  expect(response.statusCode).toBe(200);
  expect(response.json()).toEqual({ ytDlpVersion: '2026.12.12', ffmpegVersion: '8.1.2' });
});

test('status reports a program that cannot be run as missing', async () => {
  const app = buildApp({
    webDir: await tempDir(),
    ytDlpPath: '/nonexistent/yt-dlp',
    ffmpegPath: await fakeProgram('exit 1'),
  });

  const response = await app.inject('/api/status');

  expect(response.statusCode).toBe(200);
  expect(response.json()).toEqual({ ytDlpVersion: null, ffmpegVersion: null });
});

test('the server serves the built interface', async () => {
  const webDir = await tempDir();
  await writeFile(join(webDir, 'index.html'), '<title>youcrop</title>');
  const app = buildApp({ webDir, ytDlpPath: 'yt-dlp', ffmpegPath: 'ffmpeg' });

  const response = await app.inject('/');

  expect(response.statusCode).toBe(200);
  expect(response.headers['content-type']).toContain('text/html');
  expect(response.body).toBe('<title>youcrop</title>');
});
