import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Media, Quality } from '../shared/project.ts';
import type { Segment } from '../shared/segments.ts';
import { HttpError } from './http-error.ts';

/** The content of a Project's data file. */
export interface StoredProject {
  id: string;
  title: string;
  createdAt: string;
  source: {
    link: string;
    quality: Quality;
    /** Facts about the Source copy, or null until there is one. */
    media: Media | null;
    /** Why the last download failed, or null. */
    error: string | null;
  };
  /** In time order. */
  segments: readonly Segment[];
}

const DATA_FILE = 'project.json';
const SOURCE_FILE = 'source.mp4';

/** The Projects on disk: one folder each, named by id (ADR-0002). */
export class ProjectStore {
  readonly #root: string;
  #lastUpdate: Promise<unknown> = Promise.resolve();

  constructor(dataDir: string) {
    this.#root = join(dataDir, 'projects');
  }

  async create(video: { title: string; link: string; quality: Quality }): Promise<StoredProject> {
    const project: StoredProject = {
      id: randomUUID(),
      title: video.title,
      createdAt: new Date().toISOString(),
      source: { link: video.link, quality: video.quality, media: null, error: null },
      segments: [],
    };
    await mkdir(this.folder(project.id), { recursive: true });
    await this.#write(project);
    return project;
  }

  /** Throws a 404 when there is no such Project. */
  async read(id: string): Promise<StoredProject> {
    try {
      const project = JSON.parse(await readFile(join(this.folder(id), DATA_FILE), 'utf8'));
      // Projects saved by the first versions have no Segments.
      return { ...project, segments: project.segments ?? [] };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw notFound();
      throw error;
    }
  }

  /** Updates run one after the other, so none is lost. */
  update(id: string, change: (project: StoredProject) => StoredProject): Promise<StoredProject> {
    const update = this.#lastUpdate.then(async () => {
      const project = change(await this.read(id));
      await this.#write(project);
      return project;
    });
    this.#lastUpdate = update.catch(() => {});
    return update;
  }

  /** Moves a finished file into the Project as its Source copy. */
  async addSourceCopy(id: string, file: string, media: Media): Promise<void> {
    await rename(file, join(this.folder(id), SOURCE_FILE));
    await this.update(id, (project) => ({
      ...project,
      source: { ...project.source, media, error: null },
    }));
  }

  async setDownloadError(id: string, error: string | null): Promise<StoredProject> {
    return this.update(id, (project) => ({ ...project, source: { ...project.source, error } }));
  }

  /** The Source copy's folder and file name. The file is there only once `media` is. */
  sourceCopy(id: string): { folder: string; file: string } {
    return { folder: this.folder(id), file: SOURCE_FILE };
  }

  /** Ids come from the outside: only a well-formed one may become a path. */
  folder(id: string): string {
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) throw notFound();
    return join(this.#root, id);
  }

  /** Writes aside and renames, so a crash never leaves half a data file. */
  async #write(project: StoredProject): Promise<void> {
    const path = join(this.folder(project.id), DATA_FILE);
    await writeFile(`${path}.new`, `${JSON.stringify(project, null, 2)}\n`);
    await rename(`${path}.new`, path);
  }
}

function notFound(): HttpError {
  return new HttpError(404, 'This Project does not exist');
}
