import { randomUUID } from 'node:crypto';
import { stat } from 'node:fs/promises';
import { extname, join } from 'node:path';
import type { Export, ExportState, NewExport } from '../shared/exports.ts';
import { timeOf } from '../shared/frames.ts';
import { sum } from '../shared/sum.ts';
import { LONGEST_WHATSAPP_SECONDS } from '../shared/video-quality.ts';
import { cutTogether } from './cut.ts';
import { formatOf } from './formats.ts';
import { HttpError } from './http-error.ts';
import type { Jobs, JobState } from './jobs.ts';
import { probeDuration } from './media.ts';
import {
  findExport,
  type ProjectStore,
  type StoredExport,
  type StoredProject,
} from './project-store.ts';
import { acceptSegments } from './segments.ts';
import { cancelJob, retryJob, runRecorded, type StoredJob } from './stored-job.ts';
import type { WorkDirs } from './work-dirs.ts';

export interface ExportJobsOptions {
  ffmpegPath: string;
  ffprobePath: string;
  /** The queue of the Exports of all Projects. */
  jobs: Jobs;
  projects: ProjectStore;
  workDirs: WorkDirs;
}

/** A Project's Exports, and the jobs that make them. */
export class ExportJobs {
  readonly #options: ExportJobsOptions;

  constructor(options: ExportJobsOptions) {
    this.#options = options;
  }

  /** The Project's Exports, newest first. */
  async list(projectId: string): Promise<Export[]> {
    // Looked up before the data file is read: a job that ends in between has left
    // its result in neither the old data nor the queue.
    const before = this.#options.jobs.states();
    const { exports } = await this.#options.projects.read(projectId);
    return exports.map((stored) => this.#toExport(projectId, stored, before)).reverse();
  }

  /** Adds an Export of these Segments to the Project and starts making it, or puts it in the queue. */
  async create(projectId: string, newExport: NewExport): Promise<Export> {
    const { type, gifSize, videoQuality = 'original', segments } = newExport;
    const added: StoredExport = {
      id: randomUUID(),
      type,
      ...(type === 'gif' && { gifSize }),
      ...(type === 'video' && { videoQuality }),
      createdAt: new Date().toISOString(),
      segments,
      file: null,
      error: null,
    };
    const project = await this.#options.projects.update(projectId, (project) => {
      acceptSegments(project, segments);
      if (segments.length === 0) throw new HttpError(400, 'There are no Segments to export');
      if (type === 'audio' && project.source.media?.hasAudio === false) {
        throw new HttpError(400, 'This Source has no sound, so it cannot be exported as audio');
      }
      const { media } = project.source;
      if (added.videoQuality === 'whatsapp' && media !== null) {
        const seconds = timeOf(media, sum(segments.map(({ start, end }) => end - start)));
        if (seconds > LONGEST_WHATSAPP_SECONDS) {
          const minutes = LONGEST_WHATSAPP_SECONDS / 60;
          throw new HttpError(400, `A video for WhatsApp can last ${minutes} minutes at most`);
        }
      }
      return { ...project, exports: [...project.exports, added] };
    });
    this.#start(project, added);
    return this.#toExport(projectId, added);
  }

  /** Makes a failed or cancelled Export again, at the end of the queue, from the Segments it had. */
  async retry(projectId: string, exportId: string): Promise<Export> {
    const project = await retryJob(this.#job(projectId, exportId), {
      isDone: ({ file }) => file !== null,
      done: 'This Export is already done',
      inQueue: 'This Export is already running or waiting',
      start: (project) => this.#start(project, findExport(project, exportId)),
    });
    return this.#toExport(projectId, findExport(project, exportId));
  }

  /**
   * Cancels an Export, running or waiting. One that has just ended, well or
   * not, stays as it is.
   */
  async cancel(projectId: string, exportId: string): Promise<Export> {
    await cancelJob(this.#job(projectId, exportId));
    const project = await this.#options.projects.read(projectId);
    return this.#toExport(projectId, findExport(project, exportId));
  }

  /** Deletes an Export with its file, also while it is being made. */
  async delete(projectId: string, exportId: string): Promise<void> {
    const { jobs, projects } = this.#options;
    await jobs.stop(jobKey(projectId, exportId));
    await projects.deleteExport(projectId, exportId);
    // A retry asked in the meantime may have started it again, now for nothing.
    await jobs.stop(jobKey(projectId, exportId));
  }

  /** Stops every Export of a Project, running or waiting, and waits until they have ended. */
  stopAllOf(projectId: string): Promise<void> {
    return this.#options.jobs.stopAll(jobKey(projectId, ''));
  }

  /** The finished file, and what the user's copy of it is named after. */
  async file(
    projectId: string,
    exportId: string,
  ): Promise<{ folder: string; file: string; title: string; extension: string }> {
    const { projects } = this.#options;
    const project = await projects.read(projectId);
    const { file } = findExport(project, exportId);
    if (file === null) throw new HttpError(404, 'This Export has no file yet');
    return {
      folder: projects.exportsFolder(projectId),
      file: file.name,
      title: project.title,
      extension: extname(file.name).slice(1),
    };
  }

  #start(project: StoredProject, stored: StoredExport): boolean {
    const { id, segments } = stored;
    const { ffmpegPath, ffprobePath, jobs, projects, workDirs } = this.#options;
    const { media } = project.source;
    if (media === null) throw new HttpError(409, 'The Source is not here yet');
    const { folder, file } = projects.sourceCopy(project.id);
    return jobs.start(jobKey(project.id, id), ({ signal, onProgress }) =>
      runRecorded(this.#job(project.id, id), signal, () =>
        workDirs.use(async (workDir) => {
          const path = await cutTogether({
            ffmpegPath,
            source: join(folder, file),
            media,
            segments,
            format: formatOf(stored, media),
            workDir,
            signal,
            onProgress,
          });
          const [duration, { size }] = await Promise.all([
            probeDuration(ffprobePath, path),
            stat(path),
          ]);
          await projects.addExportFile(project.id, id, { path, duration, size });
        }),
      ),
    );
  }

  #job(projectId: string, exportId: string): StoredJob<StoredExport> {
    const { jobs, projects } = this.#options;
    return {
      jobs,
      key: jobKey(projectId, exportId),
      update: (change) => projects.updateExport(projectId, exportId, change),
    };
  }

  /** `before` is where the jobs stood before `stored` was read. */
  #toExport(
    projectId: string,
    stored: StoredExport,
    before?: ReadonlyMap<string, JobState>,
  ): Export {
    const { id, type, gifSize, createdAt, segments } = stored;
    const videoQuality = type === 'video' ? (stored.videoQuality ?? 'original') : undefined;
    const key = jobKey(projectId, id);
    const job = this.#options.jobs.get(key) ?? before?.get(key);
    const state = stateOf(stored, job);
    return { id, type, gifSize, videoQuality, createdAt, segments, state };
  }
}

function stateOf({ file, error, cancelled }: StoredExport, job: JobState | undefined): ExportState {
  if (file !== null) return { status: 'ready', duration: file.duration, size: file.size };
  if (error !== null) return { status: 'failed', message: error };
  if (job !== undefined) return job;
  if (cancelled) return { status: 'cancelled' };
  // Neither done, nor in the queue, nor failed: the server stopped in the meantime.
  return { status: 'failed', message: 'The Export was interrupted' };
}

/** The keys of a Project's Exports all start with its id. */
function jobKey(projectId: string, exportId: string): string {
  return `${projectId}/${exportId}`;
}
