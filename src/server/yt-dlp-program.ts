import { runProgram, type RunOptions } from './run-program.ts';

export interface YtDlpRun extends Pick<RunOptions, 'signal'> {
  /** yt-dlp unpacks itself there, even just to tell its version, and puts its temporary files there. */
  workDir: string;
  onLine?: RunOptions['onLine'];
}

/** The one way to run yt-dlp: only `args` count, whatever is set up on this machine. */
export async function runYtDlp(
  ytDlpPath: string,
  args: string[],
  { workDir, signal, onLine = () => {} }: YtDlpRun,
): Promise<{
  exitCode: number | null;
  /** The last error it tells, or null. */
  error: string | null;
  /** Never to be shown or logged: it can quote the cookies file. */
  stderr: string;
}> {
  const { exitCode, stderr } = await runProgram(
    ytDlpPath,
    ['--ignore-config', '--no-plugin-dirs', ...args],
    { env: { ...process.env, TMPDIR: workDir }, signal, onLine },
  );
  const error = /^ERROR: (.*)$/.exec(
    stderr.split('\n').findLast((line) => line.startsWith('ERROR: ')) ?? '',
  );
  return { exitCode, error: error?.[1] ?? null, stderr };
}

/** The version of yt-dlp, or null when it is missing or does not run. */
export async function readYtDlpVersion(ytDlpPath: string, run: YtDlpRun): Promise<string | null> {
  let version = '';
  try {
    const onLine = (line: string) => void (version += line);
    const { exitCode } = await runYtDlp(ytDlpPath, ['--version'], { ...run, onLine });
    return (exitCode === 0 && version.trim()) || null;
  } catch {
    return null;
  }
}
