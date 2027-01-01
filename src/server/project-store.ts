import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { extname, join, parse } from 'node:path';
import type { ExportType, GifSize, VideoQuality } from '../shared/exports.ts';
import type { Media, Quality } from '../shared/project.ts';
import type { Segment } from '../shared/segments.ts';
import { sum } from '../shared/sum.ts';
import { HttpError } from './http-error.ts';
import type { StoredEnd } from './stored-job.ts';
import type { WorkDirs } from './work-dirs.ts';

/** The content of a Project's data file. */
export interface StoredProject {
  id: string;
  title: string;
  createdAt: string;
  source: StoredSource;
  /** In time order. */
  segments: readonly Segment[];
  /** Oldest first. */
  exports: readonly StoredExport[];
}

export interface StoredSource extends StoredEnd {
  /** Null when the user uploaded the file. */
  link: string | null;
  quality: Quality;
  /** Facts about the Source copy, or null until there is one. */
  media: Media | null;
}

export interface StoredExport extends StoredEnd {
  id: string;
  type: ExportType;
  /** Only a GIF has it. */
  gifSize?: GifSize;
  /** Only a video has it, and not one from the first versions, which is an original one. */
  videoQuality?: VideoQuality;
  createdAt: string;
  /** The Project's Segments when the user asked for the Export. */
  segments: readonly Segment[];
  /** Facts about the finished file, or null until there is one. Its size is in bytes. */
  file: { name: string; duration: number; size: number } | null;
}

const DATA_FILE = 'project.json';
const SOURCE_FILE = 'source.mp4';
const UPLOAD_FILE = 'upload';
const THUMBNAIL_FILE = 'thumbnail.jpg';
const EXPORTS_FOLDER = 'exports';

/** The Projects on disk: one folder each, named by id (ADR-0002). */
export class ProjectStore {
  readonly #root: string;
  readonly #workDirs: WorkDirs;
  #lastUpdate: Promise<unknown> = Promise.resolve();

  constructor(dataDir: string, workDirs: WorkDirs) {
    this.#root = join(dataDir, 'projects');
    this.#workDirs = workDirs;
  }

  /** Pass the file that the user uploaded, if the video comes from there: it moves into the Project. */
  async create(
    video: { title: string; link: string | null; quality: Quality },
    upload?: string,
  ): Promise<StoredProject> {
    const project: StoredProject = {
      id: randomUUID(),
      title: video.title,
      createdAt: new Date().toISOString(),
      source: { link: video.link, quality: video.quality, media: null, error: null },
      segments: [],
      exports: [],
    };
    const folder = this.folder(project.id);
    await mkdir(folder, { recursive: true });
    try {
      if (upload !== undefined) await rename(upload, join(folder, UPLOAD_FILE));
      await this.#write(project);
    } catch (error) {
      // Without a data file nobody would ever find it, or the space it takes.
      await rm(folder, { recursive: true, force: true });
      throw error;
    }
    return project;
  }

  /** Throws a 404 when there is no such Project. */
  async read(id: string): Promise<StoredProject> {
    try {
      const project = JSON.parse(await readFile(join(this.folder(id), DATA_FILE), 'utf8'));
      // Projects saved by the first versions have no Segments and no Exports.
      return { ...project, segments: project.segments ?? [], exports: project.exports ?? [] };
    } catch (error) {
      if (isMissing(error)) throw notFound();
      throw error;
    }
  }

