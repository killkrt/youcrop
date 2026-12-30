import type { SourceCopy } from '../shared/project.ts';
import { DownloadError, type Downloader } from './downloader.ts';
import type { Jobs } from './jobs.ts';
import { makeThumbnail, probeMp4 } from './media.ts';
import type { ProjectStore, StoredProject } from './project-store.ts';
import type { WorkDirs } from './work-dirs.ts';

/** The ones that Chrome, Safari and Firefox all play inside an MP4. */
const PLAYABLE_CODECS = ['h264', 'vp9'];

export interface SourceDownloadsOptions {
  downloader: Downloader;
  ffmpegPath: string;
  ffprobePath: string;
  jobs: Jobs;
  projects: ProjectStore;
  workDirs: WorkDirs;
}

/** The jobs that bring a Project's Source to the server. */
export class SourceDownloads {
  readonly #options: SourceDownloadsOptions;

  constructor(options: SourceDownloadsOptions) {
    this.#options = options;
  }

  /** Starts the download, unless it is already running. */
  start({ id, source }: StoredProject): boolean {
    const { downloader, ffmpegPath, ffprobePath, jobs, projects, workDirs } = this.#options;
    return jobs.start(jobKey(id), async ({ signal, onProgress }) => {
      try {
        await workDirs.use(async (workDir) => {
          const { link, quality } = source;
          const file = await downloader.download({ link, quality, workDir, signal, onProgress });
          const { media, videoCodec } = await probeMp4(ffprobePath, file);
          if (!PLAYABLE_CODECS.includes(videoCodec)) {
            throw new DownloadError(
              `Browsers cannot play this video (its format is ${videoCodec})`,
            );
          }
          const { duration } = media;
          const thumbnail = await makeThumbnail(ffmpegPath, { file, duration, workDir, signal });
          await projects.addSourceCopy(id, { file, media, thumbnail });
        });
      } catch (error) {
        // Stopped on purpose: that is not an outcome to record.
        if (signal.aborted) return;
        await projects.setDownloadError(id, messageFor(error));
      }
    });
  }

  /** Stops the Project's download, if it is running, and waits until it has ended. */
  stop(id: string): Promise<void> {
    return this.#options.jobs.stop(jobKey(id));
  }

  /** Where the Source copy stands. */
  stateOf({ id, source }: Pick<StoredProject, 'id' | 'source'>): SourceCopy {
    if (source.media !== null) return { status: 'ready', media: source.media };
    const job = this.#options.jobs.get(jobKey(id));
    if (job !== undefined) return { status: 'downloading', progress: job.progress };
    // Neither done, nor running, nor failed: the server stopped in the middle.
    return { status: 'failed', message: source.error ?? 'The download was interrupted' };
  }
}

function messageFor(error: unknown): string {
  if (error instanceof DownloadError) return error.message;
  console.error('A download failed:', error);
  return 'Something went wrong on the server; its log has the details';
}

function jobKey(projectId: string): string {
  return `download:${projectId}`;
}
