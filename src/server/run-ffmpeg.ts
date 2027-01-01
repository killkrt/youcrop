import { runProgram } from './run-program.ts';

/** Runs ffmpeg to its end. Throws with what it wrote when it fails. */
export async function runFfmpeg(
  { ffmpegPath, signal }: { ffmpegPath: string; signal: AbortSignal },
  args: string[],
  /** Told how many seconds of the result are written so far. */
  onTime: (seconds: number) => void,
): Promise<void> {
  const { exitCode, stderr } = await runProgram(
    ffmpegPath,
    ['-v', 'error', '-nostdin', '-y', '-progress', 'pipe:1', ...args],
    {
      signal,
      onLine: (line) => {
        const microseconds = /^out_time_us=(\d+)$/.exec(line)?.[1];
        if (microseconds !== undefined) onTime(Number(microseconds) / 1e6);
      },
    },
  );
  if (exitCode !== 0) throw new Error(stderr.trim() || `ffmpeg ended with ${exitCode}`);
}
