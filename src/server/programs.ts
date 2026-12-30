import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

export async function readYtDlpVersion(ytDlpPath: string): Promise<string | null> {
  const output = await outputOf(ytDlpPath, ['--version']);
  return output?.trim() || null;
}

export async function readFfmpegVersion(ffmpegPath: string): Promise<string | null> {
  const output = await outputOf(ffmpegPath, ['-version']);
  return /^ffmpeg version (\S+)/.exec(output ?? '')?.[1] ?? null;
}

/** Standard output of a program, or null when it is missing or fails. */
async function outputOf(program: string, args: string[]): Promise<string | null> {
  try {
    const { stdout } = await run(program, args);
    return stdout;
  } catch {
    return null;
  }
}
