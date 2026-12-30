import { randomUUID } from 'node:crypto';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { Export, ExportState, ExportType, NewExport } from '../shared/exports.ts';
import { cutTogether, MP4, type OutputFormat } from './cut.ts';
import { HttpError } from './http-error.ts';
import type { Jobs } from './jobs.ts';
import { probeDuration } from './media.ts';
import {
  findExport,
  type ProjectStore,
  type StoredExport,
  type StoredProject,
} from './project-store.ts';
import { acceptSegments } from './segments.ts';
import type { WorkDirs } from './work-dirs.ts';

const FORMATS: Record<ExportType, OutputFormat> = { video: MP4 };

export interface ExportJobsOptions {
  ffmpegPath: string;
  ffprobePath: string;
  jobs: Jobs;
  projects: ProjectStore;
  workDirs: WorkDirs;
}

/** A Project's Exports, and the jobs that make them. */
export class ExportJobs {
  readonly #options: ExportJobsOptions;
  /** The Project of each running Export, by the Export's id. */
  readonly #projectOf = new Map<string, string>();

  constructor(options: ExportJobsOptions) {
    this.#options = options;
  }

  /** The Project's Exports, newest first. */
  async list(projectId: string): Promise<Export[]> {
    // Looked up before the data file is read: a job that ends in between has left
    // its result in neither the old data nor the running jobs.
    const running = new Set(this.#projectOf.keys());
    const { exports } = await this.#options.projects.read(projectId);
    return exports.map((stored) => this.#toExport(stored, running)).reverse();
  }

  /** Adds an Export of these Segments to the Project and starts making it. */
  async create(projectId: string, { type, segments }: NewExport): Promise<Export> {
    const added: StoredExport = {
      id: randomUUID(),
      type,
      createdAt: new Date().toISOString(),
      segments,
      file: null,
      error: null,
    };
    const project = await this.#options.projects.update(projectId, (project) => {
      acceptSegments(project, segments);
      if (segments.length === 0) throw new HttpError(400, 'There are no Segments to export');
      return { ...project, exports: [...project.exports, added] };
    });
    this.#start(project, added);
    return this.#toExport(added);
  }

  /** Makes a failed Export again, from the Segments it had. */
  async retry(projectId: string, exportId: string): Promise<Export> {
    const project = await this.#options.projects.updateExport(projectId, exportId, (stored) => {
      if (stored.file !== null) throw new HttpError(409, 'This Export is already done');
      if (this.#projectOf.has(exportId)) throw alreadyRunning();
      // Forget the old reason: if the server stops now, it is no longer the right one.
      return { ...stored, error: null };
    });
    const stored = findExport(project, exportId);
    if (!this.#start(project, stored)) throw alreadyRunning();
    return this.#toExport(stored);
  }

  /** Deletes an Export with its file, also while it is being made. */
  async delete(projectId: string, exportId: string): Promise<void> {
    await this.#stop(exportId);
    await this.#options.projects.deleteExport(projectId, exportId);
    // A retry asked in the meantime may have started it again, now for nothing.
    await this.#stop(exportId);
  }

  /** Stops every running Export of a Project and waits until they have ended. */
  async stopAllOf(projectId: string): Promise<void> {
    const running = [...this.#projectOf].filter(([, project]) => project === projectId);
    await Promise.all(running.map(([exportId]) => this.#stop(exportId)));
  }

  /** The finished file, and what the user's copy of it is named after. */
  async file(
    projectId: string,
    exportId: string,
  ): Promise<{ folder: string; file: string; title: string; extension: string }> {
    const { projects } = this.#options;
    const project = await projects.read(projectId);
    const { type, file } = findExport(project, exportId);
    if (file === null) throw new HttpError(404, 'This Export has no file yet');
    return {
      folder: projects.exportsFolder(projectId),
      file: file.name,
      title: project.title,
      extension: FORMATS[type].extension,
    };
  }

  #start(project: StoredProject, { id, type, segments }: StoredExport): boolean {
    const { ffmpegPath, ffprobePath, jobs, projects, workDirs } = this.#options;
    const { media } = project.source;
    if (media === null) throw new HttpError(409, 'The Source is not here yet');
    const { folder, file } = projects.sourceCopy(project.id);
    const started = jobs.start(jobKey(id), async ({ signal, onProgress }) => {
      try {
        await workDirs.use(async (workDir) => {
          const path = await cutTogether({
            ffmpegPath,
            source: join(folder, file),
            media,
            segments,
            format: FORMATS[type],
            workDir,
            signal,
            onProgress,
          });
          const [duration, { size }] = await Promise.all([
            probeDuration(ffprobePath, path),
            stat(path),
          ]);
          await projects.addExportFile(project.id, id, { path, duration, size });
        });
      } catch (error) {
        // Stopped on purpose: that is not an outcome to record.
        if (signal.aborted) return;
        const message = messageFor(error);
        await projects.updateExport(project.id, id, (stored) => ({ ...stored, error: message }));
      } finally {
        this.#projectOf.delete(id);
      }
    });
    if (started) this.#projectOf.set(id, project.id);
    return started;
  }

  #stop(exportId: string): Promise<void> {
    return this.#options.jobs.stop(jobKey(exportId));
  }

  #toExport(stored: StoredExport, wasRunning: ReadonlySet<string> = new Set()): Export {
    const { id, type, createdAt } = stored;
    return { id, type, createdAt, state: this.#stateOf(stored, wasRunning) };
  }

  #stateOf({ id, file, error }: StoredExport, wasRunning: ReadonlySet<string>): ExportState {
    if (file !== null) return { status: 'ready', duration: file.duration, size: file.size };
    if (error !== null) return { status: 'failed', message: error };
    const job = this.#options.jobs.get(jobKey(id));
    if (job !== undefined) return { status: 'running', progress: job.progress };
    if (wasRunning.has(id)) return { status: 'running', progress: 1 };
    // Neither done, nor running, nor failed: the server stopped in the middle.
    return { status: 'failed', message: 'The Export was interrupted' };
  }
}

function messageFor(error: unknown): string {
  console.error('An Export failed:', error);
  if (/no space left on device/i.test(String(error))) return 'The disk of the server is full';
  return 'Something went wrong on the server; its log has the details';
}

function alreadyRunning(): HttpError {
  return new HttpError(409, 'This Export is already running');
}

function jobKey(exportId: string): string {
  return `export:${exportId}`;
}
