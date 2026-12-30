import type { LinkedVideo, Quality } from '../shared/project.ts';

/** Gets videos from other sites. Tests replace it, so that they never reach one. */
export interface Downloader {
  /** Looks up the video behind a link, without downloading it. */
  inspect(link: string, options: { workDir: string }): Promise<LinkedVideo>;

  /**
   * Downloads the video into `workDir`, as an MP4 that browsers can play, and
   * returns the file's path. Stops when `signal` aborts.
   */
  download(request: DownloadRequest): Promise<string>;
}

export interface DownloadRequest {
  link: string;
  /** One of the qualities found by `inspect`. */
  quality: Quality;
  workDir: string;
  signal: AbortSignal;
  /** From 0 to 1, or null while it is not known. */
  onProgress(progress: number | null): void;
}

/** A failure to tell the user about; the message is written for them. */
export class DownloadError extends Error {
  /** Read by Fastify: the request was fine, the video is not usable. */
  readonly statusCode = 422;
}
