import { spawn } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { expect, onTestFinished, test, vi } from 'vitest';
import { fakeProgram, tempDir } from './testing.ts';

test('the port and the data folder come from environment variables', async () => {
  const port = await freePort();
  const dataDir = join(await tempDir(), 'my-data');
  const server = spawn(process.execPath, [join(import.meta.dirname, 'main.ts')], {
    env: {
      PORT: String(port),
      DATA_DIR: dataDir,
      YTDLP_PATH: await fakeProgram('echo 2026.12.12'),
      FFMPEG_PATH: await fakeProgram('echo "ffmpeg version 8.1.2 Copyright"'),
    },
    stdio: 'inherit',
  });
  onTestFinished(() => void server.kill());

  const response = await vi.waitFor(() => fetch(`http://127.0.0.1:${port}/api/status`), {
    timeout: 4000,
  });

  expect(await response.json()).toEqual({ ytDlpVersion: '2026.12.12', ffmpegVersion: '8.1.2' });
  expect((await stat(dataDir)).isDirectory()).toBe(true);
});

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  await new Promise((resolve) => server.close(resolve));
  if (address === null || typeof address === 'string') throw new Error('no port');
  return address.port;
}
