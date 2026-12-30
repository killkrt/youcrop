import { rm } from 'node:fs/promises';
import type { LinkedVideo, Quality } from '../shared/project.ts';
import type { CookiesStatus } from '../shared/status.ts';
import { CookiesFile } from './cookies-file.ts';
import { DISK_FULL, isDiskFull } from './disk-full.ts';
import { DownloadError, type Downloader, type DownloadRequest } from './downloader.ts';
import { runProgram } from './run-program.ts';

export interface YtDlpOptions {
  ytDlpPath: string;
  ffmpegPath: string;
  cookiesFile: string | null;
}

const INSPECT_TIMEOUT_MS = 90_000;

/**
 * H.264 and VP9 play in Chrome, Safari and Firefox. AV1 does not: Safari needs
 * a recent chip for it. A format that does not name its codec gets a chance.
 */
const PLAYABLE_CODEC = '^(avc|h264|vp0?9)';

/** The parts of yt-dlp's description of a video that are used here. */
interface VideoInfo {
  _type?: string;
  title?: string;
  webpage_url?: string;
  live_status?: string | null;
  formats?: Format[];
}

/** In yt-dlp, "none" means that there is no such stream, null that nobody knows. */
interface Format {
  vcodec?: string | null;
  width?: number | null;
  height?: number | null;
}

export function ytDlpDownloader(options: YtDlpOptions): Downloader {
  return {
    async inspect(link, { workDir }) {
      let output = '';
      await runYtDlp(options, ['-J', '--flat-playlist', '--', link], {
        workDir,
        signal: AbortSignal.timeout(INSPECT_TIMEOUT_MS),
        onLine: (line) => (output += line),
      });
      return readVideo(JSON.parse(output), link);
    },

    async download({ link, quality, workDir, signal, onProgress }) {
      let file: string | undefined;
      const readProgress = progressReader(onProgress);
      await runYtDlp(options, [...downloadArgs(quality, workDir), '--', link], {
        workDir,
        signal,
        onLine: (line) => {
          if (line.startsWith('FILE ')) file = JSON.parse(line.slice(5));
          else readProgress(line);
        },
      });
      if (file === undefined) throw new Error('yt-dlp did not say where the file is');
      return file;
    },
  };
}

function downloadArgs(quality: Quality, workDir: string): string[] {
  return [
    ...['-f', formatSelector(quality)],
    // Within the chosen size: the original language, no HDR, H.264 where it exists, stereo AAC.
    ...['-S', 'lang,hdr:SDR,vcodec:h264,fps,channels:2,acodec:aac'],
    ...['--merge-output-format', 'mp4', '--remux-video', 'mp4'],
    // A fixed name: the title of the video never becomes a path.
    ...['-P', workDir, '-o', 'source.%(ext)s'],
    ...['--newline', '--no-color', '--progress', '--progress-delta', '0.5'],
    '--progress-template',
    'download:DL %(progress.{downloaded_bytes,total_bytes,total_bytes_estimate,fragment_index,fragment_count})j %(info.format_id)j',
    ...['--print', 'before_dl:PLAN %(requested_formats.:.{format_id,filesize,filesize_approx})j'],
    ...['--print', 'after_move:FILE %(filepath)j'],
  ];
}

/**
 * The name sites give to a picture size: 1080 for 1920x1080, and also for a
 * wide 1920x804, a 4:3 1440x1080 and a vertical 1080x1920. It is the height of
 * the smallest 16:9 picture, upright or not, that the size fits in.
 */
function qualityOf(width: number, height: number): number {
  const [short, long] = [Math.min(width, height), Math.max(width, height)];
  return Math.max(short, Math.round((long * 9) / 16));
}

/** The shortest long side that is enough for this quality, by itself. */
function longSideFrom(quality: number): number {
  return Math.ceil((16 * quality - 8) / 9);
}

/**
 * The formats that `qualityOf` gives this quality, each with the best sound if
 * it has none. A filter of yt-dlp compares one side at a time with a number.
 */
function formatSelector(quality: Quality): string {
  if (quality === null) return 'bv*+ba/b';
  const [from, end] = [longSideFrom(quality), longSideFrom(quality + 1)];
  const sizes = [
    // The short side gives the name. A format that tells only its height counts as one of these.
    `[height=${quality}][width>=?${quality}][width<?${end}]`,
    `[width=${quality}][height>${quality}][height<${end}]`,
    // The long side does.
    `[width>=${from}][width<${end}][height<${quality}]`,
    `[height>=${from}][height<${end}][width<${quality}]`,
  ];
  const videos = sizes.map((size) => `bv*${size}[vcodec~=?'${PLAYABLE_CODEC}']`);
  return [...videos.map((video) => `${video}+ba`), ...videos].join('/');
}

