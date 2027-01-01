import { createWriteStream } from 'node:fs';
import { join, parse } from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { DISK_FULL, isDiskFull } from './disk-full.ts';
import { HttpError } from './http-error.ts';
import type { ProjectStore, StoredProject } from './project-store.ts';
import { probeUpload } from './uploaded-video.ts';
import type { WorkDirs } from './work-dirs.ts';

export interface UploadsOptions {
  ffprobePath: string;
  projects: ProjectStore;
  workDirs: WorkDirs;
}

/** Turns the files sent by the user into Projects. */
export class Uploads {
  readonly #options: UploadsOptions;

  constructor(options: UploadsOptions) {
    this.#options = options;
  }

  /**
   * Receives a file and creates its Project, named after the file. Nothing is
   * left of a file that does not arrive whole, or that is not a video.
   */
  receive(fileName: string, content: Readable): Promise<StoredProject> {
    const { ffprobePath, projects, workDirs } = this.#options;
    return workDirs.use(async (workDir) => {
      const file = join(workDir, 'upload');
      await save(content, file);
      await probeUpload(ffprobePath, file);
      return projects.create({ title: titleOf(fileName), link: null, quality: null }, file);
    });
  }
}

async function save(content: Readable, path: string): Promise<void> {
  try {
    // Without this option a failed write would close the connection, and the user never know why.
    await pipeline(content.iterator({ destroyOnReturn: false }), createWriteStream(path));
  } catch (error) {
    // Browsers read the answer only once they have sent everything.
    content.resume();
    throw isDiskFull(error) ? new HttpError(507, DISK_FULL) : error;
  }
}

/** The file's name without its extension. macOS writes accents as separate characters: join them. */
function titleOf(fileName: string): string {
  return parse(fileName.normalize()).name.trim() || 'Untitled video';
}
