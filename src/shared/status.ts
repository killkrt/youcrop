/** Answer of `GET /api/status`. A version is null when the program cannot be run. */
export interface ServerStatus {
  ytDlpVersion: string | null;
  ffmpegVersion: string | null;
}