/** Runs yt-dlp to its end. Throws a DownloadError with the reason when it fails. */
async function runYtDlp(
  { ytDlpPath, ffmpegPath, cookiesFile }: YtDlpOptions,
  args: string[],
  run: Pick<DownloadRequest, 'workDir' | 'signal'> & { onLine(line: string): void },
): Promise<void> {
  const cookies = new CookiesFile(cookiesFile);
  const cookiesCopy = await cookies.copyInto(run.workDir);
  const commonArgs = [
    // Only what is written here counts, whatever is set up on this machine.
    ...['--ignore-config', '--no-plugin-dirs'],
    // YouTube needs a JavaScript runtime: use the one that runs this server.
    ...['--no-js-runtimes', '--js-runtimes', `node:${process.execPath}`],
    ...['--socket-timeout', '15', '--no-playlist'],
    ...(ffmpegPath.includes('/') ? ['--ffmpeg-location', ffmpegPath] : []),
    ...(cookiesCopy === null ? [] : ['--cookies', cookiesCopy]),
  ];
  const { exitCode, stderr } = await runProgram(ytDlpPath, [...commonArgs, ...args], {
    // Temporary files too stay in the data folder.
    env: { ...process.env, TMPDIR: run.workDir },
    signal: run.signal,
    onLine: run.onLine,
  })
    .catch((error: unknown) => {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new DownloadError('yt-dlp cannot be run on the server');
      }
      if ((error as Error).name === 'TimeoutError') {
        throw new DownloadError('The site took too long to answer');
      }
      throw error;
    })
    .finally(() => cookiesCopy !== null && rm(cookiesCopy, { force: true }));
  if (exitCode !== 0) {
    // Looked for everywhere: yt-dlp does not catch all of its own errors.
    if (isDiskFull(stderr)) throw new DownloadError(DISK_FULL);
    // Nothing else of `stderr` may be shown or logged: it can quote the cookies file.
    const error = stderr.split('\n').findLast((line) => line.startsWith('ERROR: ')) ?? '';
    throw new DownloadError(readSignInReason(error, await cookies.status()) ?? readReason(error));
  }
}

/** What to tell when the site wants to know who is asking, or null when it is something else. */
function readSignInReason(error: string, cookies: CookiesStatus): string | null {
  // An account of one's own rarely opens a private video, whatever yt-dlp suggests.
  if (error.includes('Private video')) return null;
  // YouTube writes a curly apostrophe in "you're": look only at the words after it.
  const check = error.includes('not a bot')
    ? ', to check that you are not a bot'
    : error.includes('confirm your age')
      ? ', to check your age'
      : /\bsign in\b|Use --cookies/i.test(error)
        ? ''
        : null;
  return check === null ? null : `The site asks for a sign-in${check}. ${COOKIES_ADVICE[cookies]}`;
}

const COOKIES_ADVICE: Record<CookiesStatus, string> = {
  none: 'To download it, give youcrop a cookies file: set YOUCROP_COOKIES as explained in docs/cookies.md',
  loaded:
    'The cookies file did not help: its cookies may have expired, so export them again as explained in docs/cookies.md',
  unusable: 'The cookies file cannot be used: see docs/cookies.md for what it must look like',
};

/** The error without what only makes sense on a command line. */
function readReason(line: string): string {
  const reason = line
    .replace(/^ERROR: (\[[^\]]+\] ([^\s:]+: )?)?/, '')
    .replace(/\s*(Use --|\(caused by|; please report this issue).*$/, '');
  return reason || 'The site gave no reason for the failure';
}

function readVideo(info: VideoInfo, link: string): LinkedVideo {
  if (info._type === 'playlist') {
    throw new DownloadError('This link is a playlist; paste the link of one video');
  }
  if (['is_live', 'is_upcoming', 'post_live'].includes(info.live_status ?? '')) {
    throw new DownloadError('This video is live; try again once the broadcast is over');
  }
  const qualities = readQualities(info.formats ?? []);
  return {
    link: /^https?:/.test(info.webpage_url ?? '') ? info.webpage_url! : link,
    title: info.title || 'Untitled video',
    qualities,
    defaultQuality:
      qualities.find((quality) => quality === null || quality <= 1080) ?? qualities.at(-1)!,
  };
}

function readQualities(formats: Format[]): Quality[] {
  const videos = formats.filter((format) => format.vcodec !== 'none');
  const sized = videos.filter((format) => format.height);
  // Nothing says how big the picture is, as with a plain link to a file.
  if (sized.length === 0 && videos.length > 0) return [null];

  const playable = sized.filter(({ vcodec }) => !vcodec || new RegExp(PLAYABLE_CODEC).test(vcodec));
  if (playable.length === 0) {
    throw new DownloadError('This video has no format that browsers can play');
  }
  const qualities = playable.map(({ width, height }) =>
    width ? qualityOf(width, height!) : height!,
  );
  return [...new Set(qualities)].sort((a, b) => b - a);
}

interface FormatPlan {
  format_id: string;
  filesize?: number | null;
  filesize_approx?: number | null;
}

/**
 * Turns yt-dlp's output into one progress. Picture and sound are downloaded one
 * after the other, each counted from zero, so each weighs as much as its size.
 */
function progressReader(onProgress: (progress: number | null) => void): (line: string) => void {
  let plan: FormatPlan[] = [];

  return (line) => {
    if (line.startsWith('PLAN [')) plan = JSON.parse(line.slice(5));
    const [, progressJson, idJson] = /^DL (\{.*\}) (".*")$/.exec(line) ?? [];
    if (progressJson === undefined || idJson === undefined) return;

    const done = readShare(JSON.parse(progressJson));
    if (done === null) return;
    const sizes = plan.map((format) => format.filesize ?? format.filesize_approx ?? 0);
    const weights = sizes.every((size) => size > 0) ? sizes : sizes.map(() => 1);
    const current = plan.findIndex((format) => format.format_id === JSON.parse(idJson));
    // A single file is not in the plan: its own progress is the whole.
    if (current === -1) return onProgress(done);
    onProgress((sum(weights.slice(0, current)) + done * weights[current]!) / sum(weights));
  };
}

/** How much of one file is there, from 0 to 1, or null when nothing tells. */
function readShare(progress: Record<string, number | null | undefined>): number | null {
  // First the fragments: the estimated size starts far too low.
  const { fragment_index, fragment_count, downloaded_bytes } = progress;
  if (fragment_count) return Math.min((fragment_index ?? 0) / fragment_count, 1);
  const total = progress.total_bytes ?? progress.total_bytes_estimate;
  return total ? Math.min((downloaded_bytes ?? 0) / total, 1) : null;
}

function sum(numbers: number[]): number {
  return numbers.reduce((total, number) => total + number, 0);
}
