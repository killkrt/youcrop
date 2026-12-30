import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

/** The version of ffmpeg, or null when it is missing or does not run. */
export async function readFfmpegVersion(ffmpegPath: string): Promise<string | null> {
  try {
    const { stdout } = await promisify(execFile)(ffmpegPath, ['-version']);
    return /^ffmpeg version (\S+)/.exec(stdout)?.[1] ?? null;
  } catch {
    return null;
  }
}
