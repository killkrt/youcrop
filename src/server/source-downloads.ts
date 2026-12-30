import type { SourceCopy } from '../shared/project.ts';
import { DownloadError, type Downloader } from './downloader.ts';
import { HttpError } from './http-error.ts';
import type { Jobs, JobState } from './jobs.ts';
import { makeThumbnail, probeMp4 } from './media.ts';
import type { ProjectStore, StoredProject } from './project-store.ts';
import type { WorkDirs } from './work-dirs.ts';

/** The ones that Chrome, Safari and Firefox all play inside an MP4. */
const PLAYABLE_CODECS = ['h264', 'vp9'];

export interface SourceDownloadsOptions {
  downloader: Downloader;
  ffmpegPath: string;
  ffprobePath: string;
  /** The queue of the downloads. The key of each is its Project's id. */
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

  /** Starts the download, or puts it in the queue, unless it is already there. */
  start({ id, source }: StoredProject): boolean {
    const { downloader, ffmpegPath, ffprobePath, jobs, projects, workDirs } = this.#options;
    return jobs.start(id, async ({ signal, onProgress }) => {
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
        const message = messageFor(error);
        await projects.updateSource(id, (source) => ({
          ...source,
          error: message,
          cancelled: false,
        }));
      }
    });
  }

  /** Starts a failed or cancelled download again, at the end of the queue. */
  async retry(id: string): Promise<StoredProject> {
    const { jobs, projects } = this.#options;
    const inQueue = () => new HttpError(409, 'The download is already running or waiting');
    const project = await projects.updateSource(id, (source) => {
      if (source.media !== null) throw new HttpError(409, 'The Source is already here');
      if (jobs.get(id) !== undefined) throw inQueue();
      // Forget how the last one ended: if the server stops now, that is no longer right.
      return { ...source, error: null, cancelled: false };
    });
    if (!this.start(project)) throw inQueue();
    return project;
  }

  /**
   * Cancels a download, running or waiting. One that has just ended, well or
   * not, stays as it is.
   */
  async cancel(id: string): Promise<StoredProject> {
    const { jobs, projects } = this.#options;
    // Recorded first: once the job is gone, only this tells it from an interrupted one.
    const { source } = await projects.updateSource(id, (source) =>
      jobs.get(id) === undefined ? source : { ...source, cancelled: true },
    );
    if (source.cancelled) await jobs.stop(id);
    return projects.read(id);
  }

  /** Stops the Project's download, running or waiting, and waits until it has ended. */
  stop(id: string): Promise<void> {
    return this.#options.jobs.stop(id);
  }

  /** Where every download of the queue stands now, by the id of its Project. */
  states(): ReadonlyMap<string, JobState> {
    return this.#options.jobs.states();
  }

  /**
   * Where the Source copy stands. `before` is what `states` said before the
   * Project was read: a download that ends in between has left its result in
   * neither the old data nor the queue.
   */
  stateOf(
    { id, source }: Pick<StoredProject, 'id' | 'source'>,
    before?: ReadonlyMap<string, JobState>,
  ): SourceCopy {
    if (source.media !== null) return { status: 'ready', media: source.media };
    const job = this.#options.jobs.get(id) ?? before?.get(id);
    if (job?.status === 'waiting') return job;
    if (job !== undefined) return { status: 'downloading', progress: job.progress };
    if (source.cancelled) return { status: 'cancelled' };
    // Neither done, nor in the queue, nor failed: the server stopped in the meantime.
    return { status: 'failed', message: source.error ?? 'The download was interrupted' };
  }
}

function messageFor(error: unknown): string {
  if (error instanceof DownloadError) return error.message;
  console.error('A download failed:', error);
  return 'Something went wrong on the server; its log has the details';
}
