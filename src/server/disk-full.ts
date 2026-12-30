/** What the user is told when there is no room left for a file. */
export const DISK_FULL = 'The disk of the server is full';

/** Whether an error of Node, ffmpeg or yt-dlp is about a full disk. All of them quote the system. */
export function isDiskFull(error: unknown): boolean {
  return /no space left on device/i.test(String(error));
}
