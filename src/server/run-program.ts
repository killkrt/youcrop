import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { text } from 'node:stream/consumers';

export interface RunOptions {
  env?: NodeJS.ProcessEnv;
  signal?: AbortSignal;
  /** Called with each line of the standard output, as it comes. */
  onLine(line: string): void;
}

const KILL_AFTER_MS = 5000;

/**
 * Runs a long external program and waits for its end. When `signal` aborts,
 * stops the program with everything it started (yt-dlp starts ffmpeg), waits
 * until they are gone, and throws the signal's reason.
 */
export async function runProgram(
  program: string,
  args: string[],
  { env = process.env, signal, onLine }: RunOptions,
): Promise<{ exitCode: number | null; stderr: string }> {
  signal?.throwIfAborted();
  // Detached: it leads a process group of its own, which can be stopped as a whole.
  const child = spawn(program, args, { env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const lines = createInterface({ input: child.stdout }).on('line', onLine);

  let killTimer: NodeJS.Timeout | undefined;
  const stop = () => {
    killGroup(child.pid, 'SIGTERM');
    killTimer = setTimeout(() => killGroup(child.pid, 'SIGKILL'), KILL_AFTER_MS);
  };
  signal?.addEventListener('abort', stop);
  try {
    const [exitCode, stderr] = await Promise.all([
      new Promise<number | null>((resolve, reject) => {
        child.on('error', reject).on('close', resolve);
      }),
      text(child.stderr),
      new Promise((resolve) => lines.on('close', resolve)),
    ]);
    signal?.throwIfAborted();
    return { exitCode, stderr };
  } finally {
    signal?.removeEventListener('abort', stop);
    clearTimeout(killTimer);
  }
}

function killGroup(pid: number | undefined, signal: NodeJS.Signals): void {
  if (pid === undefined) return;
  try {
    process.kill(-pid, signal);
  } catch {
    // Already gone.
  }
}
