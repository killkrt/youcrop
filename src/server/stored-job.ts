import { DISK_FULL, isDiskFull } from './disk-full.ts';
import { DownloadError } from './downloader.ts';
import { HttpError } from './http-error.ts';
import type { Jobs } from './jobs.ts';
import type { StoredProject } from './project-store.ts';

/** How the last job of a Source or of an Export ended without a result, in the data file. */
export interface StoredEnd {
  /** Why it failed, or null. */
  error: string | null;
  /** Whether the user cancelled it. */
  cancelled?: boolean;
}

/** A job, and what its Project's data file says of it: the rules that downloads and Exports share. */
export interface StoredJob<Stored extends StoredEnd> {
  jobs: Jobs;
  /** Its key in the queue. */
  key: string;
  /** Changes what the data file says of it. */
  update(change: (stored: Stored) => Stored): Promise<StoredProject>;
}

/** Does the work of a job and records its failure. A stop on purpose is not an outcome to record. */
export async function runRecorded<Stored extends StoredEnd>(
  { key, update }: Pick<StoredJob<Stored>, 'key' | 'update'>,
  signal: AbortSignal,
  work: () => Promise<void>,
): Promise<void> {
  try {
    await work();
  } catch (error) {
    if (signal.aborted) return;
    const message = messageFor(key, error);
    await update((stored) => ({ ...stored, error: message, cancelled: false }));
  }
}

export interface Retry<Stored> {
  /** Whether there is a result already. */
  isDone(stored: Stored): boolean;
  /** What to answer in that case. */
  done: string;
  /** What to answer when the job is in the queue. */
  inQueue: string;
  /** Puts the job in the queue, unless it is there already. */
  start(project: StoredProject): boolean;
}

/** Starts a failed or cancelled job again, at the end of the queue. */
export async function retryJob<Stored extends StoredEnd>(
  { jobs, key, update }: StoredJob<Stored>,
  { isDone, done, inQueue, start }: Retry<Stored>,
): Promise<StoredProject> {
  const project = await update((stored) => {
    if (isDone(stored)) throw new HttpError(409, done);
    if (jobs.get(key) !== undefined) throw new HttpError(409, inQueue);
    // Forget how the last try ended: if the server stops now, that is no longer right.
    return { ...stored, error: null, cancelled: false };
  });
  if (!start(project)) throw new HttpError(409, inQueue);
  return project;
}

/** Cancels a job, running or waiting. One that has just ended, well or not, stays as it is. */
export async function cancelJob<Stored extends StoredEnd>({
  jobs,
  key,
  update,
}: StoredJob<Stored>): Promise<void> {
  // Recorded first: once the job is gone, only this tells it from an interrupted one.
  let cancelled = false;
  await update((stored) => {
    cancelled = jobs.get(key) !== undefined;
    return cancelled ? { ...stored, cancelled } : stored;
  });
  if (cancelled) await jobs.stop(key);
}

function messageFor(key: string, error: unknown): string {
  // Written for the user, by whoever knows the reason.
  if (error instanceof DownloadError) return error.message;
  console.error(`Job ${key} failed:`, error);
  if (isDiskFull(error)) return DISK_FULL;
  return 'Something went wrong on the server; its log has the details';
}