  /**
   * Every Project, newest first. One that cannot be read is left out and
   * logged, so that it does not take the others with it.
   */
  async list(): Promise<StoredProject[]> {
    const names = await readdir(this.#root).catch((error: unknown) => {
      // The folder comes with the first Project.
      if (isMissing(error)) return [];
      throw error;
    });
    const projects = await Promise.all(names.filter(isId).map((id) => this.#readSound(id)));
    return projects
      .filter((project) => project !== null)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  /** What the Project's folder holds, all subfolders included. Sizes are in bytes. */
  async contents(id: string): Promise<{ diskSpace: number; hasThumbnail: boolean }> {
    const folder = this.folder(id);
    // What went away in the meantime, or cannot be read, counts as nothing.
    const names = await readdir(folder, { recursive: true }).catch((): string[] => []);
    const sizes = names.map((name) =>
      stat(join(folder, name)).then(
        (file) => (file.isFile() ? file.size : 0),
        () => 0,
      ),
    );
    const diskSpace = sum(await Promise.all(sizes));
    return { diskSpace, hasThumbnail: names.includes(THUMBNAIL_FILE) };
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

  /** Moves finished files into the Project: its Source copy and, if there is one, its thumbnail. */
  async addSourceCopy(
    id: string,
    { file, media, thumbnail }: { file: string; media: Media; thumbnail: string | null },
  ): Promise<void> {
    if (thumbnail !== null) await rename(thumbnail, join(this.folder(id), THUMBNAIL_FILE));
    await rename(file, join(this.folder(id), SOURCE_FILE));
    await this.update(id, (project) => ({
      ...project,
      source: { ...project.source, media, error: null, cancelled: false },
    }));
    // Only now: until the copy is recorded, a retry starts from the uploaded file.
    await this.#removeUpload(id);
  }

  updateSource(id: string, change: (source: StoredSource) => StoredSource): Promise<StoredProject> {
    return this.update(id, (project) => ({ ...project, source: change(project.source) }));
  }

  /** Changes one Export. Throws a 404 when it is not in the Project. */
  updateExport(
    id: string,
    exportId: string,
    change: (stored: StoredExport) => StoredExport,
  ): Promise<StoredProject> {
    return this.update(id, (project) => {
      const changed = change(findExport(project, exportId));
      const exports = project.exports.map((stored) => (stored.id === exportId ? changed : stored));
      return { ...project, exports };
    });
  }

  /** Moves the finished file of an Export into the Project. If it cannot be recorded, the file goes. */
  async addExportFile(
    id: string,
    exportId: string,
    { path, duration, size }: { path: string; duration: number; size: number },
  ): Promise<void> {
    const name = `${exportId}${extname(path)}`;
    const folder = this.exportsFolder(id);
    // Not recursive: that would bring back the folder of a deleted Project.
    await mkdir(folder).catch((error: unknown) => {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    });
    await rename(path, join(folder, name));
    try {
      await this.updateExport(id, exportId, (stored) => ({
        ...stored,
        file: { name, duration, size },
        error: null,
        cancelled: false,
      }));
    } catch (error) {
      await rm(join(folder, name), { force: true });
      throw error;
    }
  }

  /**
   * Removes what a server killed at the wrong moment left in the Projects: the
   * files of Exports that no data file knows, moved in but not recorded, and
   * uploaded files that already have their Source copy. Call it before any job starts.
   */
  async removeUnrecordedFiles(): Promise<void> {
    for (const { id, source, exports } of await this.list()) {
      if (source.media !== null) await this.#removeUpload(id);
      const folder = this.exportsFolder(id);
      const recorded = exports.map(({ file }) => file?.name);
      const names = await readdir(folder).catch((): string[] => []);
      for (const name of names) {
        // Only what the app has named: anything else was put there by the user.
        if (!isId(parse(name).name) || recorded.includes(name)) continue;
        await rm(join(folder, name), { force: true }).catch((error: unknown) =>
          console.error(`Cannot remove the unrecorded file ${name}:`, error),
        );
      }
    }
  }

  /** Removes an Export and its file. Stop its job first. */
  async deleteExport(id: string, exportId: string): Promise<void> {
    const { file } = findExport(await this.read(id), exportId);
    // The file goes first: if the server stops here, the Export can be deleted again.
    if (file !== null) await rm(join(this.exportsFolder(id), file.name), { force: true });
    await this.update(id, (project) => ({
      ...project,
      exports: project.exports.filter((stored) => stored.id !== exportId),
    }));
  }

  /** The folder with the files of the Project's finished Exports. */
  exportsFolder(id: string): string {
    return join(this.folder(id), EXPORTS_FOLDER);
  }

  /**
   * Removes the Project's folder. It leaves the Projects in one step, before
   * its files go one by one: a crash never leaves half a Project behind.
   * Stop the Project's jobs first.
   */
  async delete(id: string): Promise<void> {
    const folder = this.folder(id);
    await this.#workDirs.use(async (workDir) => {
      await rename(folder, join(workDir, 'project')).catch((error: unknown) => {
        throw isMissing(error) ? notFound() : error;
      });
    });
  }

  /** The Source copy's folder and file name. The file is there only once `media` is. */
  sourceCopy(id: string): { folder: string; file: string } {
    return { folder: this.folder(id), file: SOURCE_FILE };
  }

  /** The path of the file that the user uploaded. It is there until the Source copy is. */
  uploadedFile(id: string): string {
    return join(this.folder(id), UPLOAD_FILE);
  }

  /** The thumbnail's folder and file name. Not every Project has the file. */
  thumbnail(id: string): { folder: string; file: string } {
    return { folder: this.folder(id), file: THUMBNAIL_FILE };
  }

  /** Ids come from the outside: only a well-formed one may become a path. */
  folder(id: string): string {
    if (!isId(id)) throw notFound();
    return join(this.#root, id);
  }

  /** Only frees space: a Project is fine without, so a failure is only logged. */
  async #removeUpload(id: string): Promise<void> {
    await rm(this.uploadedFile(id), { force: true }).catch((error: unknown) =>
      console.error(`Cannot remove the uploaded file of the Project ${id}:`, error),
    );
  }

  /** The Project, or null when its data file is missing or damaged. */
  async #readSound(id: string): Promise<StoredProject | null> {
    try {
      const project = await this.read(id);
      if (project.id === id && isSound(project)) return project;
      throw new Error('The data file is incomplete');
    } catch (error) {
      // Without a data file it is a Project that is just being created or deleted.
      if (!(error instanceof HttpError)) console.error(`Cannot read the Project ${id}:`, error);
      return null;
    }
  }

  /** Writes aside and renames, so a crash never leaves half a data file. */
  async #write(project: StoredProject): Promise<void> {
    const path = join(this.folder(project.id), DATA_FILE);
    await writeFile(`${path}.new`, `${JSON.stringify(project, null, 2)}\n`);
    await rename(`${path}.new`, path);
  }
}

/** Throws a 404 when the Project has no such Export. */
export function findExport(project: StoredProject, exportId: string): StoredExport {
  const stored = project.exports.find(({ id }) => id === exportId);
  if (stored === undefined) throw new HttpError(404, 'This Export does not exist');
  return stored;
}

function isId(name: string): boolean {
  return /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(name);
}

/** Whether the data file has what the list of Projects shows. */
function isSound({ title, createdAt, source }: Partial<StoredProject>): boolean {
  return (
    typeof title === 'string' &&
    typeof createdAt === 'string' &&
    (source?.link === null || typeof source?.link === 'string') &&
    (source.media === null || typeof source.media?.duration === 'number')
  );
}

function isMissing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === 'ENOENT';
}

function notFound(): HttpError {
  return new HttpError(404, 'This Project does not exist');
}
