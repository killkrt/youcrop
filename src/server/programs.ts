import { execFile, type ExecFileOptions } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

export async function readYtDlpVersion(
  ytDlpPath: string,
  /** `tempDir`: yt-dlp unpacks itself there, even just to tell its version. */
  { tempDir, signal }: { tempDir: string; signal?: AbortSignal },
): Promise<string | null> {
  const env = { ...process.env, TMPDIR: tempDir };
  const output = await outputOf(ytDlpPath, ['--version'], { env, signal });
  return output?.trim() || null;
}

export async function readFfmpegVersion(ffmpegPath: string): Promise<string | null> {
  const output = await outputOf(ffmpegPath, ['-version']);
  return /^ffmpeg version (\S+)/.exec(output ?? '')?.[1] ?? null;
}

/** Standard output of a program, or null when it is missing or fails. */
async function outputOf(
  program: string,
  args: string[],
  options: ExecFileOptions = {},
): Promise<string | null> {
  try {
    const { stdout } = await run(program, args, { ...options, encoding: 'utf8' });
    return stdout;
  } catch {
    return null;
  }
}
