import { spawn } from 'node:child_process';
import { stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { expect, onTestFinished, test, vi } from 'vitest';
import { fakeProgram, tempDir } from './testing.ts';

test('the port and the data folder come from environment variables', async () => {
  const dataDir = join(await tempDir(), 'my-data');

  const status = await statusOfServer({
    DATA_DIR: dataDir,
    YTDLP_PATH: await fakeProgram('echo 2026.12.12'),
    FFMPEG_PATH: await fakeProgram('echo "ffmpeg version 8.1.2 Copyright"'),
  });

  expect(status).toEqual({ ytDlpVersion: '2026.12.12', ffmpegVersion: '8.1.2', cookies: 'none' });
  expect((await stat(dataDir)).isDirectory()).toBe(true);
});

test('the cookies file comes from an environment variable', async () => {
  const cookiesFile = join(await tempDir(), 'cookies.txt');
  await writeFile(cookiesFile, '# Netscape HTTP Cookie File\n');

  const status = await statusOfServer({ DATA_DIR: await tempDir(), COOKIES_FILE: cookiesFile });

  expect(status).toMatchObject({ cookies: 'loaded' });
});

test.each([
  ['the new version when the update works', `echo '#!/bin/sh\necho 2026.12.22' > "$0"`, '2026.12.22'],
  ['the bundled version when the update fails', 'exit 100', '2026.12.12'],
])('a server told to update yt-dlp starts with %s', async (_case, update, version) => {
  const status = await statusOfServer({
    DATA_DIR: await tempDir(),
    YTDLP_PATH: await fakeProgram(
      `case " $* " in *" --version "*) echo 2026.12.12; exit;; esac\n${update}\nexit 0`,
    ),
    YTDLP_UPDATE: 'nightly',
  });

  expect(status).toMatchObject({ ytDlpVersion: version });
});

/** Starts the real server with these settings, and asks for its status. */
async function statusOfServer(settings: NodeJS.ProcessEnv): Promise<unknown> {
  const port = await freePort();
  const server = spawn(process.execPath, [join(import.meta.dirname, 'main.ts')], {
    env: { PATH: process.env.PATH, PORT: String(port), ...settings },
    stdio: 'inherit',
  });
  onTestFinished(() => void server.kill());
  const response = await vi.waitFor(() => fetch(`http://127.0.0.1:${port}/api/status`), {
    timeout: 4000,
  });
  return response.json();
}

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  await new Promise((resolve) => server.close(resolve));
  if (address === null || typeof address === 'string') throw new Error('no port');
  return address.port;
}
