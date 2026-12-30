import { copyFile, mkdir, rename } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { readYtDlpVersion } from './programs.ts';
import { runProgram } from './run-program.ts';
import { WorkDirs } from './work-dirs.ts';

/** Where yt-dlp takes new versions from. */
export type UpdateChannel = 'stable' | 'nightly';

export interface UpdateOptions {
  /** The bundled yt-dlp, which is never changed. A path, not just a name. */
  ytDlpPath: string;
  channel: UpdateChannel;
  dataDir: string;
  /** How long the server's start may wait for all of this. */
  timeLimitMs?: number;
}

/**
 * Updates yt-dlp and returns the path of the one to use: the updated one, or
 * the best that is already here when the update fails or takes too long.
 *
 * yt-dlp replaces its own file and can leave it broken if stopped halfway, so
 * it updates a copy, which is kept only if it runs. The copy stays in the data
 * folder for the next start; each channel has its own, or a nightly version
 * would stay in use after going back to stable.
 */
export async function updateYtDlp({
  ytDlpPath,
  channel,
  dataDir,
  timeLimitMs = 60_000,
}: UpdateOptions): Promise<string> {
  const kept = join(dataDir, '.youcrop-yt-dlp', channel);
  const signal = AbortSignal.timeout(timeLimitMs);
  let best = { path: ytDlpPath, version: 'an unknown version' };
  try {
    return await new WorkDirs(dataDir).use(async (workDir) => {
      const versionOf = (path: string) => readYtDlpVersion(path, { tempDir: workDir, signal });
      const [bundledVersion, keptVersion] = await Promise.all([versionOf(ytDlpPath), versionOf(kept)]);
      if (bundledVersion !== null) best = { path: ytDlpPath, version: bundledVersion };
      if (keptVersion !== null && isNewer(keptVersion, bundledVersion)) {
        best = { path: kept, version: keptVersion };
      }

      const copy = join(workDir, 'yt-dlp');
      await copyFile(best.path, copy);
      await runUpdate(copy, channel, { workDir, signal });
      const version = await versionOf(copy);
      if (version === null) throw new Error('the new version does not run');
      if (version === best.version) {
        console.log(`yt-dlp ${version} is up to date (${channel})`);
        return best.path;
      }
      await mkdir(dirname(kept), { recursive: true });
      await rename(copy, kept);
      console.log(`yt-dlp updated from ${best.version} to ${version} (${channel})`);
      return kept;
    });
  } catch (error) {
    const reason = signal.aborted ? 'it took too long' : (error as Error).message;
    console.error(`yt-dlp could not be updated, going on with ${best.version}: ${reason}`);
    return best.path;
  }
}

async function runUpdate(
  ytDlpPath: string,
  channel: UpdateChannel,
  { workDir, signal }: { workDir: string; signal: AbortSignal },
): Promise<void> {
  const args = ['--ignore-config', '--no-plugin-dirs', '--socket-timeout', '10'];
  const { exitCode, stderr } = await runProgram(ytDlpPath, [...args, '--update-to', channel], {
    env: { ...process.env, TMPDIR: workDir },
    signal,
    onLine: () => {},
  });
  if (exitCode === 0) return;
  const error = stderr.split('\n').findLast((line) => line.startsWith('ERROR: '));
  throw new Error(error?.slice('ERROR: '.length) ?? `yt-dlp ended with code ${exitCode}`);
}

/** Versions are dates, and nightly ones add a time: 2026.12.22.232701. */
function isNewer(version: string, than: string | null): boolean {
  if (than === null) return true;
  const [a, b] = [version, than].map((text) => text.split('.').map(Number));
  for (const [index, part] of a!.entries()) {
    const other = b![index] ?? 0;
    if (part !== other) return part > other;
  }
  return false;
}
