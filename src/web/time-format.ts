import { type FrameGrid, timeOf } from '../shared/frames.ts';
import type { FrameRange } from '../shared/segments.ts';

/** Writes a time in seconds as "1:02.345", or "1:01:02.345" from an hour up. */
export function formatTime(seconds: number): string {
  const total = Math.round(seconds * 1000);
  return `${formatDuration(total / 1000)}.${String(total % 1000).padStart(3, '0')}`;
}

/** Writes only the whole seconds, as in "1:02" or "1:01:02". */
export function formatDuration(seconds: number): string {
  const total = Math.floor(seconds);
  const two = (value: number) => String(value).padStart(2, '0');
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total / 60) % 60;
  const rest = two(total % 60);
  return hours > 0 ? `${hours}:${two(minutes)}:${rest}` : `${minutes}:${rest}`;
}

/** Writes the start and end times of a range, such as "0:00.400 – 0:00.840". */
export function formatRange(grid: FrameGrid, { start, end }: FrameRange): string {
  return `${formatTime(timeOf(grid, start))} – ${formatTime(timeOf(grid, end))}`;
}

/** Reads a time as `formatTime` writes it, or shorter, such as "62.3". Null if it is not one. */
export function parseTime(text: string): number | null {
  const match = /^(?:(?:(\d+):)?(\d+):)?(\d+(?:[.,]\d*)?|[.,]\d+)$/.exec(text.trim());
  if (match === null) return null;
  const [, hours, minutes, rest = ''] = match;
  const seconds = Number(rest.replace(',', '.'));
  if (minutes !== undefined && seconds >= 60) return null;
  if (hours !== undefined && Number(minutes) >= 60) return null;
  return Number(hours ?? 0) * 3600 + Number(minutes ?? 0) * 60 + seconds;
}
