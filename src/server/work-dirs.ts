import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * Folders for files that are not finished yet: partial downloads and whatever
 * else a program writes on its way to a result. They live in the data folder,
 * so a finished file only needs a rename to enter its Project, and nothing
 * large ever lands in the system's temporary folder.
 */
export class WorkDirs {
  readonly #root: string;

  constructor(dataDir: string) {
    // Hidden and named after the app: `clear` must never hit a folder of the user.
    this.#root = join(dataDir, '.youcrop-tmp');
  }

  /** Runs `work` with a new empty folder, and removes the folder when it ends. */
  async use<T>(work: (dir: string) => Promise<T>): Promise<T> {
    await mkdir(this.#root, { recursive: true });
    const dir = await mkdtemp(join(this.#root, 'work-'));
    try {
      return await work(dir);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  /** Removes what a stopped server left behind. */
  async clear(): Promise<void> {
    await rm(this.#root, { recursive: true, force: true });
  }
}
