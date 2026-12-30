import { execFile } from 'node:child_process';
import { readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { beforeEach, expect, test, vi } from 'vitest';
import { fakeProgram, tempDir } from './testing.ts';
import { updateYtDlp } from './yt-dlp-update.ts';

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

/** The script of a yt-dlp of this version. Asked to update, it runs `update`. */
function ytDlp(version: string, update = 'exit 100'): string {
  return `case " $* " in *" --version "*) echo ${version};; *) ${update};; esac`;
}

/** Shell lines that, like yt-dlp, replace the running program with another. */
async function becomes(script: string): Promise<string> {
  return `cp '${await fakeProgram(script)}' "$0.new"; mv "$0.new" "$0"`;
}

async function versionOf(path: string): Promise<string> {
  return (await promisify(execFile)(path, ['--version'])).stdout.trim();
}

test('yt-dlp is updated without touching the bundled one', async () => {
  const bundled = await fakeProgram(ytDlp('2026.12.12', await becomes(ytDlp('2026.12.22.232701'))));

  const updated = await updateYtDlp({
    ytDlpPath: bundled,
    channel: 'nightly',
    dataDir: await tempDir(),
  });

  expect(await versionOf(updated)).toBe('2026.12.22.232701');
  expect(await versionOf(bundled)).toBe('2026.12.12');
});

test.each([
  ['fails', 'echo "ERROR: Unable to obtain version info" >&2; exit 100'],
  ['breaks yt-dlp', `printf '#!/bin/sh\\nexit 1\\n' > "$0.new"; chmod 755 "$0.new"; mv "$0.new" "$0"`],
  ['removes yt-dlp', 'rm "$0"'],
  ['never ends', 'sleep 30'],
])('the bundled yt-dlp is used when the update %s', async (_case, update) => {
  const dataDir = await tempDir();
  const bundled = await fakeProgram(ytDlp('2026.12.12', update));

  const used = await updateYtDlp({
    ytDlpPath: bundled,
    channel: 'nightly',
    dataDir,
    timeLimitMs: 1000,
  });

  expect(await versionOf(used)).toBe('2026.12.12');
  // Nothing is left of the attempt.
  expect(await readdir(join(dataDir, '.youcrop-tmp'))).toEqual([]);
});

test('an update is kept for the next start, when the network may be missing', async () => {
  const dataDir = await tempDir();
  const updated = ytDlp('2026.12.22.232701', 'exit 100');
  const bundled = await fakeProgram(ytDlp('2026.12.12', await becomes(updated)));
  await updateYtDlp({ ytDlpPath: bundled, channel: 'nightly', dataDir });

  const used = await updateYtDlp({
    ytDlpPath: await fakeProgram(ytDlp('2026.12.12')),
    channel: 'nightly',
    dataDir,
  });

  expect(await versionOf(used)).toBe('2026.12.22.232701');
});

test.each([
  ['older than the bundled one', ytDlp('2026.12.9')],
  ['broken', 'exit 1'],
])('a kept update that is %s is not used', async (_case, kept) => {
  const dataDir = await tempDir();
  const first = await fakeProgram(ytDlp('2026.12.1', await becomes(ytDlp('2026.12.9'))));
  const keptPath = await updateYtDlp({ ytDlpPath: first, channel: 'nightly', dataDir });
  await writeFile(keptPath, `#!/bin/sh\n${kept}\n`);

  const used = await updateYtDlp({
    ytDlpPath: await fakeProgram(ytDlp('2026.12.12')),
    channel: 'nightly',
    dataDir,
  });

  expect(await versionOf(used)).toBe('2026.12.12');
});

test('going back to the stable channel leaves the nightly version', async () => {
  const dataDir = await tempDir();
  const nightly = await fakeProgram(ytDlp('2026.12.12', await becomes(ytDlp('2026.12.22.232701'))));
  await updateYtDlp({ ytDlpPath: nightly, channel: 'nightly', dataDir });

  const used = await updateYtDlp({
    ytDlpPath: await fakeProgram(ytDlp('2026.12.12', 'case " $* " in *" --update-to stable "*) ;; *) exit 2;; esac')),
    channel: 'stable',
    dataDir,
  });

  expect(await versionOf(used)).toBe('2026.12.12');
});

test('a data folder that cannot run or hold programs does not stop the start', async () => {
  const dataDir = await tempDir();
  await writeFile(join(dataDir, '.youcrop-tmp'), 'in the way');
  const bundled = await fakeProgram(ytDlp('2026.12.12'));

  expect(await updateYtDlp({ ytDlpPath: bundled, channel: 'nightly', dataDir })).toBe(bundled);
});
