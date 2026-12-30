import type { FastifyInstance } from 'fastify';
import type { LinkAnswer, LinkedVideo } from '../shared/project.ts';
import type { Downloader } from './downloader.ts';
import { HttpError } from './http-error.ts';
import type { ProjectStore } from './project-store.ts';
import type { WorkDirs } from './work-dirs.ts';

export const linkSchema = { type: 'string', maxLength: 4096 };

/**
 * A link typed by the user, made safe to hand to another program: always a
 * web address, never a local file or something that reads as an option.
 */
export function readLink(text: string): string {
  const url = URL.parse(text.trim());
  if (url === null || !['http:', 'https:'].includes(url.protocol)) {
    throw new HttpError(400, 'This is not a web link');
  }
  return url.href;
}

/** How many videos are remembered. */
const MEMORY = 100;

/** Finds the video behind a link. */
export class LinkLookup {
  readonly #downloader: Downloader;
  readonly #workDirs: WorkDirs;
  readonly #found = new Map<string, LinkedVideo>();

  constructor(downloader: Downloader, workDirs: WorkDirs) {
    this.#downloader = downloader;
    this.#workDirs = workDirs;
  }

  /** Asks the site, which takes seconds. */
  async find(text: string): Promise<LinkedVideo> {
    const link = readLink(text);
    const video = await this.#workDirs.use((workDir) => this.#downloader.inspect(link, { workDir }));
    this.#found.set(link, video);
    const [oldest] = this.#found.keys();
    if (this.#found.size > MEMORY && oldest !== undefined) this.#found.delete(oldest);
    return video;
  }

  /** The last answer about this link, to not wait again right after `find`. */
  async recall(text: string): Promise<LinkedVideo> {
    return this.#found.get(readLink(text)) ?? this.find(text);
  }
}

export function linkRoutes(
  app: FastifyInstance,
  { links, projects }: { links: LinkLookup; projects: ProjectStore },
): void {
  const body = { type: 'object', required: ['link'], properties: { link: linkSchema } };

  app.post<{ Body: { link: string } }>(
    '/api/links',
    { schema: { body } },
    async (request): Promise<LinkAnswer> => {
      const video = await links.find(request.body.link);
      // The site's own address: the same video can be reached by many links.
      const existing = (await projects.list()).find(({ source }) => source.link === video.link);
      return { ...video, existingProjectId: existing?.id ?? null };
    },
  );
}
