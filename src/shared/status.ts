/** Answer of `GET /api/status`. A version is null when the program cannot be run. */
export interface ServerStatus {
  ytDlpVersion: string | null;
  ffmpegVersion: string | null;
  cookies: CookiesStatus;
}

/** Unusable: there is a file, but it cannot be read or is not a cookies file. */
export type CookiesStatus = 'none' | 'loaded' | 'unusable';
