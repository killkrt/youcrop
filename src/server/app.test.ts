import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { fakeProgram, tempDir, testApp } from './testing.ts';

test('status reports the versions of yt-dlp and ffmpeg', async () => {
  const app = await testApp({
    ytDlpPath: await fakeProgram('case " $* " in *" --version "*) echo 2026.12.12;; esac'),
    ffmpegPath: await fakeProgram(
      '[ "$1" = -version ] && echo "ffmpeg version 8.1.2 Copyright (c) 2000-2026 the FFmpeg developers" && echo "built with gcc"',
    ),
  });

  const response = await app.inject('/api/status');

  expect(response.statusCode).toBe(200);
  expect(response.json()).toEqual({
    ytDlpVersion: '2026.12.12',
    ffmpegVersion: '8.1.2',
    cookies: 'none',
  });
});

test('status reports a program that cannot be run as missing', async () => {
  const app = await testApp({
    ytDlpPath: '/nonexistent/yt-dlp',
    ffmpegPath: await fakeProgram('exit 1'),
  });

  const response = await app.inject('/api/status');

  expect(response.statusCode).toBe(200);
  expect(response.json()).toMatchObject({ ytDlpVersion: null, ffmpegVersion: null });
});

test.each([
  ['loaded', '# Netscape HTTP Cookie File\n.videos.example\tTRUE\t/\tTRUE\t0\tsession\tmade-up-secret\n'],
  ['unusable', 'session=made-up-secret'],
])('status reports a cookies file as %s, and nothing that is in it', async (cookies, content) => {
  const cookiesFile = join(await tempDir(), 'cookies.txt');
  await writeFile(cookiesFile, content);
  const app = await testApp({ cookiesFile });

  const response = await app.inject('/api/status');

  expect(response.json()).toMatchObject({ cookies });
  expect(response.body).not.toContain('made-up-secret');
});

test('status reports a folder in place of the cookies file as unusable', async () => {
  const app = await testApp({ cookiesFile: await tempDir() });

  expect((await app.inject('/api/status')).json()).toMatchObject({ cookies: 'unusable' });
});

test('the server serves the built interface', async () => {
  const webDir = await tempDir();
  await writeFile(join(webDir, 'index.html'), '<title>youcrop</title>');
  const app = await testApp({ webDir });

  const response = await app.inject('/');

  expect(response.statusCode).toBe(200);
  expect(response.headers['content-type']).toContain('text/html');
  expect(response.body).toBe('<title>youcrop</title>');
});

test('the address of a Project page opens the interface', async () => {
  const webDir = await tempDir();
  await writeFile(join(webDir, 'index.html'), '<title>youcrop</title>');
  const app = await testApp({ webDir });

  const response = await app.inject('/projects/00000000-0000-4000-8000-000000000000');

  expect(response.statusCode).toBe(200);
  expect(response.body).toBe('<title>youcrop</title>');
});
