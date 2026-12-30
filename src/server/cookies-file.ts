import { readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { CookiesStatus } from '../shared/status.ts';

/** How the file must begin, or yt-dlp refuses it and with it every download. */
const HEADER = /^#( Netscape)? HTTP Cookie File/;

/**
 * The optional file with the user's cookies. It works like a password: its
 * content goes to yt-dlp and nowhere else, not even into an error or the log.
 */
export class CookiesFile {
  readonly #path: string | null;

  constructor(path: string | null) {
    this.#path = path;
  }

  /** Read again each time, so that a new file counts without a restart. */
  async status(): Promise<CookiesStatus> {
    return (await this.#read()).status;
  }

  /**
   * Writes a copy into `dir` for one run of yt-dlp, which changes the file it
   * is given. Returns the path of the copy, or null without usable cookies.
   */
  async copyInto(dir: string): Promise<string | null> {
    const { content } = await this.#read();
    if (content === null) return null;
    const copy = join(dir, 'cookies.txt');
    await writeFile(copy, content, { mode: 0o600, flag: 'wx' });
    return copy;
  }

  async #read(): Promise<{ status: CookiesStatus; content: Buffer | null }> {
    if (this.#path === null) return { status: 'none', content: null };
    try {
      // Without a cookies file, compose.yaml puts the empty device /dev/null in its place.
      if ((await stat(this.#path)).isCharacterDevice()) return { status: 'none', content: null };
      const content = await readFile(this.#path);
      if (HEADER.test(content.toString('latin1', 0, 100))) return { status: 'loaded', content };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { status: 'none', content: null };
    }
    return { status: 'unusable', content: null };
  }
}
