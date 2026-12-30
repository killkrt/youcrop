import type { SourceCopy } from '../shared/project.ts';
import { DownloadError, type Downloader } from './downloader.ts';
import type { Jobs, JobState } from './jobs.ts';
import { makeThumbnail, probeMp4 } from './media.ts';
import type { ProjectStore, StoredProject, StoredSource } from './project-store.ts';
import { cancelJob, retryJob, runRecorded, type StoredJob } from './stored-job.ts';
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
    return jobs.start(id, ({ signal, onProgress }) =>
      runRecorded(this.#job(id), signal, () =>
        workDirs.use(async (workDir) => {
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
        }),
      ),
    );
  }

  /** Starts a failed or cancelled download again, at the end of the queue. */
  retry(id: string): Promise<StoredProject> {
    return retryJob(this.#job(id), {
      isDone: ({ media }) => media !== null,
      done: 'The Source is already here',
      inQueue: 'The download is already running or waiting',
      start: (project) => this.start(project),
    });
  }

  /**
   * Cancels a download, running or waiting. One that has just ended, well or
   * not, stays as it is.
   */
  async cancel(id: string): Promise<StoredProject> {
    await cancelJob(this.#job(id));
    return this.#options.projects.read(id);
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

  #job(id: string): StoredJob<StoredSource> {
    const { jobs, projects } = this.#options;
    return { jobs, key: id, update: (change) => projects.updateSource(id, change) };
  }
}
